import { test, expect } from "@playwright/test";

const pricing = {
  ertibNormalPrice: 50,
  ertibSpecialPrice: 70,
  wrapNormalPrice: 80,
  wrapSpecialPrice: 110,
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

/** Fake server and saved data. `saved: null` is somebody's first visit. */
async function setup(page, { saved = customer, lastOrder, basket, soldOut = [], cutoffTime = "23:59" } = {}) {
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body = {};
    if (path.endsWith("/availability"))
      body = {
        weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        cutoffTime,
        itemAvailability: Object.fromEntries(soldOut.map((food) => [food, false])),
      };
    if (path.endsWith("/server-time")) body = { serverTime: "2026-11-02T12:00:00Z" };
    if (path.endsWith("/orders/pricing")) body = pricing;
    if (path.endsWith("/edit")) body = { ...customer, items: [ertib], paymentMethod: "online" };
    await route.fulfill({ json: body });
  });
  await page.addInitScript(
    (data) => {
      localStorage.setItem("pwa_install_dismissed_until", "9999999999999");
      if (sessionStorage.getItem("test_ready")) return;
      sessionStorage.setItem("test_ready", "yes");
      if (data.saved) localStorage.setItem("ertib_guest_delivery", JSON.stringify(data.saved));
      if (data.lastOrder) localStorage.setItem("ertib_last_order", JSON.stringify(data.lastOrder));
      if (data.basket) sessionStorage.setItem("ertib_basket", JSON.stringify(data.basket));
    },
    { saved, lastOrder, basket },
  );
}

/** Picks the standard Ertib from the photos. */
async function pickErtib(page) {
  for (const name of STANDARD_ERTIB) await button(page, name).click();
}

/** A button or a topping's switch. A text has to match the whole name. */
const button = (page, name) => {
  const options = { name, exact: typeof name === "string" };
  return page.getByRole("button", options).or(page.getByRole("switch", options));
};
const title = (page) => page.getByRole("heading", { level: 1 });

/** Whether the whole element is on screen, and nothing lies over it. */
const isInTheOpen = (locator) => locator.evaluate((el) => {
  const { left, right, top, bottom, width } = el.getBoundingClientRect();
  return top >= 0 && bottom <= innerHeight &&
    [top + 6, bottom - 6].every((y) => el.contains(document.elementFromPoint(left + width / 2, y))) && right <= innerWidth;
});

/** Taps the buttons in order. The last one sends the order; returns what was sent. */
async function order(page, taps) {
  let payload;
  await page.route("**/api/orders", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-123456" } });
  });
  for (const name of taps) await button(page, name).click();
  await expect(page).toHaveURL(/track\/FD-123456(#payment-card)?$/);
  return payload;
}

const STANDARD_ERTIB = ["Ertib, 50 Birr", "Add · 50 Birr"];

// The number of names is the number of taps, from opening the page to ordered.
const QUICK_ORDERS = [
  ["a standard Ertib in 3 taps", [...STANDARD_ERTIB, "Order · 50 Birr cash"], [{ ...ertib, unitPrice: 50, lineTotal: 50 }]],
  ["an Ertib without spice in 4 taps", ["Ertib, 50 Birr", "Spice", "Add · 50 Birr", "Order · 50 Birr cash"],
    [{ ...ertib, spices: false, unitPrice: 50, lineTotal: 50 }]],
  ["a special Wrap with both extras in 6 taps",
    ["Wrap, 80 Birr", "Special 110 Birr", "Extra ketchup", "Double felafil", "Add · 125 Birr", "Order · 125 Birr cash"],
    [{ ...ertib, foodType: "wrap", ertibType: "special", extraKetchup: true, doubleFelafil: true, unitPrice: 125, lineTotal: 125 }]],
  ["two different foods in 5 taps",
    [...STANDARD_ERTIB, "Add Donut", "Add · 20 Birr", "Order · 70 Birr cash"],
    [expect.objectContaining({ foodType: "ertib" }), expect.objectContaining({ foodType: "donut", donutPairsPerPackage: 1, quantity: 1 })]],
  ["two Ertibs, one of them without spice, in 6 taps",
    ["Ertib, 50 Birr", "One more Ertib", "Make one different", "Spice", "Add both · 100 Birr", "Order · 100 Birr cash"],
    [{ ...ertib, unitPrice: 50, lineTotal: 50 }, { ...ertib, spices: false, unitPrice: 50, lineTotal: 50 }]],
  ["two Ertibs, each made another way, in 6 taps",
    ["Ertib, 50 Birr", "Spice", "Add a different Ertib too", "Ketchup", "Add both · 100 Birr", "Order · 100 Birr cash"],
    [{ ...ertib, spices: false, unitPrice: 50, lineTotal: 50 }, { ...ertib, ketchup: false, unitPrice: 50, lineTotal: 50 }]],
  ["three Sambusas in 5 taps", ["Sambusa, 15 Birr", "One more Sambusa", "One more Sambusa", "Add · 45 Birr", "Order · 45 Birr cash"],
    [expect.objectContaining({ foodType: "sambusa", quantity: 3, unitPrice: 15, lineTotal: 45 })]],
  ["a Fetira with four eggs in 5 taps", ["Fetira, 100 Birr", "One more egg", "One more egg", "Add · 160 Birr", "Order · 160 Birr cash"],
    [expect.objectContaining({ foodType: "fetira", defaultEggs: 2, extraEggs: 2, quantity: 1, lineTotal: 160 })]],
  ["four Donuts in 4 taps", ["Donut, 20 Birr", "4 Donuts 35 Birr", "Add · 35 Birr", "Order · 35 Birr cash"],
    [expect.objectContaining({ foodType: "donut", donutPairsPerPackage: 2, quantity: 1, lineTotal: 35 })]],
];

for (const [name, taps, items] of QUICK_ORDERS) {
  test(`orders ${name}`, async ({ page }) => {
    await setup(page);
    await page.goto("/order");
    const payload = await order(page, taps);
    expect(payload.items).toEqual(items);
    expect(payload).toMatchObject({ ...customer, paymentMethod: "cod", changeRequested: "exact" });
    expect(payload.total).toBe(Number(taps.at(-1).match(/\d+/)[0]));
  });
}

test("repeats the usual order in 2 taps, at today's prices and without sold-out food", async ({ page }) => {
  await setup(page, {
    soldOut: ["donut"],
    lastOrder: { ...customer, paymentMethod: "online",
      items: [{ ...ertib, quantity: 2, unitPrice: 1 }, { foodType: "donut", quantity: 1 }] },
  });
  await page.goto("/order");
  await expect(page.getByText("Sold out: Donut")).toBeVisible();
  const payload = await order(page, [/^Your usual/, "Order · 100 Birr"]);
  expect(payload.items).toEqual([{ ...ertib, quantity: 2, unitPrice: 50, lineTotal: 100 }]);
  expect(payload.paymentMethod).toBe("online");
  await expect(page).toHaveURL(/#payment-card$/);
});

test("a first order asks only for the block and the phone number", async ({ page }) => {
  await setup(page, { saved: null });
  await page.goto("/order");
  await pickErtib(page);
  await expect(title(page)).toHaveText("Your food");
  await button(page, "Next · 50 Birr").click();
  await expect(title(page)).toHaveText("Which block?");
  await button(page, "Block 14").click();
  await expect(title(page)).toHaveText("Phone number");
  // The number is ready to be typed, with no tap on the box first.
  await expect(page.getByLabel("Phone number")).toBeFocused();
  await page.keyboard.type("0911234567");
  // The last digit opens the order by itself.
  await expect(title(page)).toHaveText("Check your order");
  const payload = await order(page, ["Order · 50 Birr cash"]);
  expect(payload).toMatchObject({ customerName: "AASTU Student", phone: "0911234567", location: "Block 14" });

  await page.goto("/order");
  await pickErtib(page);
  await expect(title(page)).toHaveText("Check your order");
});

for (const [food, name] of [["ertib", "Ertib"], ["wrap", "Wrap"]]) {
  test(`${name} lists every topping on the same card, Felafil first, and only the switch changes`, async ({ page }) => {
    await setup(page);
    await page.goto(`/order?food=${food}`);
    await expect(title(page)).toHaveText(`Your ${name}`);
    await expect(page.locator("main img")).toHaveCount(0);
    const switches = page.getByRole("switch");
    await expect(switches).toHaveText([/^Felafil/, /^Spice/, /^Ketchup/, /^Extra ketchup\+5 Birr/, /^Double felafil\+10 Birr/]);
    const background = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
    const getColours = (selector) => Promise.all([0, 1, 2, 3, 4].map((index) =>
      background(selector ? switches.nth(index).locator(selector) : switches.nth(index))));
    const mainColour = await background(button(page, /^Add ·/));
    for (const orange of [/^Add ·/, /^Normal/]) {
      expect(await background(button(page, orange))).toBe(mainColour);
      await expect(button(page, orange)).toHaveCSS("color", "rgb(255, 255, 255)");
    }
    expect(await switches.evaluateAll((all) => all.map((el) => el.getAttribute("aria-checked"))))
      .toEqual(["true", "true", "true", "false", "false"]);
    const cards = await getColours();
    expect(new Set(cards).size).toBe(1);
    const off = await background(switches.nth(4).locator("i"));
    expect(off).not.toBe(mainColour);

    await button(page, "Double felafil").click();
    expect(await getColours()).toEqual(cards);
    // The switch fades to the colour of the main button.
    await expect.poll(() => getColours("i")).toEqual([mainColour, mainColour, mainColour, off, mainColour]);
  });
}

for (const [name, price] of Object.entries({ Ertib: 50, Wrap: 80, Fetira: 100, Donut: 20, Sambusa: 15, "Boiled Egg": 20 })) {
  test(`${name}: how many can go up and down on its page and in the order`, async ({ page }) => {
    await setup(page);
    await page.goto("/order");
    await button(page, `${name}, ${price} Birr`).click();
    await expect(button(page, `One less ${name}`)).toBeDisabled();
    await button(page, `One more ${name}`).click();
    await button(page, `One more ${name}`).click();
    await expect(button(page, `Add · ${price * 3} Birr`)).toBeVisible();
    await button(page, `One less ${name}`).click();
    await button(page, `Add · ${price * 2} Birr`).click();
    await button(page, `One more ${name}`).click();
    const payload = await order(page, [`Order · ${price * 3} Birr cash`]);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].quantity).toBe(3);
  });
}

