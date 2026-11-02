import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

for (const scriptPath of ["/sw.js", "/firebase-messaging-sw.js"]) {
  test(`development recovers from a stale ${scriptPath}`, async ({ page }) => {
    let seedWorker = true;
    // Seed a real controlling worker. Browser request mocks cannot reliably
    // simulate service-worker script updates, so proxy the test Vite server.
    const server = createServer(async (request, response) => {
      if (request.url === "/seed") {
        response.setHeader("Content-Type", "text/html");
        response.end("<!doctype html><title>Worker setup</title>");
        return;
      }
      if (request.url === scriptPath && seedWorker) {
        response.setHeader("Content-Type", "application/javascript");
        response.setHeader("Cache-Control", "no-store");
        response.end(`
          self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
          self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
          self.addEventListener('fetch', event => {
            if (/\\/@vite\\/|\\/@react-refresh|\\/src\\//.test(new URL(event.request.url).pathname)) {
              event.respondWith(Promise.reject(new Error('Stale worker blocks Vite')));
            }
          });
        `);
        return;
      }
      try {
        const upstream = await fetch(`http://127.0.0.1:5178${request.url}`);
        response.statusCode = upstream.status;
        response.setHeader("Content-Type", upstream.headers.get("content-type") || "text/plain");
        response.setHeader("Cache-Control", "no-store");
        response.end(new Uint8Array(await upstream.arrayBuffer()));
      } catch {
        response.statusCode = 502;
        response.end("Test proxy upstream unavailable");
      }
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
      await page.route("**/api/**", route => route.fulfill({ json: {} }));
      await page.route("**/socket.io/**", route => route.abort());
      await page.goto(`${origin}/seed`);
      await page.evaluate(async path => {
        await navigator.serviceWorker.register(path);
        await navigator.serviceWorker.ready;
      }, scriptPath);
      await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      // Demonstrate the failing development request before testing recovery.
      expect(await page.evaluate(() => fetch("/@vite/client").then(() => false, () => true))).toBe(true);

      seedWorker = false;
      await page.goto(origin);
      await expect.poll(async () => {
        try {
          return await page.evaluate(async () =>
            document.querySelector("#root")?.childElementCount > 0 &&
            !navigator.serviceWorker.controller &&
            (await navigator.serviceWorker.getRegistrations()).length === 0);
        } catch { return false; } // Recovery intentionally navigates the tab.
      }, { timeout: 20000 }).toBe(true);
      expect(await page.evaluate(() => fetch("/@vite/client").then(result => result.ok))).toBe(true);
      const tokenResult = await page.evaluate(async () => {
        const { requestFirebaseToken } = await import("/src/firebase.js");
        return requestFirebaseToken();
      });
      expect(tokenResult).toMatchObject({ token: null, error: "Push notifications are disabled in development." });
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
}
