const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

// Exercise the real auth router without a database or production credentials.
process.env.JWT_SECRET = 'auth-register-local-test-only';
let created;
let account;
let history;
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub('../src/config/prisma', {
  user: {
    findUnique: async () => {
      if (account instanceof Error) throw account;
      return account;
    },
    create: async ({ data }) => { created.push(data); return { id: created.length, ...data }; },
  },
  order: { findMany: async () => history },
});
const router = require('../src/routes/authRoutes');
let server;
let baseUrl;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/auth', router);
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/auth`;
});
after(() => new Promise(resolve => server.close(resolve)));
beforeEach(() => { created = []; account = null; history = []; });
async function register(extra) {
  const response = await fetch(`${baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test', phone: '0911234567', password: 'local-test-only', block: 'Block 1', ...extra,
    }),
  });
  return { status: response.status, body: await response.json() };
}

for (const role of ['admin', 'employ', 'employee', 'supleyer']) {
  test(`public registration ignores a requested ${role} role`, async () => {
    const response = await register({ role });
    assert.equal(response.status, 201);
    assert.equal(created.length, 1);
    assert.equal(created[0].role, 'user');
    assert.equal(response.body.user.role, 'user');
  });
}
test('public registration without a role creates a normal user', async () => {
  const response = await register();
  assert.equal(response.status, 201);
  assert.equal(created.length, 1);
  assert.equal(created[0].role, 'user');
  assert.equal(created[0].phone, '+251911234567');
  assert.equal(created[0].block, 'Block 1');
  assert.equal(response.body.user.role, 'user');
});

// The app signs people out on 401, so a server problem must not look like one.
const get = async (path, token = jwt.sign({ id: 7, role: 'user' }, process.env.JWT_SECRET)) => {
  const response = await fetch(baseUrl + path, { headers: { Authorization: `Bearer ${token}` } });
  return { status: response.status, body: await response.json() };
};
test('/me answers 401 only when the login itself is no longer good', async () => {
  account = { id: 7, name: 'Test', role: 'user' };
  assert.equal((await get('/me')).status, 200);
  assert.equal((await get('/me', 'not-a-token')).status, 401);
  account = null;
  assert.equal((await get('/me')).status, 401);
  account = new Error('db down');
  assert.equal((await get('/me')).status, 500);
});
test('canceled orders are not counted as active or as money spent', async () => {
  account = { id: 7, name: 'Test', role: 'user', phone: '+251911234567', createdAt: new Date() };
  history = ['pending', 'delivered', 'canceled'].map((status, id) => ({ id, status, total: 100, items: [] }));
  const { body } = await get('/stats');
  assert.equal(body.activeOrders, 1);
  assert.equal(body.totalSpent, 200);
});
