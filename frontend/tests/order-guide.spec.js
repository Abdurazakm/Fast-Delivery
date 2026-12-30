import { test, expect } from "@playwright/test";

// The arrow guide explained the old one-page form. Customers now order in photo
// steps that need no guide, so nothing opens it any more.
test.skip(true, "The order guide is switched off since the photo steps.");

test.beforeEach(async ({ page }) => {
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body = {};
    if (path.endsWith("/availability")) body = {
      weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], cutoffTime: "23:59", itemAvailability: {},
    };
    if (path.endsWith("/server-time")) body = { serverTime: "2026-11-02T12:00:00Z" };
    if (path.endsWith("/orders/pricing")) body = { ertibNormalPrice: 50, ertibSpecialPrice: 70 };
    if (path.endsWith("/edit")) body = { items: [{ foodType: "ertib", ertibType: "normal", quantity: 1 }], customerName: "Test", phone: "0911234567", location: "Block 1" };
    await route.fulfill({ json: body });
  });
  await page.addInitScript(() => localStorage.setItem("pwa_install_dismissed_until", "9999999999999"));
});

for (const width of [320, 375, 1280]) {
  test(`first-time arrow walkthrough fits at ${width}px without changing the order`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const mutations = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/api\/orders$/.test(request.url())) mutations.push(request.url());
    });
    await page.goto("/order");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const titles = ["Choose how many", "Add more food", "Make it your way", "Tell us where to deliver", "Review, then place your order"];
    const targets = ["quantity", "add", "customize", "delivery", "review"];
    for (let step = 0; step < titles.length; step++) {
      await expect(dialog.getByRole("heading")).toHaveText(titles[step]);
      await expect(dialog.getByRole("heading")).toBeFocused();
      await expect(dialog.locator(".order-guide-arrow line")).toHaveCount(1);
      await expect.poll(async () => {
        const card = await dialog.locator(".order-guide-card").boundingBox();
        const target = await page.locator(`[data-order-guide="${targets[step]}"]`).boundingBox();
        const inside = card.x >= 0 && card.y >= 0 && card.x + card.width <= width + 1 && card.y + card.height <= 801;
        const separate = card.y >= target.y + target.height || card.y + card.height <= target.y || card.x >= target.x + target.width || card.x + card.width <= target.x;
        return inside && separate;
      }).toBe(true);
      if (width === 375) await page.screenshot({ path: `test-results/order-guide-step-${step + 1}.png` });
      await dialog.getByRole("button", { name: step === 4 ? "Start ordering" : "Next", exact: true }).click();
    }
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show ordering guide" })).toBeFocused();
    await expect(page.getByRole("button", { name: /^Review order/ })).toContainText("50 Birr");
    await expect(page.locator(".order-item")).toHaveCount(1);
    await expect(page.getByLabel("Your Name", { exact: true })).toHaveValue("");
    expect(mutations).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("ertib_order_guide_v1"))).toBe("seen");
    await page.reload();
    await expect(page.getByRole("button", { name: "Show ordering guide" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("guide supports Back, Skip, manual replay and Escape with focus restoration", async ({ page }) => {
  await page.goto("/order");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog.getByRole("heading")).toHaveText("Choose how many");
  await dialog.getByRole("button", { name: "Skip guide" }).click();
  const trigger = page.getByRole("button", { name: "Show ordering guide" });
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.reload();
  await expect(trigger).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("returning customers can replay the guide without losing custom options", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ertib_guest_delivery", JSON.stringify({ customerName: "Test", phone: "0911234567", location: "Block 1" })));
  await page.goto("/order");
  await expect(page.getByRole("button", { name: "Show ordering guide" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Customize Ertib configuration 1" }).click();
  await page.getByRole("button", { name: "No Spice Mild" }).click();
  await page.getByRole("button", { name: "Show ordering guide" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Review order/ }).click();
  await expect(page.getByText(/Normal Ertib.*No spices/)).toBeVisible();
});

test("guide is absent when editing an existing order", async ({ page }) => {
  await page.goto("/order?edit=FD-123456");
  await expect(page.getByRole("button", { name: /^Review order/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show ordering guide" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
