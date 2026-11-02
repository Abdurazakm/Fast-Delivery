// Vite development only: an older worker may block the app before main.jsx runs.
// Serve a replacement at the existing worker URLs so browser updates can recover.
const workerPaths = new Set(["/sw.js", "/firebase-messaging-sw.js"]);

export const recoveryWorker = `
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    await self.registration.unregister();
    const windows = await self.clients.matchAll({ type: "window" });
    await Promise.all(windows.map(client => client.navigate(client.url)));
  })());
});
`;

export default function devServiceWorker() {
  return {
    name: "development-service-worker-recovery",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url, "http://localhost").pathname;
        if (!workerPaths.has(path)) return next();
        response.setHeader("Content-Type", "application/javascript");
        response.setHeader("Cache-Control", "no-store");
        response.end(recoveryWorker);
      });
    },
    transformIndexHtml: {
      order: "pre",
      handler() {
        return [{
          tag: "script",
          injectTo: "head-prepend",
          children: `
            if ("serviceWorker" in navigator) {
              navigator.serviceWorker.getRegistrations().then(registrations => {
                for (const registration of registrations) {
                  const worker = registration.active || registration.waiting || registration.installing;
                  if (worker && ["/sw.js", "/firebase-messaging-sw.js"].includes(new URL(worker.scriptURL).pathname)) {
                    registration.update().catch(error => console.warn("Dev worker recovery:", error));
                  }
                }
              }).catch(error => console.warn("Dev worker recovery:", error));
            }
          `,
        }];
      },
    },
  };
}
