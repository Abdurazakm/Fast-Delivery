import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const user = { id: 3, name: "Abebe", phone: "+251911234567", role: "user", block: "Block 1" };

async function mockApi(page, overrides = {}) {
  await page.route("**/socket.io/**", route => route.abort());
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let body = {};
    if (path.endsWith("/availability")) body = {
      weeklyDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      cutoffTime: "23:59", itemAvailability: {}, ...overrides,
    };
    if (path.endsWith("/server-time")) body = { serverTime: "2026-11-02T06:00:00Z" };
    if (path.endsWith("/auth/login")) body = { token: "local-mocked-auth", user };
    if (path.endsWith("/auth/me")) body = user;
    if (path.endsWith("/my-history")) body = [];
    await route.fulfill({ json: body });
  });
}

test("sign-up shows its success message and opens the profile", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await mockApi(page);
  await page.goto("/register");
  for (const [name, value] of Object.entries({
    name: "Abebe", phone: "0911234567", block: "Block 1", password: "local1", confirmPassword: "local1",
  })) await page.locator(`[name=${name}]`).fill(value);
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText(/Account created successfully/)).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText("Abebe").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a rendering error shows a way out instead of a blank screen", async ({ page }) => {
  await mockApi(page);
  await page.route("**/src/pages/Orders.jsx*", route => route.fulfill({
    contentType: "application/javascript", body: "export default function Orders() { throw new Error('broken page'); }",
  }));
  await page.goto("/order");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Home page" })).toHaveAttribute("href", "/");
});

for (const blocked of ["throws", "is null"]) {
  test(`the app works when site storage ${blocked}`, async ({ page }) => {
    await page.addInitScript(blocked => {
      for (const name of ["localStorage", "sessionStorage"]) {
        Object.defineProperty(window, name, {
          configurable: true,
          get() {
            if (blocked === "throws") throw new DOMException("Access is denied", "SecurityError");
            return null;
          },
        });
      }
    }, blocked);
    await mockApi(page);
    await page.goto("/");
    await expect(page.locator("#fetan-preloader")).toHaveCount(0);
    await expect(page.getByText(/Delivered To Your Dorm/i).first()).toBeVisible();
  });
}

test("a failed code download is retried automatically", async ({ page }) => {
  await mockApi(page);
  let failures = 1;
  await page.route("**/src/main.jsx*", route => failures-- > 0 ? route.abort() : route.continue());
  await page.goto("/");
  await expect(page.getByText(/Delivered To Your Dorm/i).first()).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => sessionStorage.getItem("fetan_boot_retry"))).toBeNull();
});

test("a download that keeps failing retries once, then explains", async ({ page }) => {
  await mockApi(page);
  let attempts = 0;
  await page.route("**/src/main.jsx*", route => { attempts++; return route.abort(); });
  await page.goto("/");
  await expect(page.getByText("Could not load the app")).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(2500); // Longer than the retry delay: no reload loop.
  expect(attempts).toBe(2);
  await page.unroute("**/src/main.jsx*");
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByText(/Delivered To Your Dorm/i).first()).toBeVisible({ timeout: 15000 });
});

test("a browser that cannot parse the app is told to update", async ({ page }) => {
  await mockApi(page);
  await page.route("**/src/main.jsx*", route => route.fulfill({
    contentType: "application/javascript", body: "const = unsupported syntax;",
  }));
  await page.goto("/");
  await expect(page.getByText("Please update your browser")).toBeVisible();
});

test("opening the installed app offline shows a page that recovers by itself", async ({ page, context }) => {
  // The real production worker; only its Firebase imports are replaced.
  const worker = readFileSync(new URL("../public/firebase-messaging-sw.js", import.meta.url), "utf8")
    .replace(/^importScripts\(.*$/gm, "") +
    "\n";
  const stub = "self.firebase={initializeApp(){},messaging:()=>({onBackgroundMessage(){}})};\n";
  let down = false;
  const server = createServer((request, response) => {
    if (down) return request.socket.destroy();
    if (request.url === "/firebase-messaging-sw.js") {
      response.setHeader("Content-Type", "application/javascript");
      return response.end(stub + worker);
    }
    response.setHeader("Content-Type", "text/html");
    response.end("<!doctype html><title>App</title><h1>App is open</h1>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await page.goto(origin);
    await page.evaluate(() => navigator.serviceWorker.register("/firebase-messaging-sw.js"));
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    down = true;
    server.closeAllConnections();
    await context.setOffline(true);
    await page.goto(`${origin}/track/FD-123456`);
    await expect(page.getByRole("heading", { name: "No internet connection" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    // Failed scripts must fail for real, so the app's own recovery can run.
    expect(await page.evaluate(() => fetch("/assets/app.js").then(() => "answered", () => "failed"))).toBe("failed");

    down = false;
    await context.setOffline(false);
    await expect(page.getByRole("heading", { name: "App is open" })).toBeVisible();
    await expect(page).toHaveURL(/\/track\/FD-123456$/);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
