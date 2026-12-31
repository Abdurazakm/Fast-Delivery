const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

// Who may see customers' orders or reach their phones. Exercises the real
// routers and live updates without a database, credentials or real messages.
process.env.JWT_SECRET = 'customer-privacy-local-test-only';

const PHONE = '+251911234567';
const users = {
  1: { id: 1, name: 'Admin', role: 'admin', phone: '+251911000001' },
  2: { id: 2, name: 'Employee', role: 'employ', phone: '+251911000002' },
  3: { id: 3, name: 'Employee', role: 'employee', phone: '+251911000003' },
  4: { id: 4, name: 'Supplier', role: 'supleyer', phone: '+251911000004' },
  // Signed up with a number that a guest has been ordering with.
  7: { id: 7, name: 'Student', role: 'user', phone: PHONE },
  8: { id: 8, name: 'Other', role: 'user', phone: '+251911000008' },
};
const makeOrder = (id, extra) => ({
  id, trackingCode: `FD-10000${id}`, customerName: 'Guest', phone: PHONE, location: 'Block 5, Room 12',
  status: 'pending', paymentStatus: 'unpaid', total: 100, items: [], statusHistory: [], userId: null, ...extra,
});
const orders = [makeOrder(1), makeOrder(2, { userId: 7 }), makeOrder(3, { userId: 8, phone: '+251911000008' })];

let failedLookups;
let pushes;
let markers = 0;
const isMarker = code => code.startsWith('FD-9'); // Made up by connect() below.
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const matches = (row, { OR, ...fields }) =>
  Object.entries(fields).every(([key, value]) => row[key] === value) &&
  (!OR || OR.some(option => matches(row, option)));
stub('../src/config/prisma', {
  user: {
    findUnique: async ({ where }) => {
      if (failedLookups > 0) { failedLookups--; throw new Error('db down'); }
      return users[where.id] || null;
    },
  },
  order: {
    findMany: async ({ where }) => where.trackingCode
      ? where.trackingCode.in.filter(code => isMarker(code) || orders.some(row => row.trackingCode === code))
        .map(trackingCode => ({ trackingCode }))
      : orders.filter(row => matches(row, where)),
  },
});
const record = name => async (...args) => { pushes.push([name, ...args]); return { sent: 1 }; };
stub('../src/services/pushNotificationService', {
  isPushEnabled: () => true,
  sendNotificationToTokens: record('tokens'),
  sendPushNotificationToAll: record('everyone'),
  sendNotificationToAdmins: record('admins'),
  sendNotificationForOrder: record('order'),
  sendNotificationToUser: record('user'),
});
stub('../src/services/smsService', { sendSMS: async () => ({ status: 'mocked' }) });
stub('../src/utils/cloudinary', {
  uploadReceipt: { single: () => (req, res, next) => next() }, getUploadedFileUrl: () => '', deleteUploadedFile: async () => {},
});
const live = require('../src/socket');

let server;
let io;
let base;
const clients = [];
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/auth', require('../src/routes/authRoutes'));
  app.use('/orders', require('../src/routes/orderRoutes'));
  app.use('/notifications', require('../src/routes/notificationsRoutes'));
  server = http.createServer(app);
  io = live.initSocket(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `127.0.0.1:${server.address().port}`;
});
after(() => io.close());
beforeEach(() => { failedLookups = 0; pushes = []; });
afterEach(() => clients.splice(0).forEach(client => client.close()));