test("a Fetira from an older order has 2 eggs too", async ({ page }) => {
  const old = { foodType: "fetira", defaultEggs: 3, extraEggs: 0, quantity: 1 };
  await setup(page, { lastOrder: { ...customer, items: [old] } });
  await page.goto("/order");
  await button(page, /^Your usual/).click();
  await expect(button(page, "Change Fetira: 2 eggs")).toBeVisible();
  const payload = await order(page, ["Order · 100 Birr cash"]);
  expect(payload.items).toEqual([expect.objectContaining({ defaultEggs: 2, extraEggs: 0, lineTotal: 100 })]);
});

test("Fetira takes 2 to 5 eggs, and changing it keeps how many", async ({ page }) => {
  await setup(page);
  await page.goto("/order?food=fetira");
  await expect(button(page, "One less egg")).toBeDisabled();
  for (let tap = 0; tap < 3; tap++) await button(page, "One more egg").click();
  await expect(button(page, "One more egg")).toBeDisabled();
  await button(page, "One less egg").click();
  await button(page, "One more Fetira").click();
  await button(page, "Add · 320 Birr").click();
  await button(page, "Change Fetira: 4 eggs").click();
  await button(page, "One less egg").click();
  await button(page, "Save · 260 Birr").click();
  const payload = await order(page, ["Order · 260 Birr cash"]);
  expect(payload.items).toEqual([expect.objectContaining({ extraEggs: 1, quantity: 2, lineTotal: 260 })]);
});

test("all the food is chosen and changed before the block and phone are asked", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await setup(page, { saved: null });
  await page.goto("/order");
  // Two different Ertibs, and then a Wrap.
  for (const name of ["Ertib, 50 Birr", "Add a different Ertib too", "Spice", "Add both · 100 Birr"])
    await button(page, name).click();
  await expect(title(page)).toHaveText("Your food");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  // Nothing about the person, or about paying, is here yet.
  for (const name of [/^Block/, "Cash", "Transfer", /^Order ·/])
    await expect(button(page, name)).toHaveCount(0);
  for (const name of ["Add Wrap", "Add · 80 Birr"]) {
    await expect.poll(() => isInTheOpen(button(page, name))).toBe(true);
    await button(page, name).click();
  }
  await expect(title(page)).toHaveText("Your food");
  await expect(page.getByRole("listitem")).toHaveCount(3);
  // The amount and the toppings can be changed here too.
  await button(page, "One more Wrap").click();
  await button(page, /^Change Wrap/).click();
  await button(page, "Ketchup").click();
  await button(page, "Save · 160 Birr").click();
  await button(page, "Next · 260 Birr").click();
  await expect(title(page)).toHaveText("Which block?");
  // Back from the questions opens the food again, with nothing lost.
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Your food");
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await button(page, "Next · 260 Birr").click();
  await button(page, "Block 14").click();
  await page.getByLabel("Phone number").fill("0911234567");
  const payload = await order(page, ["Order · 260 Birr cash"]);
  expect(payload.items).toEqual([
    expect.objectContaining({ foodType: "ertib", spices: true, quantity: 1 }),
    expect.objectContaining({ foodType: "ertib", spices: false, quantity: 1 }),
    expect.objectContaining({ foodType: "wrap", ketchup: false, quantity: 2 }),
  ]);
  expect(payload).toMatchObject({ phone: "0911234567", location: "Block 14" });
});

