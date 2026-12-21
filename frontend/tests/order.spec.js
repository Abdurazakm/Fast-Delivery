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
  location: "Block 14, Room 204",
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

test("Wrap menu entry customizes and submits with its own product identity", async ({ page }) => {
  await page.goto("/menu");
  await expect(page.getByRole("button", { name: "Main Meals (3)" })).toBeVisible();
  await page.getByRole("heading", { name: "Wrap", exact: true }).click();
  await expect(page).toHaveURL(/order\?food=wrap$/);
  await page.getByRole("button", { name: "Customize Wrap configuration 1" }).click();
  await expect(page.getByText("Wrap Type (ቂጣ)", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Special (110 Birr)" }).click();
  await page.getByRole("button", { name: "Loaded Double Extras" }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  let payload;
  await page.route("**/api/orders", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-123456" } });
  });
  await page.route("**/api/orders/track/FD-123456", (route) => route.fulfill({ json: {
    ...payload, trackingCode: "FD-123456", status: "pending", createdAt: new Date().toISOString(),
  } }));
  await page.getByRole("button", { name: "Place order · 125 Birr" }).click();
  await expect.poll(() => payload).toBeTruthy();
  expect(payload.items).toEqual([{ ...ertib, foodType: "wrap", ertibType: "special",
    extraKetchup: true, doubleFelafil: true, unitPrice: 125, lineTotal: 125 }]);
  await page.getByRole("button", { name: /^Order Summary/ }).click();
  await expect(page.getByText("Special Wrap", { exact: true })).toBeVisible();
});

test("Wrap configurations merge by toppings and stay separate from Ertib", async ({ page }) => {
  await page.goto("/order?food=wrap");
  await page.getByRole("button", { name: "Customize Wrap configuration 1" }).click();
  await page.getByRole("button", { name: "No Spice Mild" }).click();
  await page.getByRole("button", { name: "Add another item", exact: true }).click();
  await page.getByRole("button", { name: "Add Wrap", exact: true }).click();
  await page.getByRole("button", { name: "Add Wrap", exact: true }).click();
  await page.getByRole("button", { name: "Add Ertib", exact: true }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(page.getByRole("button", { name: /^Edit Wrap configuration/ })).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Edit Ertib configuration/ })).toHaveCount(1);
  let payload;
  await page.route("**/api/orders", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-123456" } });
  });
  await page.getByRole("button", { name: "Place order · 290 Birr" }).click();
  await expect.poll(() => payload).toBeTruthy();
  expect(payload.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ foodType: "wrap", spices: false, quantity: 1 }),
    expect.objectContaining({ foodType: "wrap", spices: true, quantity: 2 }),
    expect.objectContaining({ foodType: "ertib", quantity: 1 }),
  ]));
});

