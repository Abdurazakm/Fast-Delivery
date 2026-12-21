const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

// Exercise the real auth router without a database or production credentials.
process.env.JWT_SECRET = 'auth-register-local-test-only';
let created;
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub('../src/config/prisma', {
  user: {
    findUnique: async () => null,
    create: async ({ data }) => { created.push(data); return { id: created.length, ...data }; },
  },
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
beforeEach(() => { created = []; });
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
