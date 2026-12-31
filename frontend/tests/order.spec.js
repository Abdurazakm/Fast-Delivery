import { test, expect } from "@playwright/test";

const pricing = {
  ertibNormalPrice: 50,
  ertibSpecialPrice: 70,
  wrapNormalPrice: 80,
  wrapSpecialPrice: 110,
  ertibNormalCost: 40,
  ertibSpecialCost: 55,
  wrapNormalCost: 60,
  wrapSpecialCost: 90,
  extraKetchupPrice: 5,
  doubleFelafilPrice: 10,
  fetiraBasePrice: 100,
  fetiraExtraEggPrice: 30,
  donut1PairPackagePrice: 20,
  donut2PairPackagePrice: 35,
  sambusaPrice: 15,
  boiledEggPrice: 20,
};
const customer = {
  customerName: "Test Customer",
  phone: "0911234567",
  location: "Block 14",
};
const ertib = {
  foodType: "ertib",
  ertibType: "normal",
  Felafil: true,
  ketchup: true,
  spices: true,
  extraKetchup: false,
  doubleFelafil: false,
  quantity: 1,
};

// Customers order in the photo steps (order-wizard.spec.js). Staff use this form.
const openStaffForm = async (page, path = "/order") => {
  await page.addInitScript(() => {
    localStorage.setItem("token", "test-token");
    localStorage.setItem("role", "admin");
  });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { role: "admin", name: "Staff" } }),
  );
  await page.goto(path);
};
const fillDelivery = async (page) => {
  await page.getByLabel("Customer Phone Number").fill(customer.phone);
  await page.getByLabel("Customer Dorm Block").fill(customer.location);
};
const confirmOrder = async (page) => {
  let payload;
  await page.route("**/api/orders/manual", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-123456", id: 1, source: "manual" } });
  });
  await page.getByRole("button", { name: "Confirm Order Only" }).click();
  await expect.poll(() => payload).toBeTruthy();
  return payload;
};

test("staff customize a Wrap and submit it with its own product identity", async ({ page }) => {
  await openStaffForm(page, "/order?food=wrap");
  await fillDelivery(page);
  await page.getByRole("button", { name: "Customize Wrap configuration 1" }).click();
  await expect(page.getByText("Wrap Type (ቂጣ)", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Special (110 Birr)" }).click();
  await page.getByRole("button", { name: "Loaded Double Extras" }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  const payload = await confirmOrder(page);
  expect(payload.items).toEqual([{ ...ertib, foodType: "wrap", ertibType: "special",
    extraKetchup: true, doubleFelafil: true, unitPrice: 125, lineTotal: 125 }]);
});

test("staff can leave the felafil out, and double felafil goes with it", async ({ page }) => {
  await openStaffForm(page);
  await fillDelivery(page);
  await page.getByRole("button", { name: "Customize Ertib configuration 1" }).click();
  await page.getByText("Customize toppings and extras").click();
  await page.getByRole("button", { name: /^\+ Double Felafil/ }).click();
  await page.getByRole("button", { name: "Felafil", exact: true }).click();
  await expect(page.getByRole("button", { name: "No Felafil", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Review order/ }).click();
  const payload = await confirmOrder(page);
  expect(payload.items).toEqual([{ ...ertib, Felafil: false, unitPrice: 50, lineTotal: 50 }]);
});

test("Wrap configurations merge by toppings and stay separate from Ertib", async ({ page }) => {
  await openStaffForm(page, "/order?food=wrap");
  await fillDelivery(page);
  await page.getByRole("button", { name: "Customize Wrap configuration 1" }).click();
  await page.getByRole("button", { name: "No Spice Mild" }).click();
  await page.getByRole("button", { name: "Add another item", exact: true }).click();
  await page.getByRole("button", { name: "Add Wrap", exact: true }).click();
  await page.getByRole("button", { name: "Add Wrap", exact: true }).click();
  await page.getByRole("button", { name: "Add Ertib", exact: true }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(page.getByRole("button", { name: /^Edit Wrap configuration/ })).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Edit Ertib configuration/ })).toHaveCount(1);
  const payload = await confirmOrder(page);
  expect(payload.total).toBe(290);
  expect(payload.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ foodType: "wrap", spices: false, quantity: 1 }),
    expect.objectContaining({ foodType: "wrap", spices: true, quantity: 2 }),
    expect.objectContaining({ foodType: "ertib", quantity: 1 }),
  ]));
});