test("removing all the food, or food that sold out, works before the questions", async ({ page }) => {
  await setup(page, { saved: null, soldOut: ["donut"],
    basket: [ertib, { foodType: "donut", donutPairsPerPackage: 1, quantity: 1 }] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await expect(title(page)).toHaveText("Your food");
  await expect(button(page, /^Next ·/)).toHaveCount(0);
  await button(page, "Remove sold-out food").click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(button(page, "Next · 50 Birr")).toBeVisible();
  await button(page, "Remove Ertib").click();
  await expect(title(page)).toHaveText("What would you like?");
});

test("while ordering on a phone there are no menus, and few things to tap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await setup(page);
  await page.goto("/order");
  const menu = page.getByRole("navigation", { name: "Mobile Navigation" });
  await expect(menu).toBeVisible();
  const taps = () => page.locator("button:visible, a:visible").count();
  await button(page, "Ertib, 50 Birr").click();
  await expect(title(page)).toHaveText("Your Ertib");
  await expect(menu).toBeHidden();
  // The logo, Back, 2 sizes, 5 toppings, a different one, plus (minus is off at
  // 1, but there), and Add.
  expect(await taps()).toBe(12);
  await button(page, "Add · 50 Birr").click();
  await expect(title(page)).toHaveText("Check your order");
  // Back, block, phone, the food with its bin and plus, 6 foods to add, 2 ways
  // to pay, and Order.
  expect(await taps()).toBe(15);
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Your Ertib");
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Add more food");
  // The photos get the room; the logo is still the way out.
  await expect(menu).toBeHidden();
  await expect(page.getByRole("banner").getByRole("link").first()).toBeVisible();
});

// About what a cheap phone shows while the browser's own bars are open.
test("a small phone shows every topping, block and the place without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await setup(page, { saved: null, basket: [ertib, { ...ertib, spices: false }, { ...ertib, foodType: "wrap" }] });
  await page.goto("/order?food=ertib");
  await expect(page.getByRole("switch")).toHaveCount(5);
  await expect.poll(() => isInTheOpen(page.getByRole("switch").last())).toBe(true);
  await button(page, "Add · 50 Birr").click();
  await button(page, /^Next ·/).click();
  await expect.poll(() => isInTheOpen(button(page, "Another place"))).toBe(true);
  await button(page, "Block 14").click();
  await page.getByLabel("Phone number").fill("0911234567");
  await expect(title(page)).toHaveText("Check your order");
  await expect.poll(() => isInTheOpen(button(page, /^Block 14 Arrives/))).toBe(true);
});

test("six foods, each made another way, take 25 taps and no scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await setup(page);
  await page.goto("/order");
  const foods = [
    ["Ertib", "Spice"],
    ["Ertib", "Special 70 Birr", "Ketchup"],
    ["Ertib", "Double felafil"],
    ["Wrap", "Special 110 Birr", "Felafil", "Extra ketchup"],
    ["Wrap", "Spice", "Ketchup"],
    ["Wrap", "Special 110 Birr", "Extra ketchup", "Double felafil"],
  ];
  const names = foods.flatMap(([food, ...changes], index) => [
    index === 0 ? `${food}, 50 Birr` : `Add ${food}`, ...changes, /^Add ·/,
  ]);
  expect(names).toHaveLength(24); // And one for Order.
  for (const name of names) {
    await expect.poll(() => isInTheOpen(button(page, name)), { message: String(name) }).toBe(true);
    await button(page, name).click();
  }
  // The food just added is in view, between the title and the foods to add.
  await expect(page.getByRole("listitem")).toHaveCount(6);
  await expect.poll(() => isInTheOpen(page.getByRole("listitem").last())).toBe(true);
  const payload = await order(page, [/^Order ·/]);
  expect(payload.items.map(({ foodType, ertibType }) => `${ertibType} ${foodType}`)).toEqual([
    "normal ertib", "special ertib", "normal ertib", "special wrap", "normal wrap", "special wrap",
  ]);
});

test("one of several can be made different, and Back keeps them all the same", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await setup(page);
  await page.goto("/order?food=ertib");
  const plus = button(page, "One more Ertib");
  const different = button(page, "Make one different");
  await expect(plus).toBeVisible();
  await expect(different).toHaveCount(0); // One has nothing to differ from.
  const before = await plus.boundingBox();
  await plus.click();
  await expect(different).toBeVisible();
  expect(await plus.boundingBox()).toEqual(before); // A quick second tap still adds one.
  await plus.click();
  await button(page, "Ketchup").click();

  // The last one starts like the others.
  await different.click();
  await expect(title(page)).toHaveText("Your 3rd Ertib");
  await expect(button(page, "Ketchup")).toHaveAttribute("aria-checked", "false");
  await expect(plus).toHaveCount(0);
  await button(page, "Special 70 Birr").click();
  await expect(button(page, "Add all 3 · 170 Birr")).toBeVisible();
  // Going back adds nothing and keeps the three.
  await page.goBack();
  await expect(title(page)).toHaveText("Your Ertib");
  await expect(button(page, "Add · 150 Birr")).toBeVisible();

  await different.click();
  await button(page, "Special 70 Birr").click();
  await button(page, "Add all 3 · 170 Birr").click();
  await expect(page.getByRole("listitem")).toHaveText([/^.*Normal Ertib.*No ketchup2$/, /^.*Special Ertib.*No ketchup1$/]);

  // Also later, for food already in the order. The new one comes right after it.
  await button(page, /^Change Ertib: Normal/).click();
  await different.click();
  await expect(title(page)).toHaveText("Your 2nd Ertib");
  await button(page, "Ketchup").click();
  await button(page, "Save both · 100 Birr").click();
  await expect(page.getByRole("listitem")).toHaveText([/No ketchup1$/, /Normal Ertib.*Ketchup1$/, /Special Ertib/]);
  // Back opens the one just saved, to change it, and not all the pages before.
  await page.goBack();
  await expect(title(page)).toHaveText("Your Ertib");
  await expect(button(page, "Save · 50 Birr")).toBeVisible();
});