test("sold-out Wrap is disabled on the menu and excluded from the food picker", async ({ page }) => {
  await page.route("**/api/availability", (route) => route.fulfill({ json: {
    weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "23:59",
    itemAvailability: { wrap: false },
  } }));
  await page.goto("/menu");
  await expect(page.getByRole("button", { name: "Sold Out", exact: true })).toBeDisabled();
  await page.goto("/order");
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

test("default order reaches review without customization and submits the existing contract", async ({
  page,
}) => {
  await page.goto("/order");
  await expect(
    page.getByRole("button", { name: "Customize Ertib configuration 1" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(
    page.getByRole("button", { name: "Place order · 50 Birr" }),
  ).toBeVisible();
  let payload;
  await page.route("**/api/orders", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-123456" } });
  });
  await page.getByRole("button", { name: "Place order · 50 Birr" }).click();
  await expect(page).toHaveURL(/track\/FD-123456\?justPlaced=1$/);
  expect(payload).toMatchObject({
    ...customer,
    total: 50,
    paymentMethod: "cod",
    changeRequested: "exact",
    items: [{ ...ertib, unitPrice: 50, lineTotal: 50 }],
  });
});

test("different configurations remain separate and identical configurations merge", async ({
  page,
}) => {
  await page.goto("/order");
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
  await expect(
    page.getByRole("button", { name: "Place order · 100 Birr" }),
  ).toBeVisible();
});

test("targeted delivery edit retains online payment and edit submits PUT", async ({
  page,
}) => {
  await page.goto("/order?edit=FD-123456");
  await page.getByRole("button", { name: /^Review order/ }).click();
  await page.getByRole("button", { name: "Edit delivery details" }).click();
  await expect(page.getByLabel("Your Name", { exact: true })).toBeFocused();
  await page.getByLabel("AASTU Dorm Block & Room").fill("Block 2");
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(
    page.getByRole("button", { name: /Telebirr \/ CBE/ }),
  ).toHaveAttribute("aria-pressed", "true");
  let request;
  await page.route("**/api/orders/track/FD-123456", async (route) => {
    if (route.request().method() === "PUT") request = route.request();
    await route.fulfill({
      json: { trackingCode: "FD-123456", paymentStatus: "partially_paid" },
    });
  });
  await page.getByRole("button", { name: "Save changes · 50 Birr" }).click();
  await expect(page).toHaveURL(/track\/FD-123456#payment-card$/);
  expect(request.method()).toBe("PUT");
  expect(request.postDataJSON()).toMatchObject({
    location: "Block 2",
    paymentMethod: "online",
  });
});

test("duplicate response retains cart and offers recovery without customer override", async ({
  page,
}) => {
  await page.goto("/order");
  await page.getByRole("button", { name: /^Review order/ }).click();
  await page.route("**/api/orders", (route) =>
    route.fulfill({
      status: 409,
      json: {
        code: "EXISTING_PHONE_ORDER",
        existingOrder: { trackingCode: "FD-654321" },
      },
    }),
  );
  await page.getByRole("button", { name: "Place order · 50 Birr" }).click();
  await expect(
    page.getByRole("button", { name: "Edit Previous Order" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Create Anyway/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Place order · 50 Birr" }),
  ).toBeEnabled();
});

test("mixed preset preserves package quantities, extras, and totals", async ({
  page,
}) => {
  await page.addInitScript(
    ({ customer, ertib }) => {
      localStorage.setItem(
        "ertib_last_order",
        JSON.stringify({
          ...customer,
          paymentMethod: "cod",
          items: [
            { ...ertib, quantity: 2, extraKetchup: true },
            { foodType: "fetira", quantity: 2, defaultEggs: 3, extraEggs: 2 },
            { foodType: "donut", quantity: 3, donutPairsPerPackage: 2 },
            { foodType: "sambusa", quantity: 2 },
            { foodType: "boiled_egg", quantity: 1 },
          ],
        }),
      );
    },
    { customer, ertib },
  );
  await page.goto("/order");
  await page.getByRole("button", { name: "Order again" }).click();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(
    page.getByRole("button", { name: "Place order · 585 Birr" }),
  ).toBeVisible();
  await expect(page.getByText(/3 packages of Donuts/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Edit .* configuration/ }),
  ).toHaveCount(5);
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
  await page.getByLabel("Customer Dorm Block & Room").fill(customer.location);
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
  test(`cart and review fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/order?food=donut");
    await page.screenshot({ path: `test-results/cart-${width}.png`, fullPage: true });
    await expect(
      page.getByRole("button", { name: /^Review order/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("body *")]
          .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
          .map((el) => `${el.tagName}.${el.className}`),
      ),
    ).toEqual([]);
    await page
      .getByRole("button", { name: /^Review order/ })
      .click();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("body *")]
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
  await page.goto("/order");
  await page.getByRole("button", { name: "Customize Ertib configuration 1" }).click();
  await page.getByRole("button", { name: "No Spice Mild" }).click();
  await page.getByRole("button", { name: "Add another item", exact: true }).click();
  await page.getByRole("button", { name: "Add Ertib", exact: true }).click();
  await page.getByRole("button", { name: "Add Ertib", exact: true }).click();
  await page.getByRole("button", { name: "Add Fetira", exact: true }).click();
  await page.getByRole("button", { name: "Add Fetira", exact: true }).click();
  await page.screenshot({ path: "test-results/quick-add-320.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "No Spice Mild" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Customize .* configuration/ })).toHaveCount(3);
  await page.getByRole("button", { name: /^Review order/ }).click();
  let payload;
  await page.route("**/api/orders", async route => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-123456" } });
  });
  await page.getByRole("button", { name: /Place order/ }).click();
  await expect.poll(() => payload).toBeTruthy();
  expect(payload.total).toBe(350);
  expect(payload.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ foodType: "ertib", spices: false, quantity: 1 }),
    expect.objectContaining({ foodType: "ertib", spices: true, quantity: 2 }),
    expect.objectContaining({ foodType: "fetira", quantity: 2, extraEggs: 0 }),
  ]));
});

test("first-time delivery stays open while typing and can be saved then changed", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("ertib_guest_delivery"));
  await page.goto("/order");
  await page.getByLabel("Your Name", { exact: true }).fill(customer.customerName);
  await page.getByLabel("Phone Number", { exact: true }).fill(customer.phone);
  const location = page.getByLabel("AASTU Dorm Block & Room");
  await location.pressSequentially(customer.location);
  await expect(location).toHaveValue(customer.location);
  await expect(location).toBeFocused();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(location).toHaveCount(0);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await expect(location).toHaveValue(customer.location);
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(page.getByRole("button", { name: /Place order/ })).toBeVisible();
});

test("Order again uses current prices and clearly excludes unavailable items", async ({ page }) => {
  await page.addInitScript(({ customer, ertib }) => localStorage.setItem("ertib_last_order", JSON.stringify({
    ...customer, items: [{ ...ertib, quantity: 2, unitPrice: 1 }, { foodType: "donut", quantity: 1 }], paymentMethod: "online",
  })), { customer, ertib });
  await page.route("**/api/availability", route => route.fulfill({ json: {
    weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "23:59", itemAvailability: { donut: false },
  } }));
  await page.goto("/order");
  await expect(page.getByRole("button", { name: /^Review order/ })).toBeVisible();
  await page.getByRole("button", { name: "Order again" }).click();
  await expect(page.getByText(/Some previous items are unavailable/)).toBeVisible();
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(page.getByRole("button", { name: /Place order.*100 Birr/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Telebirr \/ CBE/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^Edit .* configuration/ })).toHaveCount(1);
});
