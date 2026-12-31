const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

// Nobody checks that a phone number is really the customer's, so knowing one
// must not open an order or bring its news. The phone or the account that made
// the order does. Exercises the real routers and push service, without a
// database, credentials or real messages.
process.env.JWT_SECRET = 'phone-number-local-test-only';

const PHONE = '+251911234567';
let orders;
let devices;
let users;
let pushed;

function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const passes = (value, rule) => {
  if (rule === null || typeof rule !== 'object') return value === rule;
  if ('gte' in rule) return value >= rule.gte;
  if ('in' in rule) return rule.in.includes(value);
  if ('notIn' in rule) return !rule.notIn.includes(value);
  if ('some' in rule) return value.some(row => matches(row, rule.some));
  throw new Error(`The fake database does not know ${JSON.stringify(rule)}`);
};
const matches = (row, { OR, ...fields }) =>
  Object.entries(fields).every(([key, rule]) => passes(row[key], rule)) &&
  (!OR || OR.some(option => matches(row, option)));
const withOrders = user => ({ ...user, orders: orders.filter(({ userId }) => userId === user.id) });
stub('../src/config/prisma', {
  availability: { findFirst: async () => null },
  pricing: { findFirst: async () => null },
  user: {
    findUnique: async ({ where }) => users.find(({ id }) => id === where.id) || null,
    findFirst: async ({ where }) => users.find(user => matches(withOrders(user), where)) || null,
  },
  order: {
    findFirst: async ({ where }) => orders.find(row => matches(row, where)) || null,
    findMany: async ({ where }) => orders.filter(row => matches(row, where)),
    create: async ({ data }) => {
      const order = { id: orders.length + 1, status: 'pending', createdAt: new Date(), ...data };
      orders.push(order);
      return order;
    },
    update: async ({ where, data }) => Object.assign(orders.find(({ id }) => id === where.id), data),
  },
  deviceToken: {
    findMany: async ({ where }) => devices.filter(row => matches(row, where)),
    upsert: async ({ where, update, create }) => {
      const found = devices.find(({ token }) => token === where.token);
      const data = Object.fromEntries(Object.entries(found ? update : create).filter(([, value]) => value !== undefined));
      if (found) return Object.assign(found, data);
      devices.push({ userId: null, phone: null, trackingCode: null, ...data });
      return devices.at(-1);
    },
  },
});
stub('../src/config/firebase', {
  messaging: {
    sendEachForMulticast: async ({ tokens }) => {
      pushed.push(...tokens);
      return { responses: tokens.map(() => ({ success: true })), successCount: tokens.length, failureCount: 0 };
    },
  },
});
stub('../src/services/smsService', { sendSMS: async () => ({ status: 'mocked' }) });
stub('../src/socket', Object.fromEntries([
  'emitOrderUpdated', 'emitOrderDeleted', 'emitGlobalNotification',
  'emitAdminNotification', 'emitTargetedOrderNotification', 'getSocket',
].map(name => [name, () => {}])));
stub('../src/utils/cloudinary', {
  uploadReceipt: { single: () => (req, res, next) => next() }, getUploadedFileUrl: () => '', deleteUploadedFile: async () => {},
});
const { sendNotificationForOrder } = require('../src/services/pushNotificationService');