test("the food page offers another one, made differently, without hiding anything", async ({ page }) => {
  await setup(page);
  await page.goto("/order?food=ertib");
  const another = button(page, "Add a different Ertib too");
  await expect(another).toBeVisible();
  for (const [width, height] of [[320, 568], [360, 560], [360, 640], [390, 664], [412, 760]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => {
      const line = document.querySelector(".ow-another").getBoundingClientRect();
      const bar = document.querySelector(".ow-bar").getBoundingClientRect();
      return line.height >= 44 && bar.top - line.bottom >= 4;
    }), `${width}x${height}`).toBe(true);
  }

  // Each one gets its own page, which says that the others are safe.
  await button(page, "Spice").click();
  await another.click();
  await expect(title(page)).toHaveText("Your 2nd Ertib");
  const made = page.getByRole("list", { name: "Chosen preferences" }).getByRole("listitem");
  await expect(made).toHaveText(["1 Normal Ertib with felafil and ketchup, no spice"]);
  await expect(button(page, "Spice")).toHaveAttribute("aria-checked", "true");
  await button(page, "Ketchup").click();
  await another.click();
  await expect(title(page)).toHaveText("Your 3rd Ertib");
  await expect(made).toHaveText([
    "1 Normal Ertib with felafil and spice, no ketchup",
    "1 Normal Ertib with felafil and ketchup, no spice",
  ]);
  await button(page, "Special 70 Birr").click();

  // Back shows the one before as it was left.
  await page.goBack();
  await expect(title(page)).toHaveText("Your 2nd Ertib");
  await expect(button(page, "Ketchup")).toHaveAttribute("aria-checked", "false");
  await another.click();
  await button(page, "Special 70 Birr").click();
  await button(page, "Add all 3 · 170 Birr").click();
  await expect(page.getByRole("listitem")).toHaveText([/No spice.*1$/, /No ketchup1$/, /Special Ertib.*1$/]);

  // Someone changing one food is not offered another.
  await button(page, /^Change Ertib: Special/).click();
  await expect(button(page, "Save · 70 Birr")).toBeVisible();
  await expect(another).toHaveCount(0);
});

test("what is already chosen is said in plain words", async ({ page }) => {
  test.slow(); // It opens the page nine times.
  await setup(page);
  const made = page.getByRole("list", { name: "Chosen preferences" }).getByRole("listitem");
  const cases = [
    ["ertib", [], "1 Normal Ertib with felafil, spice and ketchup"],
    ["ertib", ["Special 70 Birr", "Extra ketchup", "Double felafil"], "1 Special Ertib with spice, extra ketchup and double felafil"],
    ["wrap", ["Felafil", "Spice", "Ketchup"], "1 Normal Wrap, no felafil, no spice, no ketchup"],
    ["wrap", ["Felafil", "Spice", "One more Wrap", "One more Wrap"], "2 Normal Wraps with ketchup, no felafil, no spice"],
    ["fetira", ["One more egg"], "1 Fetira with 3 eggs"],
    ["fetira", ["One more Fetira", "One more Fetira"], "2 Fetira with 2 eggs each"],
    ["donut", [/^4 Donuts/], "1 pack of 4 Donuts"],
    ["donut", ["One more Donut", "One more Donut"], "2 packs of 2 Donuts"],
  ];
  for (const [food, taps, words] of cases) {
    await page.goto(`/order?food=${food}`);
    await expect(made).toHaveCount(0); // Nothing is chosen yet.
    for (const name of taps) await button(page, name).click();
    await button(page, /^(Add a different|Make one different)/).click();
    await expect(made).toHaveText([words]);
  }
  // The same one twice is one sentence.
  await page.goto("/order?food=ertib");
  for (let more = 0; more < 2; more++) await button(page, "Add a different Ertib too").click();
  await expect(title(page)).toHaveText("Your 3rd Ertib");
  await expect(made).toHaveText(["2 Normal Ertibs with felafil, spice and ketchup"]);
  // One line each on a usual phone, and never stuck under the button.
  await page.setViewportSize({ width: 360, height: 560 });
  await expect.poll(async () => (await made.first().boundingBox()).height).toBeLessThan(25);
  await button(page, "Spice").click();
  await button(page, "Add a different Ertib too").click();
  await button(page, "Ketchup").click();
  await button(page, "Add a different Ertib too").click();
  await expect(made).toHaveCount(3);
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => isInTheOpen(made.last())).toBe(true);
});

test("made different but left the same, they stay together", async ({ page }) => {
  await setup(page);
  await page.goto("/order?food=fetira");
  await button(page, "One more Fetira").click();
  await button(page, "Make one different").click();
  await button(page, "Add both · 200 Birr").click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("listitem")).toHaveText(/2$/);
  // Nothing about a Sambusa can be different.
  await button(page, "Add Sambusa").click();
  await button(page, "One more Sambusa").click();
  await expect(button(page, "Add · 30 Birr")).toBeVisible();
  await expect(button(page, "Make one different")).toHaveCount(0);
});

