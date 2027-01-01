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

// Staff take a customer's order in the same steps as in order-wizard.spec.js.
const openAsStaff = async (page, path = "/order") => {
  await page.addInitScript(() => {
    localStorage.setItem("token", "test-token");
    localStorage.setItem("role", "admin");
  });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { role: "admin", name: "Staff" } }),
  );
  await page.goto(path);
};
/** A button or a topping's switch. A text has to match the whole name. */
const button = (page, name) => {
  const options = { name, exact: typeof name === "string" };
  return page.getByRole("button", options).or(page.getByRole("switch", options));
};
const title = (page) => page.getByRole("heading", { level: 1 });
const tap = async (page, names) => {
  for (const name of names) await button(page, name).click();
};
const giveDetails = async (page) => {
  await expect(title(page)).toHaveText("Customer's food");
  await button(page, /^Next ·/).click();
  await expect(title(page)).toHaveText("Which block?");
  await button(page, "Block 14").click();
  await expect(title(page)).toHaveText("Customer's phone");
  await expect(page.getByLabel("Phone number")).toBeFocused();
  await page.keyboard.type(customer.phone);
  await expect(title(page)).toHaveText("Check the order");
};
/** Answers new orders, and keeps what was sent. */
const takeOrders = async (page, reply = {}) => {
  const sent = [];
  await page.route("**/api/orders/manual", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { trackingCode: "FD-123456", id: 1, source: "manual", phone: "+251911234567",
      trackUrl: "https://example.test/track/FD-123456", ...reply } });
  });
  return sent;
};
const placed = (page) => page.getByRole("dialog", { name: "Order placed" });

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
  await page.getByRole("button", { name: "Prices" }).click();
  await expect(page.getByLabel("Normal Wrap price", { exact: true })).toHaveValue("80");
  await page.getByLabel("Normal Wrap price", { exact: true }).fill("95");
  await page.getByLabel("Special Wrap price", { exact: true }).fill("130");
  await page.getByLabel("Normal Wrap cost", { exact: true }).fill("70");
  await page.getByLabel("Special Wrap cost", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Save prices" }).click();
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

test("staff take an order in the customer's steps, text the customer and take the next one", async ({ page }) => {
  await openAsStaff(page);
  const sent = await takeOrders(page);
  await expect(title(page)).toHaveText("Which food?");
  await tap(page, ["Wrap, 80 Birr", "Special 110 Birr", "Extra ketchup", "Double felafil", "Add · 125 Birr"]);
  await giveDetails(page);
  await button(page, "Order · 125 Birr cash").click();

  await expect(placed(page)).toContainText("FD-123456");
  await expect(placed(page)).toContainText("Block 14 • 0911 234 567");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ phone: customer.phone, location: "Block 14",
    customerName: "AASTU Student", paymentMethod: "cod", total: 125 });
  expect(sent[0].items).toEqual([{ ...ertib, foodType: "wrap", ertibType: "special",
    extraKetchup: true, doubleFelafil: true, unitPrice: 125, lineTotal: 125 }]);

  // The link is the real website's, whatever address this page or the server has.
  const link = "https://fetan.delivery/track/FD-123456";
  await expect(placed(page).getByLabel("Message to the customer")).toHaveValue(new RegExp(`Track your order here: ${link}$`));
  await expect(placed(page).getByRole("link", { name: "Telegram" }))
    .toHaveAttribute("href", new RegExp(`url=${encodeURIComponent(link)}&text=`));

  const notes = [];
  await page.route("**/api/orders/log-sms", (route) => {
    notes.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await placed(page).getByLabel("Message to the customer").fill("Hello & welcome");
  const sms = placed(page).getByRole("link", { name: "Send SMS", exact: true });
  await expect(sms).toHaveAttribute("href", "sms:+251911234567?body=Hello%20%26%20welcome");
  await sms.click();
  await expect.poll(() => notes).toEqual([{ orderId: 1, trackingCode: "FD-123456", type: "confirmation",
    messageText: "Hello & welcome", recipientPhone: "+251911234567" }]);
  await expect(placed(page).getByRole("link", { name: "Send SMS again" })).toBeVisible();

  // The next customer starts with nothing from this one, and it is not kept here.
  await button(page, "New order").click();
  await expect(placed(page)).toHaveCount(0);
  await expect(title(page)).toHaveText("Which food?");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("FD-123456");
  expect(await page.evaluate(() => localStorage.getItem("ertib_last_order"))).toBeNull();
  await tap(page, ["Ertib, 50 Birr", "Felafil", "Add · 50 Birr"]);
  await giveDetails(page);
  await button(page, "Order · 50 Birr cash").click();
  await expect(placed(page)).toBeVisible();
  expect(sent[1].items).toEqual([{ ...ertib, Felafil: false, unitPrice: 50, lineTotal: 50 }]);
});

test("a food tapped on the menu opens for staff, and the name can be added", async ({ page }) => {
  await openAsStaff(page, "/order?food=wrap");
  const sent = await takeOrders(page);
  await expect(title(page)).toHaveText("Wrap");
  await button(page, "Add · 80 Birr").click();
  await giveDetails(page);
  await button(page, /^AASTU Student/).click();
  await expect(page.getByLabel("Customer's name")).toBeFocused();
  await expect(page.getByLabel("Customer's name")).toHaveValue("");
  await page.keyboard.type("Sara");
  await page.keyboard.press("Enter");
  await expect(button(page, /^Sara/)).toBeVisible();
  await button(page, "Order · 80 Birr cash").click();
  await expect(placed(page).getByLabel("Message to the customer")).toHaveValue(/^Hello Sara!/);
  expect(sent[0].customerName).toBe("Sara");
  // Closing the window also leads to the next order.
  await placed(page).getByRole("button", { name: "Close" }).click();
  await expect(title(page)).toHaveText("Which food?");
  await tap(page, ["Sambusa, 15 Birr", "Add · 15 Birr"]);
  await giveDetails(page);
  await expect(button(page, /^AASTU Student/)).toBeVisible();
});

test("a transfer order offers the payment message first", async ({ page }) => {
  await openAsStaff(page);
  const sent = await takeOrders(page, { paymentStatus: "unpaid" });
  await tap(page, ["Ertib, 50 Birr", "Add · 50 Birr"]);
  await giveDetails(page);
  await tap(page, ["Transfer", "Order · 50 Birr"]);
  const text = placed(page).getByLabel("Message to the customer");
  await expect(text).toHaveValue(/Payment is still required.*50\.00 Birr/s);
  await button(page, "Tracking").click();
  await expect(text).toHaveValue(/is confirmed/);
  expect(sent[0].paymentMethod).toBe("online");
});

test("staff choose what to do when the number already has an order", async ({ page }) => {
  await openAsStaff(page);
  const sent = [];
  await page.route("**/api/orders/manual", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill(sent.at(-1).forceCreateDuplicate
      ? { json: { trackingCode: "FD-777777", id: 2 } }
      : { status: 409, json: { code: "EXISTING_PHONE_ORDER", existingOrder: { trackingCode: "FD-123456" } } });
  });
  const takeDonut = async () => {
    await tap(page, ["Donut, 20 Birr", "Add · 20 Birr"]);
    await giveDetails(page);
    await button(page, "Order · 20 Birr cash").click();
  };
  const dialog = page.getByRole("dialog", { name: "This number already has an order" });
  await takeDonut();
  await expect(dialog.getByRole("button", { name: "See that order" })).toBeVisible();
  await button(page, "Make a second order").click();
  await expect(placed(page)).toContainText("FD-777777");
  await expect(dialog).toHaveCount(0);
  await button(page, "New order").click();

  await takeDonut();
  await button(page, "Add this food to it").click();
  await expect(title(page)).toHaveText("Change the order");
  await expect(page.getByText("Food added. Save to finish.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await expect(button(page, "Save changes · 70 Birr")).toBeVisible();
  // The food came with the tap, so after a refresh the page must not claim it.
  await page.reload();
  await expect(button(page, "Save changes · 50 Birr")).toBeVisible();
  await expect(page.getByText("Food added. Save to finish.")).toHaveCount(0);
});

test("staff edit of an order keeps its details, payment, phone format and sold-out food", async ({ page }) => {
  await page.route("**/api/availability", (route) => route.fulfill({ json: {
    weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "23:59",
    itemAvailability: { ertib: false },
  } }));
  await openAsStaff(page, "/order?edit=FD-123456");
  await expect(title(page)).toHaveText("Change the order");
  await expect(button(page, /^0911 234 567/)).toBeVisible();
  await expect(button(page, /^Test Customer/)).toBeVisible();
  await button(page, /^Block 14/).click();
  await button(page, "Block 2").click();
  let request;
  await page.route("**/api/orders/track/FD-123456", async (route) => {
    if (route.request().method() === "PUT") request = route.request();
    await route.fulfill({ json: { trackingCode: "FD-123456", paymentStatus: "partially_paid" } });
  });
  await button(page, "Save changes · 50 Birr").click();
  await expect(page).toHaveURL(/track\/FD-123456#payment-card$/);
  expect(request.postDataJSON()).toMatchObject({
    customerName: customer.customerName, phone: "+251911234567", location: "Block 2", paymentMethod: "online",
    items: [{ foodType: "ertib" }],
  });
});

test("staff cannot pick sold-out food for a new order", async ({ page }) => {
  await page.route("**/api/availability", (route) => route.fulfill({ json: {
    weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "23:59",
    itemAvailability: { wrap: false },
  } }));
  await openAsStaff(page);
  await expect(button(page, "Ertib, 50 Birr")).toBeEnabled();
  await expect(button(page, "Wrap, 80 Birr")).toHaveCount(0);
});

for (const width of [320, 375, 768, 1280]) {
  test(`staff steps fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await openAsStaff(page);
    await takeOrders(page, { paymentStatus: "unpaid" });
    const expectFits = async () => expect(await page.evaluate(() =>
      [...document.querySelectorAll("main *")]
        .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
        .map((el) => `${el.tagName}.${el.className}`))).toEqual([]);
    await expect(title(page)).toHaveText("Which food?");
    await expectFits();
    await tap(page, ["Ertib, 50 Birr", "Add · 50 Birr"]);
    await giveDetails(page);
    await expectFits();
    await tap(page, ["Transfer", "Order · 50 Birr"]);
    await expect(placed(page)).toBeVisible();
    await expectFits();
    // The window, and the words inside every button. The tick of a chosen one sits on its corner.
    expect(await placed(page).evaluate((el) => [el, ...el.querySelectorAll("button:not([aria-pressed=true]), a")]
      .filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ textContent }) => textContent))).toEqual([]);
  });
}
