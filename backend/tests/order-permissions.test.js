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
let deletes;
let adminAlerts;
let removedUploads;
let dbUser;
let onPhone;
let onWebsite;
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
    delete: async () => { writes++; deletes++; return order; },
  },
});
stub('../src/services/smsService', { sendSMS: async () => ({ status: 'mocked' }) });
stub('../src/services/pushNotificationService', {
  sendNotificationForOrder: async (order, news) => { onPhone.push(news); }, sendNotificationToUser: async () => {},
});
stub('../src/socket', Object.fromEntries([
  'emitOrderUpdated', 'emitOrderDeleted', 'emitGlobalNotification',
  'emitAdminNotification', 'emitTargetedOrderNotification', 'getSocket',
].map(name => [name, {
  emitAdminNotification: alert => adminAlerts.push(alert),
  emitTargetedOrderNotification: (order, news) => onWebsite.push(news),
}[name] || (() => {})])));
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
beforeEach(() => {
  cutoffTime = '23:59'; order = null; writes = 0; deletes = 0; adminAlerts = []; removedUploads = 0;
  onPhone = []; onWebsite = [];
});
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

for (const amountPaid of [undefined, '', ' ', 'NaN', 'Infinity', '-275', '0', '274.999', '250', '325.01', '400']) {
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
// A tip, or a transfer fee included in the amount shown, may put a receipt
// up to 50 Birr over what is due. More than that, or less, is refused.
for (const [amountPaid, extra] of [['285', '10.00'], ['325', '50.00']]) {
  test(`receipt ${extra} Birr over the total is accepted for review`, async () => {
    order = { id: 1, trackingCode: 'FD-123456', total: 275, amountPaid: 0, paymentStatus: 'unpaid' };
    const response = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.paymentStatus, 'verifying');
    assert.equal(response.body.order.amountPaid, Number(amountPaid));
    assert.match(adminAlerts.at(-1).message, new RegExp(`${extra} ETB more than due`));
  });
}
test('a receipt more than 50 Birr over says how much is allowed', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 275, amountPaid: 0, paymentStatus: 'unpaid' };
  const response = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: 325.01 });
  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'RECEIPT_AMOUNT_MISMATCH');
  assert.match(response.body.message, /50.01 Birr over, and a receipt can be at most 50.00 Birr over/);
});
test('a remaining-balance receipt with a tip adds to what was paid', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 290, amountPaid: 190, paymentStatus: 'partially_paid' };
  const response = await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: 110 });
  assert.equal(response.status, 200);
  assert.equal(response.body.order.amountPaid, 300);
});
test('approving a receipt over the total credits the total and records the extra', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 290, amountPaid: 300, paymentStatus: 'verifying', statusHistory: [{ status: 'pending', at: 'x' }] };
  const response = await request('PUT', '/1/payment-status', 'employ', { paymentStatus: 'paid', amountPaid: 290 });
  assert.equal(response.status, 200);
  assert.equal(response.body.order.amountPaid, 290);
  const entry = response.body.order.statusHistory.at(-1);
  assert.equal(entry.type, 'payment_extra');
  assert.equal(entry.amount, 10);
  assert.equal(entry.receiptAmount, 300);
  assert.match(entry.note, /tip or transfer fee/);
  assert.equal(response.body.order.statusHistory.length, 2);
});
test('approving from the status list also records the extra', async () => {
  order = { id: 1, trackingCode: 'FD-123456', total: 290, amountPaid: 300, paymentStatus: 'verifying', statusHistory: [] };
  const response = await request('PUT', '/1/payment-status', 'admin', { paymentStatus: 'paid' });
  assert.equal(response.body.order.amountPaid, 290);
  assert.equal(response.body.order.statusHistory.at(-1).amount, 10);
});
for (const [label, current] of [
  ['an exact receipt', { amountPaid: 290, paymentStatus: 'verifying' }],
  ['a cash order', { amountPaid: 0, paymentStatus: 'pending_cash' }],
]) {
  test(`approving ${label} adds no extra to the history`, async () => {
    order = { id: 1, trackingCode: 'FD-123456', total: 290, statusHistory: [], ...current };
    const response = await request('PUT', '/1/payment-status', 'admin', { paymentStatus: 'paid', amountPaid: 290 });
    assert.equal(response.status, 200);
    assert.equal(response.body.order.statusHistory.length, 0);
  });
}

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

