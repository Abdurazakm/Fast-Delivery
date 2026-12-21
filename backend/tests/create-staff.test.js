const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// Exercise the real admin router and authorization without a database.
process.env.JWT_SECRET = 'create-staff-local-test-only';
let callerRole;
let phoneTaken;
let created;
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub('../src/config/prisma', {
  user: {
    findUnique: async ({ where }) => {
      if (where.id) return { id: where.id, name: 'Caller', role: callerRole };
      return phoneTaken ? { id: 5, phone: where.phone, role: 'user' } : null;
    },
    create: async ({ data }) => { created.push(data); return { id: 9, ...data }; },
  },
});
stub('../src/socket', { emitPricingUpdated: () => {} });
const router = require('../src/routes/adminRoutes');
let server;
let baseUrl;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/admin', router);
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/admin`;
});
after(() => new Promise(resolve => server.close(resolve)));
beforeEach(() => { callerRole = 'admin'; phoneTaken = false; created = []; });
const staff = { name: ' Abebe ', phone: '0911234567', password: 'local-test-only', role: 'employ' };
async function createStaff(body, role = callerRole) {
  callerRole = role;
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${jwt.sign({ id: 1, role }, process.env.JWT_SECRET)}`;
  const response = await fetch(`${baseUrl}/create-staff`, {
    method: 'POST', headers, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

for (const role of ['employ', 'supleyer']) {
  test(`admin creates a ${role} account`, async () => {
    const response = await createStaff({ ...staff, role });
    assert.equal(response.status, 201);
    assert.deepEqual(response.body.user, { id: 9, name: 'Abebe', phone: '+251911234567', role });
    assert.equal(created.length, 1);
    assert.equal(created[0].role, role);
    assert.notEqual(created[0].password, staff.password);
    assert.ok(await bcrypt.compare(staff.password, created[0].password));
  });
}
test('only admins can create staff accounts', async () => {
  assert.equal((await createStaff(staff, null)).status, 401);
  for (const role of ['user', 'employ', 'employee', 'supleyer']) {
    assert.equal((await createStaff(staff, role)).status, 403, role);
  }
  assert.equal(created.length, 0);
});
test('roles other than employ and supleyer are refused', async () => {
  for (const role of ['admin', 'Admin', 'user', '', undefined, ['employ']]) {
    assert.equal((await createStaff({ ...staff, role })).status, 400, String(role));
  }
  assert.equal(created.length, 0);
});
test('incomplete or invalid details are refused', async () => {
  for (const bad of [
    { name: ' ' }, { name: undefined }, { phone: '' }, { phone: '12345' },
    { password: '' }, { password: 'abc' }, { password: 123456 },
  ]) {
    assert.equal((await createStaff({ ...staff, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal(created.length, 0);
});
test('a phone number that already has an account is refused', async () => {
  phoneTaken = true;
  const response = await createStaff(staff);
  assert.equal(response.status, 400);
  assert.match(response.body.message, /already has an account/);
  assert.equal(created.length, 0);
});
