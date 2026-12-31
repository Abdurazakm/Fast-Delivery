import API from "./api";
import { requestFirebaseToken } from "./firebase";

/**
 * Tells the server what this phone gets news about: the signed-in account, if
 * any, and the last order made or opened here.
 */
export async function linkDevice() {
  const token = localStorage.getItem("fcm_token");
  if (!token) return;
  const trackingCode = localStorage.getItem("last_order_tracking");
  await API.post("/notifications/register-token", {
    token,
    ...(trackingCode ? { trackingCode } : {}),
  });
}

/** Without `ask`, only for people who already allowed notifications. */
export async function initPushNotifications({ ask = false } = {}) {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("Notification" in window)) {
    return { enabled: false, reason: "unsupported" };
  }
  if (!ask && Notification.permission !== "granted") {
    return { enabled: false, reason: "not-asked" };
  }

  try {
    const { token, error } = await requestFirebaseToken();

    if (!token) {
      return { enabled: false, reason: error || "permission-denied" };
    }

    localStorage.setItem("fcm_token", token);
    await linkDevice();
    return { enabled: true, token };
  } catch (err) {
    console.error("Failed to enable push notifications:", err);
    return { enabled: false, reason: "init-failed", error: err };
  }
}

export async function getPushNotificationStatus() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { supported: false, permission: "unsupported", subscribed: false };
  }

  const token = localStorage.getItem("fcm_token");
  const permission = Notification.permission;

  return {
    supported: true,
    permission,
    subscribed: permission === "granted" && !!token,
  };
}

export async function enablePushNotificationsNow() {
  return initPushNotifications({ ask: true });
}