test("sold-out Wrap is left out of the staff food picker", async ({ page }) => {
  await page.route("**/api/availability", (route) => route.fulfill({ json: {
    weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "23:59",
    itemAvailability: { wrap: false },
  } }));
  await openStaffForm(page);
  await page.getByRole("button", { name: "Add another item", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add Wrap", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Ertib", exact: true })).toBeVisible();
});

test("admin saves separate Wrap prices and costs without changing Ertib", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("token", "mock-admin-token");
    localStorage.setItem("role", "admin");
  });
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { id: 1, role: "admin", name: "Admin" } }));
  // The server always returns every price; the page refuses to save blank ones.
  const allPrices = Object.fromEntries([
    "sambusa", "boiledEgg", "fetiraBase", "fetiraExtraEgg", "donut1PairPackage", "donut2PairPackage",
    "donut4PairPackage", "donut6PairPackage", "extraKetchup", "doubleFelafil",
  ].flatMap((name) => [[`${name}Price`, 30], [`${name}Cost`, 20]]));
  let saved;
  await page.route("**/api/admin/pricing", async (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    await route.fulfill({ json: saved || { ...allPrices, ...pricing } });
  });
  await page.goto("/availability");
  await page.getByRole("button", { name: "Dynamic Pricing & Margins" }).click();
  await expect(page.getByLabel("Wrap (Normal) customer price", { exact: true })).toHaveValue("80");
  await page.getByLabel("Wrap (Normal) customer price", { exact: true }).fill("95");
  await page.getByLabel("Wrap (Special) customer price", { exact: true }).fill("130");
  await page.getByLabel("Wrap (Normal) food cost", { exact: true }).fill("70");
  await page.getByLabel("Wrap (Special) food cost", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Save All Prices", exact: true }).click();
  await expect.poll(() => saved).toBeTruthy();
  expect(saved).toMatchObject({ wrapNormalPrice: 95, wrapSpecialPrice: 130,
    wrapNormalCost: 70, wrapSpecialCost: 100, ertibNormalPrice: 50,
    ertibSpecialPrice: 70, ertibNormalCost: 40, ertibSpecialCost: 55 });
});

test.beforeEach(async ({ page }) => {
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body = {};
    if (path.endsWith("/availability"))
      body = {
        weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        cutoffTime: "23:59",
        itemAvailability: {},
      };
    if (path.endsWith("/server-time"))
      body = { serverTime: "2026-11-02T12:00:00Z" };
    if (path.endsWith("/orders/pricing")) body = pricing;
    if (path.endsWith("/edit"))
      body = { ...customer, items: [ertib], paymentMethod: "online" };
    await route.fulfill({ json: body });
  });
  await page.addInitScript((data) => {
    localStorage.setItem("ertib_order_guide_v1", "seen");
    localStorage.setItem("ertib_guest_delivery", JSON.stringify(data));
    localStorage.setItem("pwa_install_dismissed_until", "9999999999999");
  }, customer);
});

