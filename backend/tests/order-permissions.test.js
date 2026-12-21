const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

// Exercise the real router and authorization middleware without a database,
// outbound messages, uploads, or production credentials.
process.env.JWT_SECRET = 'order-permissions-local-test-only';
let cutoffTime;
let order;
let writes;
let removedUploads;
let dbUser;
const availability = () => ({
  weeklyDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  cutoffTime,
  isTemporarilyClosed: false,
});
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub('../src/config/prisma', {
  availability: { findFirst: async () => availability() },
  pricing: { findFirst: async () => null },
  user: {
    findFirst: async () => null,
    findUnique: async () => {
      if (dbUser instanceof Error) throw dbUser;
      return dbUser;
    },
  },
  order: {
    findFirst: async ({ where }) => where.trackingCode ? order : null,
    findUnique: async () => order,
    findMany: async () => [],
    count: async () => 0,
    create: async ({ data }) => { writes++; return { id: 1, status: 'pending', ...data }; },
    update: async ({ data }) => { writes++; return { ...order, ...data }; },
    delete: async () => { writes++; return order; },
  },
});
stub('../src/services/smsService', { sendSMS: async () => ({ status: 'mocked' }) });
stub('../src/services/pushNotificationService', {
  sendNotificationForOrder: async () => {}, sendNotificationToUser: async () => {},
});
stub('../src/socket', Object.fromEntries([
  'emitOrderUpdated', 'emitOrderDeleted', 'emitGlobalNotification',
  'emitAdminNotification', 'emitTargetedOrderNotification', 'getSocket',
].map(name => [name, () => {}])));
stub('../src/utils/cloudinary', {
  uploadReceipt: { single: () => (req, res, next) => { req.file = { filename: 'mock-receipt.png' }; next(); } },
  getUploadedFileUrl: () => '/mock-receipt.png', deleteUploadedFile: async () => { removedUploads++; },
});
const router = require('../src/routes/orderRoutes');
const { getUserIdMiddleware } = require('../src/middlewares/getUserIdMiddleware');
let server;
let baseUrl;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/orders', router);
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/orders`;
});
after(() => new Promise(resolve => server.close(resolve)));
beforeEach(() => { cutoffTime = '23:59'; order = null; writes = 0; removedUploads = 0; });
// The database role matches the token's unless a test passes its own account.
async function request(method, path, role, body, account = { id: 17, name: 'Test', role }) {
  dbUser = account;
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${jwt.sign({ id: 17, role }, process.env.JWT_SECRET)}`;
  const response = await fetch(baseUrl + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

for (const role of ['employ', 'employee']) {
  test(`${role} creates a manual order after cutoff`, async () => {
    cutoffTime = '-1:00'; // Always before the current time; no clock dependence.
    const response = await request('POST', '/manual', role, {
      customerName: 'Test', phone: '0911234567', location: 'Block 1',
      paymentMethod: 'cod', items: [{ foodType: 'ertib', quantity: 1 }],
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.order.source, 'manual');
    assert.ok(writes > 0);
  });
  for (const cutoff of ['23:59', '-1:00']) {
    test(`${role} cannot edit or delete before/after cutoff (${cutoff})`, async () => {
      cutoffTime = cutoff;
      for (const [method, path] of [
        ['GET', '/track/FD-123456/edit'], ['PUT', '/track/FD-123456'],
        ['DELETE', '/track/FD-123456'], ['DELETE', '/1'],
      ]) {
        const response = await request(method, path, role, method === 'PUT' ? {} : undefined);
        assert.equal(response.status, 403, `${method} ${path}`);
      }
      assert.equal(writes, 0);
    });
  }
  test(`${role} retains status management`, async () => {
    order = { id: 1, trackingCode: 'FD-123456', status: 'pending', statusHistory: [] };
    const response = await request('PUT', '/1/status', role, { status: 'in_progress' });
    assert.equal(response.status, 200);
    assert.equal(writes, 1);
  });
}
test('admin edit/delete authorization still bypasses cutoff', async () => {
  cutoffTime = '-1:00';
  for (const method of ['PUT', 'DELETE']) {
    const response = await request(method, '/track/missing', 'admin', method === 'PUT' ? {} : undefined);
    assert.equal(response.status, 404); // Reaches lookup, not the cutoff/role denial.
  }
});
test('guest edits retain their existing cutoff restriction', async () => {
  for (const method of ['PUT', 'DELETE']) {
    cutoffTime = '23:59';
    assert.equal((await request(method, '/track/missing', null, method === 'PUT' ? {} : undefined)).status, 404);
    cutoffTime = '-1:00';
    assert.equal((await request(method, '/track/missing', null, method === 'PUT' ? {} : undefined)).status, 403);
  }
});
test('manual creation remains restricted to admins and employees', async () => {
  assert.equal((await request('POST', '/manual', null, {})).status, 401);
  for (const role of ['customer', 'supleyer']) {
    assert.equal((await request('POST', '/manual', role, {})).status, 403);
  }
  assert.equal(writes, 0);
});

for (const amountPaid of [undefined, '', ' ', 'NaN', 'Infinity', '-275', '0', '274.999', '250', '300']) {
  test(`payment proof rejects invalid/mismatched amount ${String(amountPaid)}`, async () => {
    order = { id: 1, trackingCode: 'FD-123456', total: 275, amountPaid: 0, paymentStatus: 'unpaid' };
    const response = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid });
    assert.equal(response.status, 400);
    assert.equal(response.body.expectedAmount, 275);
    assert.match(response.body.message, /275.00 Birr/);
    assert.equal(writes, 0);
    assert.equal(removedUploads, 1);
    assert.equal(order.paymentStatus, 'unpaid');
  });
}
test('matching decimal receipt proceeds to verification, not approval', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 275.10, amountPaid: 0, paymentStatus: 'unpaid' };
  const response = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: '275.10' });
  assert.equal(response.status, 200);
  assert.equal(response.body.order.paymentStatus, 'verifying');
  assert.equal(response.body.order.amountPaid, 275.1);
  assert.equal(writes, 1);
  assert.equal(removedUploads, 0);
});
test('partial payment accepts only the remaining balance and keeps the cumulative total', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 275.3, amountPaid: 100.1, paymentStatus: 'partially_paid' };
  const wrong = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: 275.3 });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.expectedAmount, 175.2);
  assert.match(wrong.body.message, /remaining balance/);
  assert.equal(writes, 0);
  const correct = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: '175.20' });
  assert.equal(correct.status, 200);
  assert.equal(correct.body.order.amountPaid, 275.3);
  assert.equal(correct.body.order.paymentStatus, 'verifying');
});
test('OCR fallback is validated and cannot override an explicitly invalid amount', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 275, amountPaid: 0, paymentStatus: 'unpaid' };
  const ocrRawText = 'CBE\nAmount: 275.00 ETB';
  assert.equal((await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: 'Infinity', ocrRawText })).status, 400);
  assert.equal(writes, 0);
  assert.equal((await request('POST', '/track/FD-123456/payment-proof', null, { ocrRawText: 'CBE\nAmount: 250.00 ETB' })).status, 400);
  assert.equal(writes, 0);
  assert.equal((await request('POST', '/track/FD-123456/payment-proof', null, { ocrRawText })).status, 200);
});

