const { messaging } = require("../config/firebase");
const prisma = require("../config/prisma");

function isPushEnabled() {
  return !!messaging;
}

/**
 * Send notification to a specific list of FCM tokens
 */
async function sendNotificationToTokens(tokens, { title, body, data = {}, url = "/" }) {
  if (!messaging || !tokens || !tokens.length) {
    return { sent: 0, failed: 0, skipped: true };
  }

  // Filter unique valid strings
  const uniqueTokens = [...new Set(tokens.filter((t) => typeof t === "string" && t.trim()))];
  if (!uniqueTokens.length) {
    return { sent: 0, failed: 0, skipped: true };
  }

  const statusPart = data?.status
    ? `-${data.status}`
    : data?.paymentStatus
      ? `-${data.paymentStatus}`
      : "";
  const unifiedTag = data?.orderId
    ? `order-${data.orderId}${statusPart}`
    : data?.trackingCode
      ? `order-${data.trackingCode}${statusPart}`
      : "fetan-update";

  // Data-only payload prevents FCM SDK from auto-displaying a duplicate notification in the background
  const message = {
    data: {
      ...Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])
      ),
      title: title || "Fetan Delivery",
      body: body || "You have a new update.",
      message: body || "You have a new update.",
      url: url || "/",
      click_action: url || "/",
      tag: unifiedTag,
    },
    webpush: {
      headers: {
        Urgency: "high",
        TTL: "86400", // 24 hours retention for sleeping/inactive devices
      },
      fcmOptions: {
        link: url || "/",
      },
    },
    tokens: uniqueTokens,
  };

  try {
    const response = await messaging.sendEachForMulticast(message);

    // Identify stale/unregistered tokens for automatic database cleanup
    const tokensToRemove = [];
    response.responses.forEach((res, idx) => {
      if (!res.success) {
        const code = res.error?.code;
        if (
          code === "messaging/invalid-registration-token" ||
          code === "messaging/registration-token-not-registered"
        ) {
          tokensToRemove.push(uniqueTokens[idx]);
        }
      }
    });

    if (tokensToRemove.length) {
      await prisma.deviceToken
        .deleteMany({
          where: { token: { in: tokensToRemove } },
        })
        .catch((err) => console.warn("Failed to prune invalid FCM tokens:", err?.message));
    }

    return {
      sent: response.successCount,
      failed: response.failureCount,
      skipped: false,
    };
  } catch (error) {
    console.error("❌ FCM sendEachForMulticast error:", error);
    return { sent: 0, failed: uniqueTokens.length, error: error.message };
  }
}

/**
 * Send notification to a specific user by userId
 */
async function sendNotificationToUser(userId, notification) {
  if (!userId) return { sent: 0, failed: 0, skipped: true };

  try {
    const devices = await prisma.deviceToken.findMany({
      where: { userId: Number(userId) },
      select: { token: true },
    });

    if (!devices.length) return { sent: 0, failed: 0, skipped: false };
    const tokens = devices.map((d) => d.token);
    return await sendNotificationToTokens(tokens, notification);
  } catch (err) {
    console.error("❌ sendNotificationToUser error:", err);
    return { sent: 0, failed: 0, error: err.message };
  }
}

/**
 * Send notification to all admin users
 */
async function sendNotificationToAdmins(notification) {
  try {
    const adminUsers = await prisma.user.findMany({
      where: { role: "admin" },
      select: { id: true },
    });

    if (!adminUsers.length) return { sent: 0, failed: 0, skipped: true };

    const adminIds = adminUsers.map((u) => u.id);
    const devices = await prisma.deviceToken.findMany({
      where: { userId: { in: adminIds } },
      select: { token: true },
    });

    if (!devices.length) return { sent: 0, failed: 0, skipped: false };
    const tokens = devices.map((d) => d.token);
    return await sendNotificationToTokens(tokens, notification);
  } catch (err) {
    console.error("❌ sendNotificationToAdmins error:", err);
    return { sent: 0, failed: 0, error: err.message };
  }
}

/**
 * Broadcast notification to all registered devices
 */
async function sendPushNotificationToAll(notification) {
  try {
    const devices = await prisma.deviceToken.findMany({
      select: { token: true },
    });

    if (!devices.length) return { sent: 0, failed: 0, skipped: false };
    const tokens = devices.map((d) => d.token);
    return await sendNotificationToTokens(tokens, notification);
  } catch (err) {
    console.error("❌ sendPushNotificationToAll error:", err);
    return { sent: 0, failed: 0, error: err.message };
  }
}

/**
 * Send notification ONLY to the devices that follow this order or are signed in
 * to the account that made it
 */
async function sendNotificationForOrder(order, { title, body, data = {}, url }) {
  if (!order?.trackingCode) return { sent: 0, failed: 0, skipped: true };

  try {
    // Not by phone number: anyone can type in somebody else's.
    const followers = [{ trackingCode: order.trackingCode }];
    if (order.userId) followers.push({ userId: Number(order.userId) });

    const devices = await prisma.deviceToken.findMany({
      where: { OR: followers },
      select: { token: true },
    });

    if (!devices.length) {
      console.log(`ℹ️ [Push] No FCM tokens linked to order #${order.id}`);
      return { sent: 0, failed: 0, skipped: false };
    }
    const tokens = devices.map((d) => d.token);
    console.log(`📱 [Push] Delivering notification for order #${order.id} (${order.trackingCode}) to ${tokens.length} device token(s)`);

    return await sendNotificationToTokens(tokens, {
      title,
      body,
      data: {
        ...data,
        type: data.type || "order-status",
        orderId: String(order.id),
        trackingCode: order.trackingCode,
        status: order.status,
        paymentStatus: order.paymentStatus || "",
      },
      url: url || `/track/${order.trackingCode}`,
    });
  } catch (err) {
    console.error("❌ sendNotificationForOrder error:", err);
    return { sent: 0, failed: 0, error: err.message };
  }
}

module.exports = {
  isPushEnabled,
  sendNotificationToTokens,
  sendNotificationToUser,
  sendNotificationForOrder,
  sendNotificationToAdmins,
  sendPushNotificationToAll,
};

