const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

// A tracking code opens an order and has only six digits, so nobody may try
// many of them. Hundreds of students share the campus network, so its limit
// must not lock out real customers. Exercises the real routers and live
// updates, without a database, credentials or real messages.
process.env.JWT_SECRET = 'tracking-code-local-test-only';

const DAY = 24 * 60 * 60 * 1000;
const PHONE = '+251911234567';
const RIGHT = 'FD-500000';
const users = {
  1: { id: 1, name: 'Admin', role: 'admin' },
  2: { id: 2, name: 'Employee', role: 'employ' },
  7: { id: 7, name: 'Student', role: 'user' },
  8: { id: 8, name: 'Other', role: 'user' },
};
let orders;
let lookups;
let network;
let networks = 0;
const PHONE_A = 'phone-a-0123456789abcdef';
const PHONE_B = 'phone-b-0123456789abcdef';

function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const passes = (value, rule) => {
  if (rule === null || typeof rule !== 'object') return value === rule;
  return (!('gte' in rule) || value >= rule.gte) && (!('lt' in rule) || value < rule.lt) &&
    (!('in' in rule) || rule.in.includes(value)) && (!('notIn' in rule) || !rule.notIn.includes(value));
};
const find = async ({ where }) => {
  lookups++;
  await new Promise(resolve => setImmediate(resolve));
  return orders.filter(row => Object.entries(where).every(([key, rule]) => passes(row[key], rule)));
};
stub('../src/config/prisma', {
  availability: { findFirst: async () => null },
  pricing: { findFirst: async () => null },
  user: { findUnique: async ({ where }) => users[where.id] || null },
  order: {
    findMany: find,
    findFirst: async query => (await find(query))[0] || null,
    create: async ({ data }) => {
      orders.push({ id: orders.length + 1, status: 'pending', createdAt: new Date(), ...data });
      return orders.at(-1);
    },
    update: async ({ where, data }) => Object.assign(orders.find(({ id }) => id === where.id), data),
  },
  deviceToken: { upsert: async ({ create }) => create },
});
stub('../src/services/pushNotificationService', Object.fromEntries([
  'sendNotificationToTokens', 'sendPushNotificationToAll', 'sendNotificationToAdmins', 'sendNotificationForOrder',
].map(name => [name, async () => ({ sent: 0 })])));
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
  app.use('/orders', require('../src/routes/orderRoutes'));
  app.use('/notifications', require('../src/routes/notificationsRoutes'));
  server = http.createServer(app);
  io = live.initSocket(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `127.0.0.1:${server.address().port}`;
});
after(() => io.close());
beforeEach(() => {
  network = `10.0.0.${++networks}`;
  lookups = 0;
  orders = [makeOrder()];
});
afterEach(() => clients.splice(0).forEach(client => client.disconnect()));

