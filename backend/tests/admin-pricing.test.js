const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { normalizePricing } = require("../src/config/pricing");

process.env.JWT_SECRET = "local-pricing-test-only";
let stored = { id: 1, ...normalizePricing({ ertibNormalPrice: 50, ertibSpecialPrice: 70,
  ertibNormalCost: 40, ertibSpecialCost: 55, wrapNormalPrice: 80, wrapSpecialPrice: 110,
  wrapNormalCost: 60, wrapSpecialCost: 90 }) };
let emitted;
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub("../src/config/prisma", { user: {
  findUnique: async () => ({ id: 1, name: "Admin", role: "admin" }),
}, pricing: {
  findFirst: async () => stored,
  update: async ({ data }) => { stored = { ...stored, ...data }; return stored; },
} });
stub("../src/socket", { emitPricingUpdated: (pricing) => { emitted = pricing; } });
const router = require("../src/routes/adminRoutes");
let server;
let url;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/admin", router);
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  url = `http://127.0.0.1:${server.address().port}/admin/pricing`;
});
after(() => new Promise((resolve) => server.close(resolve)));

test("admin persists Wrap independently and later Ertib edits preserve it", async () => {
  const headers = { "Content-Type": "application/json",
    Authorization: `Bearer ${jwt.sign({ id: 1, role: "admin" }, process.env.JWT_SECRET)}` };
  const wrap = { wrapNormalPrice: 95, wrapSpecialPrice: 130, wrapNormalCost: 70, wrapSpecialCost: 100 };
  let response = await fetch(url, { method: "PUT", headers, body: JSON.stringify(wrap) });
  assert.equal(response.status, 200);
  let data = await response.json();
  for (const [key, value] of Object.entries(wrap)) {
    assert.equal(data[key], value);
    assert.equal(stored[key], value);
    assert.equal(emitted[key], value);
  }
  assert.equal(data.ertibNormalPrice, 50);
  assert.equal(data.ertibSpecialPrice, 70);

  response = await fetch(url, { method: "PUT", headers, body: JSON.stringify({ ertibNormalPrice: 55 }) });
  assert.equal(response.status, 200);
  data = await response.json();
  assert.equal(data.ertibNormalPrice, 55);
  for (const [key, value] of Object.entries(wrap)) assert.equal(data[key], value);

  response = await fetch(url, { headers });
  assert.equal(response.status, 200);
  data = await response.json();
  for (const [key, value] of Object.entries(wrap)) assert.equal(data[key], value);
});

test("a blank or invalid price is refused and nothing is saved", async () => {
  const headers = { "Content-Type": "application/json",
    Authorization: `Bearer ${jwt.sign({ id: 1, role: "admin" }, process.env.JWT_SECRET)}` };
  const save = async (body) => (await fetch(url, { method: "PUT", headers, body: JSON.stringify(body) })).status;
  const before = { ...stored };
  for (const value of ["", "  ", null, "abc", -5, true]) {
    assert.equal(await save({ sambusaPrice: 35, ertibNormalPrice: value }), 400, JSON.stringify(value));
  }
  assert.deepEqual(stored, before);
  assert.equal(await save({ extraKetchupPrice: 0, sambusaPrice: "35" }), 200); // A free extra is allowed.
  assert.equal(stored.extraKetchupPrice, 0);
  assert.equal(stored.sambusaPrice, 35);
});
