importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");

const firebaseConfig = {
  apiKey: "AIzaSyCJLkainw7V2_4QnazM09F4id4hmHLHTvg",
  authDomain: "fetandelivery-33b96.firebaseapp.com",
  projectId: "fetandelivery-33b96",
  storageBucket: "fetandelivery-33b96.firebasestorage.app",
  messagingSenderId: "798336173434",
  appId: "1:798336173434:web:d39130bc57e5ee6cfe42c3",
};

firebase.initializeApp(firebaseConfig);

const messaging = firebase.messaging();

let lastShownTag = null;
let lastShownTime = 0;

function shouldDisplayNotification(tag) {
  const now = Date.now();
  if (lastShownTag && lastShownTag === tag && now - lastShownTime < 1500) {
    return false;
  }
  lastShownTag = tag;
  lastShownTime = now;
  return true;
}

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const statusPart = data.status
    ? `-${data.status}`
    : data.paymentStatus
      ? `-${data.paymentStatus}`
      : "";
  const tag =
    data.tag ||
    (data.orderId
      ? `order-${data.orderId}${statusPart}`
      : data.trackingCode
        ? `order-${data.trackingCode}${statusPart}`
        : "fetan-update");

  if (!shouldDisplayNotification(tag)) return;

  const notificationTitle =
    data.title || payload.notification?.title || "Fetan Delivery";
  const notificationOptions = {
    body:
      data.message ||
      data.body ||
      payload.notification?.body ||
      "You have a new update.",
    icon: "/notification-icon.png",
    badge: "/notification-badge.png",
    vibrate: [200, 100, 200],
    requireInteraction: true,
    tag,
    renotify: true,
    data: {
      url: data.url || data.click_action || "/",
      ...data,
    },
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || "/";

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return null;
    })
  );
});

// PWA Service Worker lifecycle
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(clients.claim());
});

// Shown when the app is opened without a connection. Kept inline so it never
// depends on the network or on a cache the phone may have cleared.
const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>No connection | Fetan Delivery</title>
<style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;text-align:center;font-family:system-ui,sans-serif;color:#2b1408;background:#faf5ee}
h1{font-size:20px;margin:0 0 8px}p{margin:0 0 20px;color:#725b4a;max-width:320px;line-height:1.5}
button{padding:12px 24px;border:0;border-radius:16px;background:#e17100;color:#fff;font:inherit;font-weight:700}
</style>
</head>
<body>
<h1>No internet connection</h1>
<p>Fetan Delivery needs a connection to load. It will reopen by itself when you are back online.</p>
<button type="button" onclick="location.reload()">Try again</button>
<script>addEventListener("online",function(){location.reload()})</script>
</body>
</html>`;

// Only page loads are handled. Scripts, images and API calls go straight to the
// network: answering those with a fake "Offline" response broke the app's start.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(OFFLINE_PAGE, {
          status: 503,
          statusText: "Service Unavailable",
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    ),
  );
});