const makeOrder = extra => ({
  id: 1, trackingCode: RIGHT, customerName: 'Hana', phone: PHONE, location: 'Block 5, Room 12', source: 'online',
  status: 'pending', paymentStatus: 'unpaid', total: 100, items: [], statusHistory: [], userId: null, createdAt: new Date(), ...extra,
});
async function request(method, path, { body, userId, from = network, device, headers } = {}) {
  const response = await fetch(`http://${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json', 'CF-Connecting-IP': from, ...headers,
      ...(device ? { 'X-Device-Id': device } : {}),
      ...(userId ? { Authorization: `Bearer ${jwt.sign({ id: userId }, process.env.JWT_SECRET)}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const track = (code, options) => request('GET', `/orders/track/${code}`, options);
const wrongCodes = (count, start = 100000) => Array.from({ length: count }, (_, index) => `FD-${start + index}`);
async function useUpGuesses(options) {
  for (const code of wrongCodes(60)) await track(code, options);
}

test('after many wrong codes, a right one looks the same as a wrong one', async () => {
  assert.equal((await track('FD-100000')).status, 404);
  await useUpGuesses();
  const right = await track(RIGHT);
  assert.equal(right.status, 429);
  assert.match(right.body.message, /too many wrong codes/i);
  assert.deepEqual(right, await track('FD-999999'));
  for (const [method, path] of [
    ['GET', '/edit'], ['PUT', ''], ['DELETE', ''], ['POST', '/payment-proof'],
  ]) {
    assert.equal((await request(method, `/orders/track/${RIGHT}${path}`, { body: method === 'GET' ? undefined : {} })).status, 429, method);
  }
  assert.equal(orders[0].status, 'pending');
});
for (const [method, path] of [['GET', '/edit'], ['PUT', ''], ['DELETE', ''], ['POST', '/payment-proof']]) {
  test(`wrong codes count for ${method} ${path || 'of an order'} too`, async () => {
    for (const code of wrongCodes(60)) {
      await request(method, `/orders/track/${code}${path}`, { body: method === 'GET' ? undefined : {} });
    }
    assert.equal((await track(RIGHT)).status, 429);
  });
}
test('trying many codes at the same moment does not help', async () => {
  const answers = await Promise.all(wrongCodes(150).map(code => track(code)));
  assert.ok(answers.filter(({ status }) => status === 404).length <= 50);
  assert.equal((await track(RIGHT)).status, 429);
});
test('a made-up X-Forwarded-For address does not help', async () => {
  for (const [index, code] of wrongCodes(60).entries()) {
    await track(code, { headers: { 'X-Forwarded-For': `172.16.0.${index}` } });
  }
  assert.equal((await track(RIGHT, { headers: { 'X-Forwarded-For': '172.16.1.1' } })).status, 429);
});

test('customers on a network with too many wrong codes keep their orders', async () => {
  orders.push(
    makeOrder({ id: 2, trackingCode: 'FD-500002', userId: 7 }),
    makeOrder({ id: 3, trackingCode: 'FD-500003', phone: '+251911000003' }),
  );
  assert.equal((await track(RIGHT, { device: PHONE_A })).status, 200);
  await useUpGuesses({ device: PHONE_B });
  // The phone that opened it before, also on another network. Nobody else, or
  // guessing the orders of everybody on the campus network would have no limit.
  assert.equal((await track(RIGHT, { device: PHONE_A })).status, 200);
  assert.equal((await request('GET', `/orders/track/${RIGHT}/edit`, { device: PHONE_A })).status, 200);
  assert.equal((await track(RIGHT, { device: PHONE_B })).status, 429);
  assert.equal((await track(RIGHT)).status, 429);
  // The account that made the order, and staff.
  assert.equal((await track('FD-500002', { userId: 7 })).status, 200);
  assert.equal((await track('FD-500002', { userId: 8 })).status, 429);
  assert.equal((await track('FD-500002')).status, 429);
  assert.equal((await track('FD-500003', { userId: 2 })).status, 200);
  // Somebody on another network.
  assert.equal((await track('FD-500003', { from: '10.0.1.1' })).status, 200);
  // A new order from here.
  const placed = await request('POST', '/orders', { device: PHONE_A, body: {
    customerName: 'Test', phone: '0911000009', location: 'Block 1', paymentMethod: 'cod', items: [{ foodType: 'ertib', quantity: 1 }],
  } });
  assert.equal(placed.status, 200);
  assert.equal((await track(placed.body.trackingCode, { device: PHONE_A })).status, 200);
  assert.equal((await track(placed.body.trackingCode, { device: PHONE_B })).status, 429);
});
test('typing mistakes, old orders and the same wrong code again do not use up the tries', async () => {
  orders.push(...wrongCodes(80, 300000).map((trackingCode, index) =>
    makeOrder({ id: 100 + index, trackingCode, createdAt: new Date(Date.now() - 3 * DAY) })));
  for (const code of wrongCodes(80, 300000)) assert.equal((await track(code)).status, 404);
  for (let index = 0; index < 80; index++) {
    await track('FD-100000');
    await track(`FD-12${index}x`);
  }
  assert.equal((await track(RIGHT)).status, 200);
});
test('new tries are possible after an hour', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date().setHours(12, 0, 0, 0) });
  orders = [makeOrder()];
  await useUpGuesses();
  assert.equal((await track(RIGHT)).status, 429);
  t.mock.timers.tick(61 * 60 * 1000);
  assert.equal((await track(RIGHT)).status, 200);
});