// Tokens last 720 days, so the role inside one can be stale. The database wins.
const account = role => ({ id: 17, name: 'Test', role });
const staffLists = ['/?date=2026-12-21', '/manual-orders?date=2026-12-21'];
for (const role of ['employ', 'employee', 'supleyer', 'admin']) {
  test(`user promoted to ${role} can load orders with their old token`, async () => {
    for (const path of staffLists) {
      assert.equal((await request('GET', path, 'user', undefined, account(role))).status, 200, path);
    }
  });
}
for (const role of ['admin', 'employ']) {
  test(`demoted ${role} loses staff access despite their old token`, async () => {
    for (const [method, path] of [
      ...staffLists.map(path => ['GET', path]),
      ['POST', '/manual'], ['PUT', '/1/status'], ['DELETE', '/1'],
    ]) {
      const response = await request(method, path, role, method === 'GET' ? undefined : {}, account('user'));
      assert.equal(response.status, 403, `${method} ${path}`);
    }
    assert.equal(writes, 0);
  });
}
test('optional-auth order edits use the current role', async () => {
  const employee = await request('PUT', '/track/FD-123456', 'user', {}, account('employ'));
  assert.equal(employee.status, 403);
  assert.match(employee.body.message, /Employees can add orders/);
  cutoffTime = '-1:00';
  const demotedAdmin = await request('PUT', '/track/missing', 'admin', {}, account('user'));
  assert.equal(demotedAdmin.status, 403); // No longer bypasses the cutoff.
  assert.equal(writes, 0);
});
test('deleted account is rejected, and a lookup failure is not reported as a bad login', async () => {
  for (const path of staffLists) {
    assert.equal((await request('GET', path, 'admin', undefined, null)).status, 401);
    assert.equal((await request('GET', path, 'admin', undefined, new Error('db down'))).status, 500);
  }
  assert.equal((await request('PUT', '/track/missing', 'admin', {}, new Error('db down'))).status, 500);
});
test('order creation takes the requester role from the database', async () => {
  const authorization = `Bearer ${jwt.sign({ id: 17, role: 'admin' }, process.env.JWT_SECRET)}`;
  for (const [current, userId, userRole] of [[account('user'), 17, 'user'], [null, null, null]]) {
    dbUser = current;
    const req = { headers: { authorization } };
    let continued = false;
    await getUserIdMiddleware(req, {}, () => { continued = true; });
    assert.ok(continued);
    assert.equal(req.userId, userId);
    assert.equal(req.userRole, userRole);
  }
});
test('an invalid token is still refused', async () => {
  const response = await fetch(baseUrl + staffLists[0], { headers: { Authorization: 'Bearer not-a-token' } });
  assert.equal(response.status, 403);
});