// Only staff may approve a payment; amountPaid is just a claim until they do.
const ertib = quantity => [{ foodType: 'ertib', ertibType: 'normal', quantity }];
const customerOrder = extra => ({
  id: 1, trackingCode: 'FD-123456', customerName: 'Test', phone: '+251911234567', location: 'Block 1',
  items: ertib(2), total: 290, amountPaid: 290, status: 'pending', paymentStatus: 'verifying',
  paymentMethod: 'online', statusHistory: [], ...extra,
});
for (const [change, body] of [
  ['the room', { location: 'Block 2' }], ['to a cheaper order', { items: ertib(1) }],
  ['to a dearer order', { items: ertib(3) }], ['to cash', { paymentMethod: 'cod' }],
]) {
  test(`editing ${change} never approves a receipt that is still being checked`, async () => {
    order = customerOrder();
    const response = await request('PUT', '/track/FD-123456', null, body);
    assert.equal(response.status, 200);
    assert.equal(response.body.order.paymentStatus, 'verifying');
    assert.equal(response.body.order.amountPaid, 290);
    // Staff hear about a changed total, but never as a refund for unchecked money.
    assert.equal(adminAlerts.length, body.items ? 1 : 0);
    assert.doesNotMatch(JSON.stringify(adminAlerts), /refund|Paid:/i);
  });
}
test('a receipt with a tip alerts staff only when an edit changes the total', async () => {
  order = customerOrder({ amountPaid: 300 });
  assert.equal((await request('PUT', '/track/FD-123456', null, { location: 'Block 2' })).status, 200);
  assert.equal(adminAlerts.length, 0);
  const cheaper = await request('PUT', '/track/FD-123456', null, { items: ertib(1) });
  assert.equal(cheaper.body.order.paymentStatus, 'verifying');
  assert.match(adminAlerts.at(-1).title, /Check Receipt/);
});
test('an unapproved amount left on a cash order is not counted as paid', async () => {
  order = customerOrder({ paymentMethod: 'cod', paymentStatus: 'pending_cash' });
  const response = await request('PUT', '/track/FD-123456', null, { location: 'Block 2' });
  assert.equal(response.body.order.paymentStatus, 'pending_cash');
});
test('edits after staff approval still settle against the approved amount', async () => {
  for (const [paymentStatus, amountPaid, quantity, expected] of [
    ['paid', 290, 2, 'paid'], ['paid', 290, 3, 'partially_paid'], ['paid', 290, 1, 'paid'],
    ['partially_paid', 145, 1, 'paid'], ['partially_paid', 145, 2, 'partially_paid'],
  ]) {
    order = customerOrder({ paymentStatus, amountPaid });
    const response = await request('PUT', '/track/FD-123456', null, { items: ertib(quantity) });
    assert.equal(response.body.order.paymentStatus, expected, `${paymentStatus} ${amountPaid} x${quantity}`);
  }
});

test('a canceled order is kept with its payment details, and staff are told about the money', async () => {
  for (const [paymentStatus, title] of [
    ['paid', /Refund Due/], ['partially_paid', /Refund Due/], ['verifying', /Check Receipt/], ['unpaid', null],
  ]) {
    adminAlerts = [];
    order = customerOrder({ paymentStatus, status: 'in_progress', transactionRef: 'TX1' });
    const response = await request('DELETE', '/track/FD-123456', null);
    assert.equal(response.status, 200);
    assert.equal(response.body.order.status, 'canceled');
    assert.equal(response.body.order.paymentStatus, paymentStatus);
    assert.equal(response.body.order.transactionRef, 'TX1');
    assert.equal(response.body.order.statusHistory.at(-1).by, 'customer');
    assert.equal(adminAlerts.length, title ? 1 : 0);
    if (title) assert.match(adminAlerts[0].title, title);
  }
  assert.equal(deletes, 0);
});
test('a finished order cannot be canceled', async () => {
  for (const status of ['arrived', 'delivered', 'canceled', 'no_show']) {
    order = customerOrder({ status });
    assert.equal((await request('DELETE', '/track/FD-123456', null)).status, 409, status);
  }
  assert.equal(writes, 0);
});
test('food that is already at the block cannot be changed, except by an admin', async () => {
  for (const [status, reason] of [
    ['arrived', /already at your block/], ['delivered', /already delivered/], ['no_show', /call us/], ['canceled', /canceled/],
  ]) {
    order = customerOrder({ status });
    for (const [method, path, body] of [
      ['GET', '/track/FD-123456/edit'], ['PUT', '/track/FD-123456', { location: 'Block 2' }],
    ]) {
      const refused = await request(method, path, null, body);
      if (method === 'GET' && status === 'canceled') assert.ok(refused.status >= 400);
      else assert.equal(refused.status, 409, `${method} ${status}`);
      if (refused.status === 409) assert.match(refused.body.message, reason);
    }
  }
  assert.equal(writes, 0);
  order = customerOrder({ status: 'arrived' });
  assert.equal((await request('PUT', '/track/FD-123456', 'admin', { location: 'Block 2' })).status, 200);
  assert.equal((await request('DELETE', '/track/FD-123456', 'admin')).status, 200);
});
test('customers hear the same plain words on their phone and on the website', async () => {
  for (const [status, title] of [
    ['in_progress', "We're cooking your food"], ['arrived', 'Your food is here!'],
    ['delivered', 'Enjoy your food!'], ['no_show', "We can't reach you"], ['canceled', 'Your order was canceled'],
  ]) {
    onPhone = []; onWebsite = [];
    order = customerOrder({ status: 'pending', paymentStatus: 'paid' });
    assert.equal((await request('PUT', '/1/status', 'admin', { status })).status, 200, status);
    assert.equal(onPhone.length, 1, status);
    assert.equal(onWebsite.length, 1, status);
    assert.equal(onPhone[0].title, title);
    assert.equal(onWebsite[0].title, title);
    assert.equal(onPhone[0].body, onWebsite[0].message);
    assert.equal(onPhone[0].url, '/track/FD-123456');
  }
});
test('news about the payment says what to do', async () => {
  for (const [paymentStatus, extra, title] of [
    ['rejected', {}, 'Check your payment'], ['paid', {}, 'We got your payment'],
    ['rejected', { paymentMethod: 'cod' }, 'Pay 290 Birr in cash'],
  ]) {
    onPhone = []; onWebsite = [];
    order = customerOrder(extra);
    const response = await request('PUT', '/1/payment-status', 'admin', { paymentStatus });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.deepEqual([onPhone[0]?.title, onWebsite[0]?.title], [title, title]);
    assert.equal(onPhone[0].url, '/track/FD-123456#payment-card');
  }
});
test('a canceled order takes no more edits or receipts from the customer', async () => {
  order = customerOrder({ status: 'canceled', paymentStatus: 'unpaid', amountPaid: 0 });
  assert.equal((await request('PUT', '/track/FD-123456', null, { location: 'Block 2' })).status, 409);
  assert.equal((await request('POST', '/track/FD-123456/payment-proof', null, { amountPaid: 290 })).status, 409);
  assert.equal(removedUploads, 1);
  assert.equal(writes, 0);
});
