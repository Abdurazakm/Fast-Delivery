import { expect, test } from "@playwright/test";

// Most customers order on a phone: every page has to work on a small one, held
// sideways, and with the large letters many people set.
const item = {
  foodType: "ertib", ertibType: "special", quantity: 1, Felafil: true, spices: true,
  ketchup: true, extraKetchup: true, doubleFelafil: true, unitPrice: 230, lineTotal: 230,
};
const order = {
  id: 1, trackingCode: "FD-123456", status: "pending", paymentStatus: "unpaid", paymentMethod: "online",
  total: 230, customerName: "AASTU Student", phone: "0911234567", location: "Block 14",
  items: [item], createdAt: "2026-11-02T11:50:00Z", statusHistory: [],
};
// The widest things staff see: long names, a receipt to check, money owed.
const staffOrders = [
  { ...order, customerName: "Abdurahman Muhammednur", paymentStatus: "partially_paid", amountPaid: 100 },
  { ...order, id: 2, trackingCode: "FD-123457", status: "no_show", paymentStatus: "rejected", paymentProofUrl: "/uploads/receipt.jpg" },
  { ...order, id: 3, trackingCode: "FD-123458", status: "arrived", paymentMethod: "cod", paymentStatus: "pending_cash" },
];
const customer = { customerName: "AASTU Student", phone: "0911234567", location: "Block 14" };

async function setup(page, { basket, role } = {}) {
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me") && !role) return route.fulfill({ status: 401, json: {} });
    let json = {};
    if (path.endsWith("/auth/me")) json = { id: 17, role, name: "AASTU Student", phone: "+251911234567", block: "Block 14" };
    if (path.endsWith("/availability"))
      json = { weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "18:00", itemAvailability: {} };
    if (path.endsWith("/server-time")) json = { serverTime: "2026-11-02T12:00:00Z" };
    if (path.endsWith("/orders/pricing"))
      json = { ertibNormalPrice: 170, ertibSpecialPrice: 200, wrapNormalPrice: 170, extraKetchupPrice: 20, doubleFelafilPrice: 30 };
    if (path.includes("/orders/track/")) json = order;
    if (path.endsWith("/my-history")) json = [order];
    if (path.endsWith("/api/orders")) json = { data: staffOrders };
    if (path.endsWith("/manual-orders")) json = [];
    return route.fulfill({ json });
  });
  await page.addInitScript((data) => {
    localStorage.setItem("pwa_install_dismissed_until", "9999999999999");
    localStorage.setItem("ertib_guest_delivery", JSON.stringify(data.customer));
    if (data.basket) sessionStorage.setItem("ertib_basket", JSON.stringify(data.basket));
    if (data.role) {
      localStorage.setItem("token", "test-login");
      localStorage.setItem("role", data.role);
    }
  }, { customer, basket, role });
}

const findProblems = (page) => page.evaluate(() => {
  const name = (el) => (el.innerText || el.ariaLabel || el.placeholder || el.className).trim().slice(0, 40);
  const isSeen = (el) => el.offsetWidth > 1 && el.offsetHeight > 1;
  // A link inside a sentence is as high as its line, and the words beside a
  // small box can be tapped too.
  const taps = [...document.querySelectorAll("button, a, select, textarea, input:not([type=file])")]
    .filter((el) => isSeen(el) && !el.closest("p"))
    .map((el) => (el.matches("[type=checkbox], [type=radio]") ? el.closest("label") || el : el));
  const texts = [...document.querySelectorAll("body *")].filter((el) =>
    isSeen(el) && [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()));
  return [
    ...(document.documentElement.scrollWidth > innerWidth + 1 ? ["the page slides sideways"] : []),
    // The staff's table of orders slides sideways in its own box.
    ...taps.filter((el) => !el.closest(".orders-scroll") && el.getBoundingClientRect().right > innerWidth + 1).map((el) => `off the screen: ${name(el)}`),
    ...taps.filter((el) => Math.min(el.offsetWidth, el.offsetHeight) < 38).map((el) => `hard to tap: ${name(el)}`),
    ...texts.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 11).map((el) => `hard to read: ${name(el)}`),
    ...[...document.querySelectorAll("select, textarea, input:not([type=file])")]
      .filter((el) => isSeen(el) && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `an iPhone zooms in on: ${name(el)}`),
  ];
});

const PAGES = [
  ["home", "/", /Leyla Fast Food or 3H/],
  ["order", "/order", /What would you like/],
  ["paying", "/track/FD-123456", /Now pay 230 Birr/],
  ["sign in", "/login", /Welcome back/],
  ["new account", "/register", /Create/],
];
for (const [name, path, text] of PAGES) {
  test(`${name}: easy to read and tap on a small phone, also with large letters`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await setup(page);
    await page.goto(path);
    await expect(page.getByRole("heading", { name: text }).first()).toBeVisible();
    await expect.poll(() => findProblems(page)).toEqual([]);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.addStyleTag({ content: "html { font-size: 125% }" });
    await expect.poll(() => findProblems(page)).toEqual([]);
  });
}