let server;
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/orders', require('../src/routes/orderRoutes'));
  app.use('/notifications', require('../src/routes/notificationsRoutes'));
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(resolve => server.close(resolve)));
beforeEach(() => {
  users = [
    { id: 1, name: 'Admin', role: 'admin', phone: '+251911000001' },
    { id: 7, name: 'Student', role: 'user', phone: PHONE },
    { id: 8, name: 'Other', role: 'user', phone: '+251911000008' },
  ];
  orders = [makeOrder()];
  devices = [];
  pushed = [];
});
const makeOrder = extra => ({
  id: 1, trackingCode: 'FD-111111', customerName: 'Hana', phone: PHONE, location: 'Block 5, Room 12', source: 'online',
  status: 'pending', paymentStatus: 'unpaid', total: 100, items: [], userId: null, createdAt: new Date(), ...extra,
});
async function post(path, body, userId) {
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers.Authorization = `Bearer ${jwt.sign({ id: userId }, process.env.JWT_SECRET)}`;
  const response = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
const orderFood = (extra, userId, path = '/orders') => post(path, {
  customerName: 'Test', phone: '0911234567', location: 'Block 1', paymentMethod: 'cod',
  items: [{ foodType: 'ertib', quantity: 1 }], ...extra,
}, userId);
const register = (token, extra, userId) => post('/notifications/register-token', { token, ...extra }, userId);
async function whoHearsAbout(order) {
  pushed = [];
  await sendNotificationForOrder(order, { title: 'Update', body: 'Update' });
  return pushed;
}

test('ordering with a number that has an order does not show that order', async () => {
  const guesses = Array.from({ length: 50 }, (_, index) => `FD-${111062 + index}`); // The last one is right.
  assert.equal(guesses.at(-1), 'FD-111111');
  for (const [extra, userId] of [
    [{}], [{}, 8], [{}, 7], // Signing up with the number proves nothing either.
    [{ knownTrackingCodes: ['FD-222222'] }], [{ knownTrackingCodes: 'FD-111111, FD-222222' }],
    [{ knownTrackingCodes: { includes: 1 } }], [{ knownTrackingCodes: guesses }],
  ]) {
    const { status, body } = await orderFood(extra, userId);
    assert.equal(status, 409);
    assert.equal(body.code, 'PHONE_HAS_ORDER');
    assert.equal(body.existingOrder, undefined);
    assert.doesNotMatch(JSON.stringify(body), /FD-|Hana|Block/);
  }
  assert.equal(orders.length, 1);
});
test('the phone that made the order can still open it', async () => {
  const { status, body } = await orderFood({ knownTrackingCodes: ['FD-222222', 'FD-111111'] });
  assert.equal(status, 409);
  assert.equal(body.existingOrder.trackingCode, 'FD-111111');
});
test('the account that made the order can open it on any phone', async () => {
  orders = [makeOrder({ userId: 7 })];
  assert.equal((await orderFood({}, 7)).body.existingOrder.trackingCode, 'FD-111111');
  assert.equal((await orderFood({}, 8)).body.existingOrder, undefined);
});
test('staff still see which order a number has', async () => {
  assert.equal((await orderFood({}, 1, '/orders/manual')).body.existingOrder.trackingCode, 'FD-111111');
  assert.equal((await orderFood({}, 1)).body.existingOrder.trackingCode, 'FD-111111');
});

test('asking for notifications with a phone number brings no news of its orders', async () => {
  assert.equal((await register('stranger', { phone: PHONE })).status, 200);
  assert.equal((await register('signed-up-with-it', { phone: PHONE }, 7)).status, 200);
  assert.deepEqual(await whoHearsAbout(orders[0]), []);
});
test('the phone that made the order gets its news, and only its news', async () => {
  orders = [];
  assert.equal((await orderFood({ fcmToken: 'guest' })).status, 200);
  assert.deepEqual(await whoHearsAbout(orders[0]), ['guest']);
  assert.deepEqual(await whoHearsAbout(makeOrder({ id: 2, trackingCode: 'FD-222222' })), []);
});
test('opening a shared link brings news of that order, not of the whole account', async () => {
  orders = [makeOrder({ userId: 7 })];
  await register('friend', { trackingCode: 'FD-111111' });
  assert.deepEqual(await whoHearsAbout(orders[0]), ['friend']);
  assert.deepEqual(await whoHearsAbout(makeOrder({ id: 2, trackingCode: 'FD-222222', userId: 7 })), []);
  await register('guesser', { trackingCode: 'FD-999999' });
  assert.deepEqual(await whoHearsAbout(makeOrder({ trackingCode: 'FD-999999' })), []);
});
test('a signed-in phone gets news of its account until it signs out', async () => {
  const own = makeOrder({ userId: 7 });
  await register('student', {}, 7);
  assert.deepEqual(await whoHearsAbout(own), ['student']);
  assert.deepEqual(await whoHearsAbout(makeOrder({ userId: 8 })), []);
  await register('student', {});
  assert.deepEqual(await whoHearsAbout(own), []);
});

test('an order staff enter joins an account only once food was delivered to it on that number', async () => {
  const enter = async () => {
    const { status, body } = await orderFood({ forceCreateDuplicate: true }, 1, '/orders/manual');
    assert.equal(status, 201);
    return body.order.userId;
  };
  for (const [earlier, expected] of [
    [[], null],
    [[makeOrder({ userId: 7, status: 'canceled' })], null],
    [[makeOrder({ userId: 7, status: 'delivered', source: 'manual' })], null],
    [[makeOrder({ userId: 7, status: 'delivered', phone: '+251911000009' })], null],
    [[makeOrder({ userId: 7, status: 'delivered' })], 7],
  ]) {
    orders = earlier;
    assert.equal(await enter(), expected);
  }
});