const tokenFor = id => jwt.sign({ id, role: users[id]?.role || 'user' }, process.env.JWT_SECRET);
async function request(method, path, id, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (id) headers.Authorization = `Bearer ${tokenFor(id)}`;
  const response = await fetch(`http://${base}${path}`, { method, headers, body: body && JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}

async function until(check, what) {
  for (const end = Date.now() + 10000; Date.now() < end;) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`Timed out waiting for ${what}`);
}
/** A phone or computer that is connected for live updates. */
async function connect() {
  const socket = new WebSocket(`ws://${base}/socket.io/?EIO=4&transport=websocket`);
  const events = [];
  let ready = false;
  socket.onmessage = ({ data }) => {
    if (data.startsWith('0')) socket.send('40');
    if (data.startsWith('40')) ready = true;
    if (data === '2') socket.send('3');
    if (data.startsWith('42')) events.push(JSON.parse(data.slice(2)));
  };
  clients.push(socket);
  await until(() => ready, 'the connection');
  return {
    // Resolves once the server has handled everything sent before it.
    send: async (...messages) => {
      const marker = `FD-${900000 + ++markers}`;
      for (const message of [...messages, ['join-order', marker]]) socket.send(`42${JSON.stringify(message)}`);
      await until(() => io.sockets.adapter.rooms.has(`order:${marker}`), 'the server to answer');
    },
    // Everything that arrives when `act` runs, except the closing marker.
    heard: async act => {
      events.length = 0;
      act();
      live.emitAvailabilityUpdated('done');
      await until(() => events.some(([, payload]) => payload === 'done'), 'the live messages');
      return events.filter(([, payload]) => payload !== 'done').map(([name]) => name);
    },
  };
}
const change = order => () => {
  live.emitOrderUpdated(order, 'status');
  live.emitTargetedOrderNotification(order, { type: 'status', title: 'Update', message: 'Update' });
};

test('only an admin can send a test notification', async () => {
  for (const id of [undefined, 2, 4, 7]) {
    for (const body of [{ title: 'Free food!' }, { token: 'a-phone', title: 'Free food!' }]) {
      const { status } = await request('POST', '/notifications/test', id, body);
      assert.equal(status, id ? 403 : 401, `user ${id}`);
    }
  }
  assert.deepEqual(pushes, []);
  assert.equal((await request('POST', '/notifications/test', 1, { token: 'a-phone' })).status, 200);
  assert.deepEqual(pushes.map(([name]) => name), ['tokens']);
});

test('only staff hear about every order', async () => {
  const outsider = await connect();
  await outsider.send(
    ['join-admin'], ['join-admin', 'not-a-token'], ['join-admin', null], ['join-admin', { id: 1 }],
    ['join-admin', jwt.sign({ id: 1, role: 'admin' }, 'another-secret')],
  );
  assert.deepEqual(await outsider.heard(change(orders[0])), []);
  const customer = await connect();
  await customer.send(['join-admin', tokenFor(7)]);
  assert.deepEqual(await customer.heard(change(orders[2])), []);
  for (const id of [1, 2, 3, 4]) {
    const staff = await connect();
    await staff.send(['join-admin', tokenFor(id)]);
    assert.deepEqual(await staff.heard(change(orders[0])), ['admin:orders-changed', 'admin:order-notification'], users[id].role);
    await staff.send(['leave-admin']);
    assert.deepEqual(await staff.heard(change(orders[0])), [], `${users[id].role} after signing out`);
  }
});
test('a former employee or a deleted account does not hear about orders', async () => {
  for (const id of [7, 99]) {
    const client = await connect();
    const token = jwt.sign({ id, role: 'admin' }, process.env.JWT_SECRET);
    await client.send(['join-admin', token], ['join-user', id, token]);
    assert.deepEqual(await client.heard(change(orders[0])), [], `user ${id}`);
  }
});

test('a signed-in customer hears about their own orders only', async () => {
  const outsider = await connect();
  await outsider.send(['join-user', 7], ['join-user', 7, 'not-a-token'], ['join-user', 7, tokenFor(8)]);
  assert.deepEqual(await outsider.heard(change(orders[1])), []);
  const customer = await connect();
  await customer.send(['join-user', 7, tokenFor(7)]);
  assert.deepEqual(await customer.heard(change(orders[1])), ['order:notification']);
  assert.deepEqual(await customer.heard(change(orders[2])), []);
  await customer.send(['leave-user', 7]);
  assert.deepEqual(await customer.heard(change(orders[1])), []);
});
test('knowing a phone number is not enough to follow its orders', async () => {
  for (const extra of [[], [tokenFor(7)]]) {
    const client = await connect();
    await client.send(['join-phone', PHONE, ...extra], ['join-phone', '0911234567', ...extra]);
    assert.deepEqual(await client.heard(change(orders[0])), []);
  }
});
test('a guest still follows an order with its tracking code', async () => {
  const guest = await connect();
  await guest.send(['join-order', orders[0].trackingCode]);
  assert.deepEqual(await guest.heard(change(orders[0])), ['order:updated', 'order:notification']);
  assert.deepEqual(await guest.heard(change(orders[1])), []);
});

test('odd messages do not stop the server', async () => {
  const client = await connect();
  const odd = [null, 7, [], {}, { toString: 1 }];
  const events = ['join-admin', 'leave-admin', 'join-user', 'leave-user', 'join-order', 'leave-order'];
  await client.send(...events.flatMap(event => odd.flatMap(value => [[event, value], [event, value, tokenFor(7)]])));
  assert.deepEqual(await client.heard(change(orders[2])), []);
});

test('staff get live orders once the database answers again', async () => {
  const staff = await connect();
  failedLookups = 1;
  await staff.send(['join-admin', tokenFor(2)]);
  assert.deepEqual(await staff.heard(change(orders[0])), []);
  await until(() => io.sockets.adapter.rooms.has('admin'), 'the second try');
  assert.deepEqual(await staff.heard(change(orders[0])), ['admin:orders-changed', 'admin:order-notification']);
});
test('signing out while the login is still being checked cancels it', async () => {
  const staff = await connect();
  failedLookups = 1;
  await staff.send(['join-admin', tokenFor(2)], ['join-user', 2, tokenFor(2)], ['leave-admin'], ['leave-user', 2]);
  await new Promise(resolve => setTimeout(resolve, 1500)); // Past the second try.
  assert.deepEqual(await staff.heard(change({ ...orders[0], userId: 2 })), []);
});

test('order history and totals leave out orders that only share the phone number', async () => {
  const history = await request('GET', '/orders/my-history', 7);
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.map(({ id }) => id), [2]);
  const stats = await request('GET', '/auth/stats', 7);
  assert.equal(stats.status, 200);
  assert.equal(stats.body.totalOrders, 1);
  assert.equal(stats.body.totalSpent, 100);
});