test("only food that is on sale can be added, and Back returns to the order", async ({ page }) => {
  await setup(page, { basket: [ertib], soldOut: ["fetira"] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await expect(page.getByRole("group", { name: "Add more food" }).getByRole("button")).toHaveCount(5);
  await expect(button(page, "Add Fetira")).toHaveCount(0);
  await button(page, "Add Sambusa").click();
  await page.goBack();
  await expect(title(page)).toHaveText("Check your order");
  await expect(page.getByRole("listitem")).toHaveCount(1);
});

test("a food tapped on the home page opens without waiting for the server again", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await expect(button(page, "Ertib, 50 Birr")).toBeVisible();
  // From now on the server does not answer.
  await page.route("**/api/availability", () => {});
  await page.route("**/api/orders/pricing", () => {});
  await button(page, "Ertib, 50 Birr").click();
  await button(page, "Add · 50 Birr").click();
  await expect(button(page, "Order · 50 Birr cash")).toBeVisible();
});

test("quick taps on − stop at 1 and never remove the food", async ({ page }) => {
  await setup(page, { basket: [{ ...ertib, quantity: 3 }] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  const box = await button(page, "One less Ertib").boundingBox();
  await page.waitForTimeout(500); // The screen itself takes no taps at first.
  for (let tap = 0; tap < 5; tap++) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await expect(button(page, "Order · 50 Birr cash")).toBeVisible();
  // The bin itself still works.
  await button(page, "Remove Ertib").click();
  await expect(title(page)).toHaveText("What would you like?");
});

// A phone fills in a saved number, or a quick tap comes, before a slow page has caught up.
test("answers that come at once still open the right screen", async ({ page }) => {
  /** Taps the button, and uses the next screen the moment it is there. */
  const tapThen = (name, selector, value) => button(page, name).evaluate(async (el, [next, text]) => {
    el.click();
    for (let i = 0; i < 100 && !document.querySelector(next); i++) await null;
    const target = document.querySelector(next);
    if (!text) return target.click();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(target, text);
    target.dispatchEvent(new Event("input", { bubbles: true }));
  }, [selector, value]);

  await setup(page, { saved: null });
  await page.goto("/order");
  await expect(title(page)).toHaveText("What would you like?");
  await tapThen("Ertib, 50 Birr", "button[aria-label='Back']");
  await page.waitForTimeout(500); // A wrong step back comes a moment later.
  await expect(title(page)).toHaveText("What would you like?");

  await pickErtib(page);
  await button(page, "Next · 50 Birr").click();
  await expect(title(page)).toHaveText("Which block?");
  await tapThen("Block 14", "input", "0911234567");
  await page.waitForTimeout(500);
  await expect(title(page)).toHaveText("Check your order");
  // Back still goes one page at a time, and not out of the order.
  for (const before of ["Phone number", "Which block?", "Your food", "Your Ertib", "Add more food"]) {
    await page.goBack();
    await expect(title(page)).toHaveText(before);
  }
});

test("both ways to pay are in view, and one tap changes it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await setup(page, { basket: [ertib] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await expect(button(page, "Cash")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => isInTheOpen(button(page, "Cash"))).toBe(true);
  await expect.poll(() => isInTheOpen(button(page, "Transfer"))).toBe(true);
  const payload = await order(page, ["Transfer", "Order · 50 Birr"]);
  expect(payload.paymentMethod).toBe("online");
  await expect(page).toHaveURL(/#payment-card$/);
});

test("a double tap never picks a food or sends the order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await setup(page, { basket: [ertib] });
  let sent = 0;
  await page.route("**/api/orders", (route) => { sent++; return route.fulfill({ json: {} }); });
  const doubleTap = async (name) => {
    const box = await button(page, name).boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(x, y);
    await page.waitForTimeout(120);
    await page.mouse.click(x, y);
    await page.waitForTimeout(500);
  };
  await page.goto("/order");
  await expect(button(page, "Ertib, 50 Birr, 1 in your order")).toBeVisible();
  await page.waitForTimeout(500);
  await doubleTap("Ertib, 50 Birr, 1 in your order");
  await expect(title(page)).toHaveText("Your Ertib");
  await button(page, "Back").click();
  await page.waitForTimeout(500);
  await doubleTap(/^Back to your order/);
  await expect(title(page)).toHaveText("Check your order");
  expect(sent).toBe(0);
  // On a first order, tapping Add twice does not jump over the food.
  await page.evaluate(() => localStorage.removeItem("ertib_guest_delivery"));
  await page.goto("/order?food=ertib");
  await expect(button(page, "Add · 50 Birr")).toBeVisible();
  await page.waitForTimeout(500);
  await doubleTap("Add · 50 Birr");
  await expect(title(page)).toHaveText("Your food");
});

test("the phone screen explains a wrong start and takes a typed number", async ({ page }) => {
  await setup(page, { saved: { ...customer, phone: "" } });
  await page.goto("/order");
  await pickErtib(page);
  await button(page, "Next · 50 Birr").click();
  await expect(page.getByText("Start with 09 or 07")).toBeVisible();
  await page.keyboard.type("05");
  await expect(page.getByRole("alert")).toHaveText("Start with 09 or 07");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("9");
  await expect(page.getByText("8 more numbers")).toBeVisible();
  await expect(button(page, "Next")).toBeDisabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByLabel("Phone number").fill("+251 711 234 567");
  await expect(title(page)).toHaveText("Check your order");
  await expect(button(page, /0711 234 567/)).toBeVisible();
});

test("the phone's own keyboard opens, and its suggestion fills in the number", async ({ page }) => {
  await setup(page, { saved: { ...customer, phone: "" } });
  await page.goto("/order");
  // An iPhone opens the keyboard only if the box is chosen during the tap itself.
  await page.evaluate(() => {
    let isTap = false;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { isTap = false; };
    addEventListener("click", () => { isTap = true; port2.postMessage(""); }, true);
    addEventListener("focusin", ({ target }) => {
      if (target.matches("input")) window.chosenDuringTap = isTap;
    });
  });
  await pickErtib(page);
  await button(page, "Next · 50 Birr").click();
  const phone = page.getByLabel("Phone number");
  await expect(phone).toBeFocused();
  expect(await page.evaluate(() => window.chosenDuringTap)).toBe(true);
  await expect(phone).toHaveAttribute("type", "tel");
  await expect(phone).toHaveAttribute("autocomplete", "tel");
  await expect(phone).not.toHaveAttribute("inputmode"); // "none" keeps the keyboard closed.
  await page.keyboard.type("09");
  await phone.fill("+251911234567"); // One tap on a suggestion.
  await expect(title(page)).toHaveText("Check your order");
  await expect(button(page, /0911 234 567/)).toBeVisible();
});

test("one wrong digit in the middle of the number can be corrected", async ({ page }) => {
  await setup(page, { saved: { ...customer, phone: "" } });
  await page.goto("/order");
  await pickErtib(page);
  await button(page, "Next · 50 Birr").click();
  const phone = page.getByLabel("Phone number");
  await page.keyboard.type("091923456");
  await expect(phone).toHaveValue("0919 234 56");
  for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  await expect(phone).toHaveValue("0912 345 6");
  await page.keyboard.type("12");
  await expect(title(page)).toHaveText("Check your order");
  await expect(button(page, /0911 223 456/)).toBeVisible();
});

test("an open keyboard covers nothing on the phone screen", async ({ page }) => {
  // A cheap phone: 560 px high, and its keyboard takes about 260 of them.
  await page.setViewportSize({ width: 360, height: 560 });
  await setup(page);
  await page.goto("/order");
  await pickErtib(page);
  await button(page, /0911 234 567/).click();
  await expect(title(page)).toHaveText("Phone number");
  const box = await button(page, "Keep this number").boundingBox();
  expect(box.y + box.height).toBeLessThan(300);
});

test("only the block is asked, and a room saved earlier is left out", async ({ page }) => {
  const old = { ...customer, location: "Block 14, Room 204" };
  await setup(page, { saved: old, lastOrder: { ...old, items: [ertib] } });
  await page.route("**/api/orders/track/*/edit", (route) =>
    route.fulfill({ json: { ...old, items: [ertib], paymentMethod: "cod" } }));
  const block = button(page, /^Block 14 Arrives/);
  await page.goto("/order?edit=FD-123456");
  await expect(block).toBeVisible();
  await page.goto("/order");
  await button(page, /^Your usual/).click();
  await expect(block).toBeVisible();
  await block.click();
  await expect(title(page)).toHaveText("Which block?");
  await expect(button(page, "Block 14")).toHaveAttribute("aria-current", "true");
  await expect(page.locator("main")).not.toContainText(/room/i);
  await button(page, "Block 14").click();
  const payload = await order(page, ["Order · 50 Birr cash"]);
  expect(payload.location).toBe("Block 14");
});

test("changing an item back to a matching one joins the two rows", async ({ page }) => {
  await setup(page, { basket: [{ ...ertib, quantity: 2 }, { ...ertib, spices: false }] });
  await page.goto("/order");
  await button(page, "Back to your order · 150 Birr").click();
  await button(page, "Change Ertib: Normal, no spice").click();
  await expect(button(page, "Spice")).toHaveAttribute("aria-checked", "false");
  await button(page, "Spice").click();
  await button(page, "Save · 50 Birr").click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  const payload = await order(page, ["Order · 150 Birr cash"]);
  expect(payload.items).toEqual([expect.objectContaining({ spices: true, quantity: 3 })]);
});

test("turning toppings on and off changes the price and keeps ketchup choices consistent", async ({ page }) => {
  await setup(page);
  await page.goto("/order");
  for (const name of ["Ertib, 50 Birr", /^Special/, "Extra ketchup", "Double felafil"])
    await button(page, name).click();
  await expect(button(page, "Add · 85 Birr")).toBeVisible();
  await button(page, "Ketchup").click();
  await expect(button(page, "Extra ketchup")).toHaveAttribute("aria-checked", "false");
  await button(page, "Spice").click();
  await button(page, "Add · 80 Birr").click();
  await expect(page.getByRole("listitem").getByText("Special Ertib")).toBeVisible();
  await expect(page.getByText(/1 egg/)).toHaveCount(0);
  const payload = await order(page, ["Order · 80 Birr cash"]);
  expect(payload.items).toEqual([{ ...ertib, ertibType: "special", ketchup: false, spices: false,
    doubleFelafil: true, unitPrice: 80, lineTotal: 80 }]);
});

test("an Ertib without felafil is ordered as such, and never with double felafil", async ({ page }) => {
  await setup(page);
  await page.goto("/order?food=ertib");
  await button(page, "Double felafil").click();
  await button(page, "Felafil").click();
  await expect(button(page, "Double felafil")).toHaveAttribute("aria-checked", "false");
  await button(page, "Double felafil").click();
  await expect(button(page, "Felafil")).toHaveAttribute("aria-checked", "true");
  await button(page, "Felafil").click();
  await button(page, "Add · 50 Birr").click();
  await expect(page.getByRole("listitem").getByText("No felafil", { exact: true })).toBeVisible();
  const payload = await order(page, ["Order · 50 Birr cash"]);
  expect(payload.items).toEqual([{ ...ertib, Felafil: false, unitPrice: 50, lineTotal: 50 }]);
});

test("Back closes one screen at a time and the basket is kept", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await button(page, "Ertib, 50 Birr").click();
  await expect(title(page)).toHaveText("Your Ertib");
  await expect(page).toHaveURL(/\/order$/);
  // Toppings are not screens: Back leaves them in one go.
  await button(page, "Spice").click();
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
  await pickErtib(page);
  await expect(title(page)).toHaveText("Check your order");
  await page.goBack();
  await expect(title(page)).toHaveText("Your Ertib");
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);

  // Food from the menu joins the food already chosen, and a refresh adds nothing.
  await button(page, "Donut, 20 Birr").click();
  await button(page, "Add · 20 Birr").click();
  await expect(title(page)).toHaveText("Check your order");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await expect(title(page)).toHaveText("Check your order");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Your Donut");
});