test('an order from another day cannot be opened or changed with its code', async () => {
  orders = [makeOrder({ createdAt: new Date(Date.now() - 2 * DAY) })];
  for (const [method, path] of [['GET', '/edit'], ['PUT', ''], ['DELETE', ''], ['POST', '/payment-proof']]) {
    const { status, body } = await request(method, `/orders/track/${RIGHT}${path}`, { body: method === 'GET' ? undefined : {} });
    assert.equal(status, 404, `${method} ${path}`);
    assert.doesNotMatch(JSON.stringify(body), /Hana|Block/);
  }
  assert.equal(orders[0].status, 'pending');
  assert.equal((await request('GET', `/orders/track/${RIGHT}/edit`, { userId: 1 })).status, 200);
});
test('codes sent along with a new order are guesses too', async () => {
  const orderWith = knownTrackingCodes => request('POST', '/orders', { body: {
    customerName: 'Test', phone: PHONE, location: 'Block 1', paymentMethod: 'cod',
    items: [{ foodType: 'ertib', quantity: 1 }], knownTrackingCodes,
  } });
  for (let start = 0; start < 6; start++) await orderWith(wrongCodes(10, 200000 + start * 10));
  assert.equal((await orderWith([RIGHT])).body.code, 'PHONE_HAS_ORDER');
  assert.equal((await orderWith([[RIGHT], { a: 1 }, null, 5])).body.code, 'PHONE_HAS_ORDER');
  assert.equal((await track(RIGHT)).status, 429);
});

async function until(check, what) {
  for (const end = Date.now() + 10000; Date.now() < end;) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`Timed out waiting for ${what}`);
}
/** A phone that is connected for live updates. Uses the first connection the site makes too. */
async function connect(device) {
  const url = `http://${base}/socket.io/?EIO=4&transport=polling`;
  const headers = { 'CF-Connecting-IP': network };
  const { sid } = JSON.parse((await (await fetch(url, { headers })).text()).slice(1));
  const post = body => fetch(`${url}&sid=${sid}`, { method: 'POST', headers, body });
  await post(`40${JSON.stringify({ device })}`);
  await until(() => [...io.sockets.sockets.values()].some(({ client }) => client.conn.id === sid), 'the connection');
  const socket = [...io.sockets.sockets.values()].find(({ client }) => client.conn.id === sid);
  clients.push(socket);
  return { rooms: socket.rooms, send: (...messages) => post(messages.map(message => `42${JSON.stringify(message)}`).join('\x1e')) };
}
const rooms = ({ rooms }) => [...rooms].filter(room => room.startsWith('order:'));

test('one connection cannot follow every possible code', async () => {
  const stranger = await connect();
  await stranger.send(...wrongCodes(2000).map(code => ['join-order', code]), ['join-order', RIGHT]);
  await until(() => lookups >= 50, 'the server to check');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(rooms(stranger), []);
  assert.ok(lookups <= 60, `${lookups} lookups`);
  assert.equal((await track(RIGHT)).status, 429);
});
test('a phone keeps following its order on a network with too many wrong codes', async () => {
  await track(RIGHT, { device: PHONE_A });
  await useUpGuesses();
  const [own, other] = [await connect(PHONE_A), await connect(PHONE_B)];
  await other.send(['join-order', RIGHT]);
  await own.send(['join-order', RIGHT]);
  await until(() => rooms(own).length, 'the order');
  assert.deepEqual(rooms(other), []);
});
test('a guest follows their own order, until they leave it', async () => {
  const guest = await connect();
  await guest.send(['join-order', RIGHT]);
  await until(() => rooms(guest).length, 'the order');
  assert.deepEqual(rooms(guest), [`order:${RIGHT}`]);
  await guest.send(['leave-order', RIGHT], ['join-order', RIGHT], ['leave-order', RIGHT]);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(rooms(guest), []);
});
