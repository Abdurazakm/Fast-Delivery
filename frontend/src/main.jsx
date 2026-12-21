import "./utils/storageFallback"; // Keep first: other modules read storage.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import AppErrorBoundary from "./components/AppErrorBoundary.jsx";

// The code loaded and runs, so index.html can stop watching for a failed start.
window.__fetanBoot?.started();

// Register Service Worker for PWA & Firebase Background Messaging
if (import.meta.env.PROD && typeof window !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/firebase-messaging-sw.js")
      .catch((err) => {
        console.warn("PWA Service Worker registration skipped:", err);
      });
  });
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