test("the arrow opens the page before, all the way to where the person came from", async ({ page }) => {
  await setup(page, { saved: null });
  await page.goto("/");
  await page.getByRole("button", { name: /^Ertib/ }).first().click();
  await expect(title(page)).toHaveText("Your Ertib");
  await button(page, "Spice").click();
  await button(page, "Add · 50 Birr").click();
  await button(page, "Next · 50 Birr").click();
  await button(page, "Block 14").click();
  await page.getByLabel("Phone number").fill("0911234567");
  await expect(title(page)).toHaveText("Check your order");

  for (const before of ["Phone number", "Which block?", "Your food", "Your Ertib"]) {
    await button(page, "Back").click();
    await expect(title(page)).toHaveText(before);
  }
  // The food is already in the order, so this changes it and adds no second one.
  await expect(button(page, "Spice")).toHaveAttribute("aria-checked", "false");
  await button(page, "Ketchup").click();
  await button(page, "Save · 50 Birr").click();
  await expect(page.getByRole("listitem")).toHaveText([/No spice.*No ketchup1$/]);
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Your Ertib");
  await button(page, "Back").click();
  await expect(page).toHaveURL(/\/$/);
});

test("with more food, Back opens the last one, as it is in the order now", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await pickErtib(page);
  await button(page, "Add Wrap").click();
  await button(page, "Add · 80 Birr").click();
  await page.getByRole("listitem").nth(1).getByRole("button", { name: "One more Wrap" }).click();
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Your Wrap");
  await expect(button(page, "Save · 160 Birr")).toBeVisible();
  await button(page, "Save · 160 Birr").click();

  // Taken out of the order, it is not a page to go back to any more.
  const wrap = page.getByRole("listitem").nth(1);
  await wrap.getByRole("button", { name: "One less Wrap" }).click();
  await page.waitForTimeout(800); // The bin waits a moment.
  await wrap.getByRole("button", { name: "Remove Wrap" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.waitForTimeout(500);
  await button(page, "Back").click();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("Back from another page returns to the same place in the order", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await pickErtib(page);
  await expect(title(page)).toHaveText("Check your order");
  await page.getByRole("banner").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(title(page)).toHaveText("Check your order");
  await expect(page.getByRole("listitem")).toHaveCount(1);

  // The Order tab opens the food list. From there, Back leaves at once.
  await page.getByRole("banner").getByRole("link", { name: /^Order/ }).click();
  await expect(title(page)).toHaveText("Add more food");
  await page.waitForTimeout(300);
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("after the order is sent, Back does not go through its finished pages", async ({ page }) => {
  await setup(page, { saved: null });
  await page.goto("/");
  await button(page, "Ertib, 50 Birr").click();
  await button(page, "Add · 50 Birr").click();
  await button(page, "Next · 50 Birr").click();
  await button(page, "Block 14").click();
  await page.getByLabel("Phone number").fill("0911234567");
  await order(page, ["Order · 50 Birr cash"]);
  await expect(page).toHaveURL(/\/track\//);
  await page.goBack();
  await expect(title(page)).toHaveText("What would you like?");
  await page.waitForTimeout(300);
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("Back at the very moment the order is sent does not open it again", async ({ page }) => {
  await setup(page, { saved: null });
  await page.goto("/");
  await pickErtib(page);
  await button(page, "Next · 50 Birr").click();
  await button(page, "Block 14").click();
  await page.getByLabel("Phone number").fill("0911234567");
  await page.route("**/api/orders", (route) => route.fulfill({ json: { trackingCode: "FD-123456" } }));
  // Faster than a person: before the tracking page is drawn.
  await page.evaluate(() => {
    const replace = history.replaceState;
    history.replaceState = function (...entry) {
      replace.apply(this, entry);
      if (!location.pathname.startsWith("/track")) return;
      history.replaceState = replace;
      history.back();
    };
  });
  await button(page, "Order · 50 Birr cash").click();
  await expect(title(page)).toHaveText("What would you like?");
  await page.waitForTimeout(500);
  await expect(title(page)).toHaveText("What would you like?");
  await expect(button(page, /^Back to your order/)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("Back on a page opened from a link goes to the food list", async ({ page }) => {
  await setup(page);
  await page.goto("/order?food=wrap");
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("What would you like?");
});

test("Back pressed right after opening a screen still closes it", async ({ page }) => {
  await setup(page, { basket: [ertib] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await button(page, /0911 234 567/).evaluate((phone) => {
    phone.click();
    window.history.back();
  });
  await expect(title(page)).toHaveText("Check your order");
  await page.goBack();
  await expect(title(page)).toHaveText("Add more food");
});

test("the arrow at the top works like the phone's Back button", async ({ page }) => {
  await setup(page, { basket: [ertib] });
  await page.goto("/order");
  await button(page, "Back to your order · 50 Birr").click();
  await button(page, /^Change Ertib/).click();
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Check your order");
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Add more food");
});

test("sold-out food cannot be picked and is taken out of a kept basket", async ({ page }) => {
  await setup(page, { soldOut: ["wrap"], basket: [ertib, { ...ertib, foodType: "wrap" }] });
  await page.goto("/");
  await expect(button(page, "Wrap, sold out")).toBeDisabled();
  await page.goto("/order?food=wrap");
  await expect(page.getByRole("alert")).toContainText("sold out");
  await expect(button(page, /^Wrap, sold out/)).toBeDisabled();
  await button(page, /^Back to your order/).click();
  await expect(page.getByText("Sold out", { exact: true })).toBeVisible();
  await expect(button(page, /^Order ·/)).toHaveCount(0);
  const payload = await order(page, ["Remove sold-out food", "Order · 50 Birr cash"]);
  expect(payload.items).toHaveLength(1);
});

test("removing the last food goes back to the photos", async ({ page }) => {
  await setup(page);
  await page.goto("/order");
  await pickErtib(page);
  await button(page, "Remove Ertib").click();
  await expect(title(page)).toHaveText("What would you like?");
  await expect(button(page, /^Back to your order/)).toHaveCount(0);
});

test("block, another place and phone can each be changed", async ({ page }) => {
  await setup(page, { basket: [ertib] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await button(page, /^Block 14 /).click();
  await button(page, "Block 7").click();
  await expect(button(page, /^Block 7 Arrives .* [AP]M *Change$/)).toBeVisible();
  await button(page, /0911 234 567/).click();
  await button(page, "Keep this number").click();
  // Typing starts a new number, with nothing to delete first.
  await button(page, /0911 234 567/).click();
  await expect(page.getByLabel("Phone number")).toBeFocused();
  await page.keyboard.type("0911234568");
  await expect(button(page, /0911 234 568/)).toBeVisible();
  await button(page, /^Block 7 /).click();
  await button(page, "Another place").click();
  await page.getByLabel("Your place on campus").fill("Main library");
  await page.keyboard.press("Enter");
  const payload = await order(page, ["Order · 50 Birr cash"]);
  expect(payload).toMatchObject({ location: "Main library", phone: "0911234568" });
});

test("changing a sent order keeps its payment and saves with PUT", async ({ page }) => {
  await setup(page, { basket: [{ foodType: "donut", quantity: 1, donutPairsPerPackage: 1 }] });
  await page.goto("/order?edit=FD-123456");
  await expect(title(page)).toHaveText("Change your order");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(button(page, "Transfer")).toHaveAttribute("aria-pressed", "true");
  await button(page, /^Block 14 /).click();
  await button(page, "Block 2").click();
  let request;
  await page.route("**/api/orders/track/FD-123456", async (route) => {
    if (route.request().method() === "PUT") request = route.request();
    await route.fulfill({ json: { trackingCode: "FD-123456", paymentStatus: "partially_paid" } });
  });
  await button(page, "Save changes · 50 Birr").click();
  await expect(page).toHaveURL(/track\/FD-123456#payment-card$/);
  // The server saves the phone of a changed order exactly as it is sent.
  expect(request.postDataJSON()).toMatchObject({
    customerName: customer.customerName, phone: "+251911234567", location: "Block 2", paymentMethod: "online",
  });
});

test("leaving a change for a new order starts a new order", async ({ page }) => {
  await setup(page);
  await page.goto("/order?edit=FD-123456");
  await expect(title(page)).toHaveText("Change your order");
  await page.getByRole("banner").getByRole("link", { name: /^Order/ }).click();
  await expect(title(page)).toHaveText("What would you like?");
  const payload = await order(page, [...STANDARD_ERTIB, "Order · 50 Birr cash"]);
  expect(payload.items).toHaveLength(1);
});

test("an order that can no longer be changed says so and leads to a new one", async ({ page }) => {
  await setup(page);
  await page.route("**/api/orders/track/*/edit", (route) =>
    route.fulfill({ status: 404, json: { message: "This order can't be changed any more." } }));
  await page.goto("/order?edit=FD-123456");
  await expect(page.getByRole("alert")).toContainText("This order can't be changed any more.");
  await page.getByRole("link", { name: "Start a new order" }).click();
  const payload = await order(page, [...STANDARD_ERTIB, "Order · 50 Birr cash"]);
  expect(payload.items).toHaveLength(1);
});

test("new food can be added to an order that is already open", async ({ page }) => {
  await setup(page, { basket: [{ foodType: "donut", quantity: 1, donutPairsPerPackage: 1 }] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await page.route("**/api/orders", (route) => route.fulfill({
    status: 409,
    json: { code: "EXISTING_PHONE_ORDER", existingOrder: { trackingCode: "FD-654321" } },
  }));
  await button(page, "Order · 20 Birr cash").click();
  const dialog = page.getByRole("dialog", { name: "You already have an order" });
  await expect(dialog.getByRole("button", { name: "See that order" })).toBeVisible();
  // Closing it keeps the food.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await button(page, "Order · 20 Birr cash").click();
  await button(page, "Add this food to it").click();

  await expect(page.getByText("Food added. Save to finish.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  let sent;
  await page.route("**/api/orders/track/FD-654321", async (route) => {
    if (route.request().method() === "PUT") sent = route.request().postDataJSON();
    await route.fulfill({ json: { trackingCode: "FD-654321", paymentStatus: "pending_cash" } });
  });
  await button(page, "Save changes · 70 Birr").click();
  await expect(page).toHaveURL(/track\/FD-654321$/);
  expect(sent.items.map((item) => item.foodType)).toEqual(["ertib", "donut"]);
  expect(await page.evaluate(() => sessionStorage.getItem("ertib_basket"))).toBeNull();
});

test("a number that already has an order leads to another number, without showing that order", async ({ page }) => {
  await setup(page, { basket: [{ foodType: "donut", quantity: 1, donutPairsPerPackage: 1 }] });
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await page.route("**/api/orders", (route) =>
    route.fulfill({ status: 409, json: { code: "PHONE_HAS_ORDER", message: "Taken." } }));
  await button(page, "Order · 20 Birr cash").click();
  const dialog = page.getByRole("dialog", { name: "This number already has an order" });
  await expect(dialog).toContainText("Is 0911 234 567 right?");
  await expect(dialog.getByRole("link", { name: "Call us" })).toHaveAttribute("href", /^tel:\+251/);
  // Closing it keeps the food.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await button(page, "Order · 20 Birr cash").click();
  await button(page, "Change phone number").click();
  await expect(title(page)).toHaveText("Phone number");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Phone number")).toBeFocused();
  await page.keyboard.type("0911234568");
  await expect(title(page)).toHaveText("Check your order");
  const payload = await order(page, ["Order · 20 Birr cash"]);
  expect(payload.phone).toBe("0911234568");
});

test("an order names the orders this phone knows, newest first", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem("last_order_tracking")) localStorage.setItem("last_order_tracking", "FD-111111");
  });
  await page.route("**/api/orders/track/*", (route) =>
    route.fulfill({ json: { ...customer, trackingCode: route.request().url().split("/").at(-1), status: "pending",
      paymentMethod: "cod", paymentStatus: "pending_cash", total: 50, items: [ertib], statusHistory: [] } }));
  await page.goto("/track/FD-222222"); // Such as a friend's link.
  await expect.poll(() => page.evaluate(() => localStorage.getItem("last_order_tracking"))).toBe("FD-222222");
  await page.goto("/order");
  const payload = await order(page, [...STANDARD_ERTIB, "Order · 50 Birr cash"]);
  expect(payload.knownTrackingCodes).toEqual(["FD-222222", "FD-111111"]);
  await page.goto("/order");
  const next = await order(page, [...STANDARD_ERTIB, "Order · 50 Birr cash"]);
  expect(next.knownTrackingCodes).toEqual(["FD-123456", "FD-222222", "FD-111111"]);
});

test("the time the food arrives is shown before ordering", async ({ page }) => {
  await setup(page, { basket: [ertib], cutoffTime: "18:00" });
  await page.clock.setFixedTime(new Date("2026-11-02T12:00:00Z"));
  await page.goto("/order");
  await button(page, /^Back to your order/).click();
  await expect(button(page, /^Block 14 Arrives 7:00 – 8:00 PM/)).toBeVisible();
});

test("a failed order shows why and can be sent again", async ({ page }) => {
  await setup(page);
  await page.goto("/order");
  await pickErtib(page);
  await page.route("**/api/orders", (route) =>
    route.fulfill({ status: 400, json: { message: "Kitchen is full." } }));
  await button(page, "Order · 50 Birr cash").click();
  await expect(page.getByRole("alert")).toContainText("Kitchen is full.");
  // Beside the button, so it is seen wherever the page is scrolled to.
  await expect(page.getByRole("alert")).toBeInViewport();
  await order(page, ["Order · 50 Birr cash"]);
});

for (const [problem, answer, text] of [
  ["the internet is gone", (route) => route.abort(), "No connection. Check your internet and try again."],
  ["the server fails", (route) => route.fulfill({ status: 500, json: { message: "Server error" } }),
    "Something went wrong on our side. Please try again."],
]) {
  test(`when ${problem}, the message says what to do`, async ({ page }) => {
    await setup(page, { basket: [ertib] });
    await page.goto("/order");
    await button(page, /^Back to your order/).click();
    await page.route("**/api/orders", answer);
    await button(page, "Order · 50 Birr cash").click();
    await expect(page.getByRole("alert")).toHaveText(text);
    await expect(button(page, "Order · 50 Birr cash")).toBeEnabled();
  });
}

test("prices that do not load can be tried again", async ({ page }) => {
  await setup(page);
  let fail = true;
  await page.route("**/api/orders/pricing", (route) =>
    fail ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: pricing }));
  await page.goto("/order");
  await expect(title(page)).toHaveText("Could not load the menu");
  fail = false;
  await button(page, "Try again").click();
  await expect(button(page, "Ertib, 50 Birr")).toBeVisible();
});

test("a signed-in customer is not asked for details the account has", async ({ page }) => {
  await setup(page, { saved: null });
  await page.addInitScript(() => {
    localStorage.setItem("token", "customer-token");
    localStorage.setItem("role", "user");
  });
  await page.route("**/api/auth/me", async (route) => {
    await new Promise((done) => setTimeout(done, 600));
    await route.fulfill({ json: { id: 5, role: "user", name: "Account Name", phone: "+251911234567", block: "Block 9" } });
  });
  await page.goto("/order?food=ertib");
  for (const name of STANDARD_ERTIB.slice(1)) await button(page, name).click();
  await expect(title(page)).toHaveText("Check your order");
  const payload = await order(page, ["Order · 50 Birr cash"]);
  expect(payload).toMatchObject({ customerName: "Account Name", phone: "+251911234567", location: "Block 9" });
});

for (const width of [320, 375, 430, 768, 1280]) {
  test(`every order screen fits at ${width}px`, async ({ page }) => {
    test.slow(); // It opens every order screen, one after another.
    await page.setViewportSize({ width, height: 740 });
    await setup(page, {
      saved: null,
      lastOrder: { items: [{ ...ertib, extraKetchup: true, doubleFelafil: true }] },
    });
    const check = async (name) => {
      await expect(title(page)).toBeVisible();
      const problems = await page.evaluate(() => {
        const wide = [...document.querySelectorAll("main *")]
          .filter((el) => el.getBoundingClientRect().right > innerWidth + 1);
        const small = [...document.querySelectorAll(".order-wizard button")]
          .filter((el) => Math.min(el.offsetWidth, el.offsetHeight) < 43.5 ||
            (el.matches(".ow-row-item") && el.offsetWidth < 140));
        const nav = [...document.querySelectorAll("nav")].at(-1).getBoundingClientRect();
        const main = document.querySelector(".ow-bar .ui-main-button")?.getBoundingClientRect();
        const covered = main && nav.top > innerHeight / 2 && main.bottom > nav.top;
        return [
          ...wide.map((el) => `too wide: ${el.tagName}.${el.className}`),
          ...small.map((el) => `too small: ${el.ariaLabel || el.textContent}`),
          ...(covered ? ["main button is covered"] : []),
        ];
      });
      expect(problems, name).toEqual([]);
      await page.screenshot({ path: `test-results/wizard-${width}-${name}.png` });
    };
    await page.goto("/order");
    await expect(button(page, /^Your usual/)).toBeVisible();
    await check("food");
    await button(page, "Ertib, 50 Birr").click();
    await check("options");
    await button(page, /^Add ·/).click();
    await check("chosen");
    await button(page, /^Next ·/).click();
    await check("block");
    // The browser must not scroll to where the last screen was.
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await button(page, "Block 14").click();
    await check("phone");
    await page.getByLabel("Phone number").fill("0911234567");
    await button(page, "One more Ertib").click();
    await check("order");
    await button(page, "Add Wrap").click();
    await button(page, "One more Wrap").click();
    await check("several");
    await button(page, "Make one different").click();
    await check("different");
    await page.goto("/order?food=sambusa");
    await expect(button(page, "One more Sambusa")).toBeVisible();
    await check("counter");
    await page.goto("/");
    await expect(button(page, "Ertib, 50 Birr")).toBeVisible();
    await check("home");
  });
}
