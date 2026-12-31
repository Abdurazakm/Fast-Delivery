const express = require("express");
const prisma = require("../config/prisma");
const {
  authMiddleware,
  adminMiddleware,
} = require("../middlewares/authMiddleware");
const { getUserIdMiddleware } = require("../middlewares/getUserIdMiddleware");
const {
  isPushEnabled,
  sendNotificationToTokens,
  sendPushNotificationToAll,
} = require("../services/pushNotificationService");

const router = express.Router();

/**
 * Check if push notifications are configured & enabled
 */
router.get("/status", (req, res) => {
  return res.json({ enabled: isPushEnabled() });
});

/**
 * Choose what a phone gets news about: the signed-in account and one order.
 * Not a phone number, because anyone can type in somebody else's.
 */
router.post("/register-token", getUserIdMiddleware, async (req, res) => {
  try {
    const { token, trackingCode } = req.body || {};

    if (!token || typeof token !== "string") {
      return res.status(400).json({ message: "Valid device token is required." });
    }

    const order =
      trackingCode && typeof trackingCode === "string"
        ? await prisma.order.findFirst({
            where: { trackingCode },
            select: { trackingCode: true },
          })
        : null;

    const follows = {
      userId: req.userId, // null after signing out
      ...(order ? { trackingCode: order.trackingCode } : {}),
    };
    await prisma.deviceToken.upsert({
      where: { token },
      update: follows,
      create: { token, ...follows },
    });

    return res.json({ success: true, message: "Token registered successfully." });
  } catch (err) {
    console.error("❌ register-token failed:", err);
    return res.status(500).json({ message: "Failed to register push token." });
  }
});

/**
 * Remove an FCM device token (e.g. on logout or user disabled notifications)
 */
router.post("/unregister-token", async (req, res) => {
  try {
    const { token } = req.body || {};
    if (!token) {
      return res.status(400).json({ message: "Token is required." });
    }

    await prisma.deviceToken
      .delete({ where: { token } })
      .catch(() => {});

    return res.json({ success: true });
  } catch (err) {
    console.error("❌ unregister-token failed:", err);
    return res.status(500).json({ message: "Failed to remove push token." });
  }
});

/**
 * Send a test push notification to a specific token or to all devices (admin)
 */
router.post("/test", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { token, title, body } = req.body || {};

    if (token) {
      const result = await sendNotificationToTokens([token], {
        title: title || "Test Notification 🚀",
        body: body || "Firebase push notifications are working smoothly!",
        url: "/",
      });
      return res.json({ success: true, result });
    }

    const result = await sendPushNotificationToAll({
      title: title || "Broadcast Test 🚀",
      body: body || "Broadcast push notification from Fetan Delivery!",
      url: "/",
    });
    return res.json({ success: true, result });
  } catch (err) {
    console.error("❌ test notification failed:", err);
    return res.status(500).json({ message: "Failed to send test push notification." });
  }
});

module.exports = router;