test("profile: all four sections are in view and easy to use on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await setup(page, { role: "user" });
  await page.goto("/profile");
  await expect(page.getByText("FD-123456")).toBeVisible();
  for (const name of ["Orders", "Block", "Password", "Help"]) {
    await page.getByRole("button", { name, exact: true }).click();
    expect(await findProblems(page), name).toEqual([]);
  }
  await expect(page.getByRole("link", { name: "Telegram @ABDURAZACQ" })).toHaveAttribute("href", "https://t.me/ABDURAZACQ");
  await page.getByRole("button", { name: "Edit profile" }).click();
  expect(await findProblems(page), "Edit profile").toEqual([]);
});

test("staff pages fit a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await setup(page, { role: "admin" });
  await page.goto("/admin");
  await expect(page.getByText("FD-123456")).toBeVisible();
  await expect.poll(() => findProblems(page)).toEqual([]);
  for (const [button, dialog] of [["See receipt", "Check the receipt"], ["More for FD-123456", /FD-123456/], ["Message all", "Message all customers"]]) {
    await page.getByRole("button", { name: button }).first().click();
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    expect(await findProblems(page), button).toEqual([]);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  }
  // The phone's menu stays free.
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await expect(page).toHaveURL(/profile/);

  await page.goto("/availability");
  await expect(page.getByRole("button", { name: "Pause orders" })).toBeVisible();
  for (const name of ["Hours", "Food", "Prices", "Staff"]) {
    await page.getByRole("button", { name, exact: true }).click();
    expect(await findProblems(page), name).toEqual([]);
  }
});

test("the order check says where, then what, then how to pay, all in view", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await setup(page, { basket: [item] });
  await page.goto("/order");
  await page.getByRole("button", { name: /^Back to your order/ }).click();
  const parts = [/^Block 14/, /0911 234 567/, /^Change Ertib/, "Add Ertib", /^Cash/, /^Order ·/];
  // Tried again until the page has glided into place.
  await expect(async () => {
    const boxes = [];
    for (const name of parts) boxes.push(await page.getByRole("button", { name }).boundingBox());
    for (const [index, box] of boxes.entries()) {
      const end = boxes[index + 1]?.y ?? 560;
      expect(box.y + box.height, String(parts[index])).toBeLessThanOrEqual(end + 1);
    }
  }).toPass({ timeout: 5000 });
  // The parts are clearly apart, all by the same gap.
  const gaps = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll(".ow-check > *")].map((el) => el.getBoundingClientRect());
    return boxes.slice(1).map((box, index) => Math.round(box.top - boxes[index].bottom));
  });
  expect(gaps).toHaveLength(3);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(16);
});

test("the top of the home page says until when to order, and follows the clock", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install({ time: new Date("2026-11-02T13:00:00Z") });
  await setup(page);
  await page.route("**/api/server-time", async (route) =>
    route.fulfill({ json: { serverTime: await page.evaluate(() => new Date().toISOString()) } }));
  await page.goto("/menu"); // An old link. The home page has all the food.
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.getByRole("heading", { level: 1, name: /^Leyla Fast Food or 3H/ })).toBeVisible();
  await expect(page.locator(".open-card-status")).toHaveText("OpenOrder before 6:00 PM");
  // One line, and two rows of food are still in view above the menu.
  const status = page.locator(".open-card-status");
  expect((await status.boundingBox()).height).toBeLessThan(52);
  const nav = await page.getByRole("navigation", { name: "Mobile Navigation" }).boundingBox();
  const fetira = await page.getByRole("button", { name: /^Fetira/ }).getByText("Fetira").boundingBox();
  expect(fetira.y + fetira.height).toBeLessThan(nav.y);

  await page.clock.fastForward("01:35:00");
  await expect(status).toHaveText("25 min leftOrder before 6:00 PM");
  expect((await status.boundingBox()).height).toBeLessThan(52);
  await page.clock.fastForward("00:26:00");
  await expect(status).toHaveText("Closed for todayOrdering closes at 6:00 PM");
});

test("a computer shows Home, Order and Track at the top, and no Menu", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await setup(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Desktop Navigation" });
  await expect(nav.getByRole("link")).toHaveText(["Home", "Order", "Track"]);
});

test("a phone held sideways leaves room for the questions", async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await setup(page);
  await page.goto("/order?food=ertib");
  await expect(page.getByRole("switch")).toHaveCount(5);
  const room = await page.evaluate(() =>
    document.querySelector(".ow-bar").getBoundingClientRect().top -
    document.querySelector(".ow-top").getBoundingClientRect().bottom);
  expect(room).toBeGreaterThan(200);
  await expect(page.getByRole("button", { name: /^Add ·/ })).toBeInViewport({ ratio: 1 });
});