test("different configurations remain separate and identical configurations merge", async ({
  page,
}) => {
  await openStaffForm(page);
  await fillDelivery(page);
  await page
    .getByRole("button", { name: "Add another item", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Customize new Ertib", exact: true })
    .click();
  await page.getByRole("button", { name: "No Spice Mild" }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(
    page.getByRole("button", { name: /^Edit Ertib configuration/ }),
  ).toHaveCount(2);
  await page
    .getByRole("button", { name: "Edit Ertib configuration 2" })
    .click();
  await page.getByRole("button", { name: "Standard All Toppings" }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(
    page.getByRole("button", { name: /^Edit Ertib configuration/ }),
  ).toHaveCount(1);
  expect((await confirmOrder(page)).total).toBe(100);
});

test("staff edit of an order keeps its details, payment and phone format", async ({ page }) => {
  await openStaffForm(page, "/order?edit=FD-123456");
  await expect(page.getByLabel("Customer Phone Number")).toHaveValue(customer.phone);
  await page.getByLabel("Customer Dorm Block").fill("Block 2");
  await page.getByRole("button", { name: /^Review order/ }).click();
  let request;
  await page.route("**/api/orders/track/FD-123456", async (route) => {
    if (route.request().method() === "PUT") request = route.request();
    await route.fulfill({ json: { trackingCode: "FD-123456", paymentStatus: "partially_paid" } });
  });
  await page.getByRole("button", { name: "Confirm Order Only" }).click();
  await expect(page).toHaveURL(/track\/FD-123456#payment-card$/);
  expect(request.postDataJSON()).toMatchObject({
    customerName: customer.customerName, phone: "+251911234567", location: "Block 2", paymentMethod: "online",
  });
});

test("staff confirmation uses manual endpoint and preserves next-order reset", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("token", "test-token");
    localStorage.setItem("role", "admin");
  });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { role: "admin", name: "Staff" } }),
  );
  await page.goto("/order");
  await page.getByLabel("Customer Phone Number").fill(customer.phone);
  await page.getByLabel("Customer Dorm Block").fill(customer.location);
  await page.getByRole("button", { name: /^Review order/ }).click();
  let payload;
  await page.route("**/api/orders/manual", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({
      json: { trackingCode: "FD-123456", id: 1, source: "manual" },
    });
  });
  await page.getByRole("button", { name: "Confirm Order Only" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(payload).toMatchObject({ customerName: "AASTU Student", total: 50 });
  expect(
    await page.evaluate(() => localStorage.getItem("last_order_tracking")),
  ).toBeNull();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByLabel("Customer Phone Number")).toHaveValue("");
});

for (const width of [320, 375, 430, 768, 1280]) {
  test(`staff form and review fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openStaffForm(page, "/order?food=donut");
    await fillDelivery(page);
    await page.screenshot({ path: `test-results/cart-${width}.png`, fullPage: true });
    await expect(
      page.getByRole("button", { name: /^Review order/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("main *")]
          .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
          .map((el) => `${el.tagName}.${el.className}`),
      ),
    ).toEqual([]);
    await page
      .getByRole("button", { name: /^Review order/ })
      .click();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("main *")]
          .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
          .map((el) => `${el.tagName}.${el.className}`),
      ),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/review-${width}.png`,
      fullPage: true,
    });
  });
}


test("quick Add keeps standard items compact and preserves customized variants", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await openStaffForm(page);
  await fillDelivery(page);
  await page.getByRole("button", { name: "Customize Ertib configuration 1" }).click();
  await page.getByRole("button", { name: "No Spice Mild" }).click();
  await page.getByRole("button", { name: "Add another item", exact: true }).click();
  await page.getByRole("button", { name: "Add Ertib", exact: true }).click();
  await page.getByRole("button", { name: "Add Ertib", exact: true }).click();
  await page.getByRole("button", { name: "Add Fetira", exact: true }).click();
  await page.getByRole("button", { name: "Add Fetira", exact: true }).click();
  await page.screenshot({ path: "test-results/quick-add-320.png", fullPage: true });
  expect(await page.evaluate(() => document.querySelector("main").scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "No Spice Mild" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Customize .* configuration/ })).toHaveCount(3);
  await page.getByRole("button", { name: /^Review order/ }).click();
  const payload = await confirmOrder(page);
  expect(payload.total).toBe(350);
  expect(payload.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ foodType: "ertib", spices: false, quantity: 1 }),
    expect.objectContaining({ foodType: "ertib", spices: true, quantity: 2 }),
    expect.objectContaining({ foodType: "fetira", quantity: 2, extraEggs: 0 }),
  ]));
});
