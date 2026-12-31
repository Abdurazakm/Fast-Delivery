const express = require("express");
const router = express.Router();
const prisma = require("../config/prisma");
const { normalizePhone, isValidPhone } = require("../utils/phone");
const { getCurrentUser } = require("../utils/currentUser");
const {
  checkCodes,
  getPhone,
  rememberCode,
  guardTrackingCode,
} = require("../utils/trackingCodeGuard");
const checkServiceAvailability = require("../middlewares/serviceAvailability");
const { sendSMS } = require("../services/smsService");
const {
  authMiddleware,
  adminMiddleware,
  adminOrEmployMiddleware,
  adminEmploySupleyerReadMiddleware,
  preventEmployeeOrderChanges,
} = require("../middlewares/authMiddleware");

const {
  getUserIdMiddleware,
} = require("../middlewares/getUserIdMiddleware.js");
const { calcUnitPrice, getActivePricing } = require("../config/pricing");
const {
  normalizeItemAvailability,
  getUnavailableFoodTypes,
  formatFoodTypeLabel,
  parseAvailabilityMetadata,
} = require("../config/itemAvailability");
const {
  emitOrderUpdated,
  emitOrderDeleted,
  emitGlobalNotification,
  emitAdminNotification,
  emitTargetedOrderNotification,
  getSocket,
} = require("../socket");
const { sendNotificationForOrder, sendNotificationToUser } = require("../services/pushNotificationService");
const { maskTrackingCode } = require("../utils/masking");
const fs = require("fs");
const path = require("path");
const { parseReceiptText } = require("../utils/receiptParser");
// A receipt may show up to 50 Birr more than is due: a tip, or a transfer fee
// included in the amount shown. The order is still credited only its total.
const MAX_RECEIPT_EXTRA_CENTS = 5000;
const {
  uploadReceipt,
  getUploadedFileUrl,
  deleteUploadedFile,
} = require("../utils/cloudinary");

const TRACK_BASE_URL =
  process.env.TRACK_BASE_URL || "https://fetan.delivery/track";
  // process.env.TRACK_BASE_URL || "http://localhost:5173/track";

async function optionalAuthMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!token) {
    req.user = null;
    return next();
  }

  try {
    req.user = await getCurrentUser(token); // null if the account was deleted
  } catch (err) {
    if (!err.invalidToken) {
      console.error("❌ Failed to load user:", err);
      return res.status(500).json({ message: "Server error" });
    }
    req.user = null;
  }

  return next();
}

function checkServiceAvailabilityForNonAdmin(req, res, next) {
  if (req.user?.role === "admin") {
    return next();
  }

  return checkServiceAvailability(req, res, next);
}

// Helper: generate unique tracking code
function generateTrackingCode() {
  const prefix = "FD";
  const random = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${random}`;
}

// Prevent duplicate orders (same phone + similar items within 2 minutes)
async function isDuplicate(phone, items) {
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  const recentOrders = await prisma.order.findMany({
    where: {
      phone,
      createdAt: { gte: twoMinutesAgo },
      status: { not: "canceled" },
    },
  });

  if (!recentOrders.length) return false;

  const formatItems = (arr) =>
    JSON.stringify(
      arr.map((i) => ({
        foodType: i.foodType || "ertib",
        ertibType: i.ertibType,
        extraEggs: Number(i.extraEggs) || 0,
        donutPairsPerPackage: Number(i.donutPairsPerPackage) || 0,
        Felafil: !!i.Felafil,
        ketchup: !!i.ketchup,
        spices: !!i.spices,
        extraKetchup: !!i.extraKetchup,
        doubleFelafil: !!i.doubleFelafil,
        quantity: i.quantity || 1,
      })),
    );

  return recentOrders.some((o) => formatItems(o.items) === formatItems(items));
}

async function findRecentActiveOrderByPhone(phone) {
  const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
  return prisma.order.findFirst({
    where: {
      phone,
      createdAt: { gte: twelveHoursAgo },
      status: { notIn: ["delivered", "canceled", "no_show"] },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Whether the person ordering made this order. Nobody checks that a phone
 * number is theirs, so only the account or the tracking code shows it.
 */
async function isOwnOrder(order, req) {
  if (req.userId && order.userId === req.userId) return true;

  const codes = req.body.knownTrackingCodes;
  if (!Array.isArray(codes)) return false;
  // Only a few, so that nobody can send a long list of guesses.
  const { known } = await checkCodes(req, codes.slice(0, 10));
  return known.includes(order.trackingCode);
}

/**
 * The order to open or change with its tracking code. Codes of older orders
 * would make it easy to guess one, so only admins can still use those.
 */
function findOrderByCode(code, user) {
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return prisma.order.findFirst({
    where: {
      trackingCode: code,
      ...(user?.role === "admin" ? {} : { createdAt: { gte: oneDayAgo } }),
    },
    orderBy: { createdAt: "desc" },
  });
}

async function getCurrentItemAvailability() {
  const availability = await prisma.availability.findFirst();
  const { itemAvailability } = parseAvailabilityMetadata(
    availability?.tempCloseReason,
  );
  return normalizeItemAvailability(itemAvailability);
}

function buildUnavailableItemsResponse(unavailableFoodTypes = []) {
  const itemLabels = unavailableFoodTypes.map((foodType) =>
    formatFoodTypeLabel(foodType),
  );

  return {
    message: `These items are currently unavailable: ${itemLabels.join(", ")}. Please update your order items.`,
    code: "ITEM_UNAVAILABLE",
    unavailableItems: unavailableFoodTypes,
  };
}

router.get("/pricing", async (req, res) => {
  try {
    res.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate",
    );
    const pricing = await getActivePricing(prisma);
    res.json(pricing);
  } catch (err) {
    console.error("❌ Error loading pricing:", err);
    res.status(500).json({ message: "Failed to load pricing" });
  }
});

/**
 * ------------------------
 *  List Orders (Admin) with Date Filter
 * ------------------------
 */
router.get(
  "/",
  authMiddleware,
  adminEmploySupleyerReadMiddleware,
  async (req, res) => {
    try {
      const page = parseInt(req.query.page || "1");
      const limit = parseInt(req.query.limit || "100");
      const filterStatus = req.query.status;
      const dateStr = req.query.date; // YYYY-MM-DD format from frontend

      let where = {};

      if (filterStatus) {
        where.status = filterStatus;
      }

      if (dateStr) {
        const start = new Date(dateStr + "T00:00:00.000Z");
        const end = new Date(dateStr + "T23:59:59.999Z");
        where.createdAt = { gte: start, lte: end };
      }

      const [orders, total] = await Promise.all([
        prisma.order.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.order.count({ where }),
      ]);

      res.json({ data: orders, total, page, limit });
    } catch (err) {
      console.error("❌ Error listing orders:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.post(
  "/",
  getUserIdMiddleware,
  checkServiceAvailability,
  async (req, res) => {
    try {
      const { customerName, phone, location, items, forceCreateDuplicate } =
        req.body;
      const pricing = await getActivePricing(prisma);

      if (
        !customerName ||
        !phone ||
        !location ||
        !Array.isArray(items) ||
        items.length === 0
      ) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      const currentItemAvailability = await getCurrentItemAvailability();
      const unavailableFoodTypes = getUnavailableFoodTypes(
        items,
        currentItemAvailability,
      );
      if (unavailableFoodTypes.length) {
        return res
          .status(400)
          .json(buildUnavailableItemsResponse(unavailableFoodTypes));
      }

      const normalizedPhone = normalizePhone(phone);
      if (!isValidPhone(normalizedPhone)) {
        return res.status(400).json({ message: "Invalid phone number" });
      }

      // Prevent accidental double orders: suggest editing a recent active order.
      const existingRecentOrder =
        await findRecentActiveOrderByPhone(normalizedPhone);
      const isAdminRequester =
        String(req.userRole || "").toLowerCase() === "admin";
      const canOverrideDuplicate = !!forceCreateDuplicate && isAdminRequester;

      if (
        existingRecentOrder &&
        !isAdminRequester &&
        !(await isOwnOrder(existingRecentOrder, req))
      ) {
        return res.status(409).json({
          message:
            "This phone number already has an order. Open it on the phone or account you ordered with, or use another phone number.",
          code: "PHONE_HAS_ORDER",
        });
      }

      if (existingRecentOrder && !canOverrideDuplicate) {
        return res.status(409).json({
          message:
            "You already have a recent active order with this phone number. Please edit the previous order instead of creating a new one.",
          code: "EXISTING_PHONE_ORDER",
          existingOrder: {
            trackingCode: existingRecentOrder.trackingCode,
            status: existingRecentOrder.status,
            paymentStatus: existingRecentOrder.paymentStatus || "unpaid",
            createdAt: existingRecentOrder.createdAt,
            trackUrl:
              existingRecentOrder.trackUrl ||
              `${TRACK_BASE_URL}/${existingRecentOrder.trackingCode}`,
            editUrl: `/order?edit=${existingRecentOrder.trackingCode}`,
          },
        });
      }

      let total = 0;
      const builtItems = items.map((it) => {
        const unitPrice = calcUnitPrice(it, pricing);
        const quantity = parseInt(it.quantity) || 1;
        total += unitPrice * quantity;
        return { ...it, quantity, unitPrice, lineTotal: unitPrice * quantity };
      });

      const trackingCode = generateTrackingCode();
      const trackUrl = `${TRACK_BASE_URL}/${trackingCode}`;

      // Optional userId
      const userId = req.userId; // will be null if guest
      console.log("Authenticated user:", req.userId);

      const authHeader = req.headers.authorization;
      const paymentMethod = req.body.paymentMethod === "cod" ? "cod" : "online";
      const changeRequested = req.body.changeRequested
        ? String(req.body.changeRequested).trim()
        : "exact";
      const paymentStatus = paymentMethod === "cod" ? "pending_cash" : "unpaid";

      const orderData = {
        customerName,
        phone: normalizedPhone,
        location,
        source: "online",
        items: builtItems,
        smsHistory: [],
        total,
        trackingCode,
        trackUrl,
        statusHistory: [{ status: "pending", at: new Date().toISOString() }],
        userId, // <-- null if guest
        paymentMethod,
        changeRequested,
        paymentStatus,
      };

      const order = await prisma.order.create({ data: orderData });
      rememberCode(getPhone(req), trackingCode);

      const { fcmToken } = req.body || {};
      if (fcmToken && typeof fcmToken === "string") {
        await prisma.deviceToken
          .upsert({
            where: { token: fcmToken },
            update: { userId, trackingCode },
            create: { token: fcmToken, userId, trackingCode },
          })
          .catch((err) => console.warn("Failed to link FCM token:", err?.message));
      }
      const maskedCode = maskTrackingCode(order.trackingCode);
      emitOrderUpdated(order, "created");
      emitAdminNotification({
        type: "new-order",
        title: "New Order Received",
        message: `${order.customerName} placed order (${maskedCode}).`,
        trackingCode: order.trackingCode,
        url: `/track/${order.trackingCode}`,
      });

      // Send notification directly to customer device(s)
      if (order.paymentMethod === "online") {
        sendNotificationForOrder(order, {
          title: `💳 Complete Payment for Order (${maskedCode})`,
          body: `Hi ${customerName}, please complete your transfer of ${total} Birr via Telebirr or CBE and upload your receipt screenshot.`,
          url: `/track/${order.trackingCode}#payment-card`,
          data: {
            orderId: order.id,
            trackingCode: order.trackingCode,
            type: "payment",
            url: `/track/${order.trackingCode}#payment-card`,
          },
        }).catch((err) => console.error("❌ Order payment push failed:", err?.message));

        emitTargetedOrderNotification(order, {
          title: "💳 Complete Your Payment",
          message: `Please complete transfer of ${total} Birr via Telebirr or CBE and upload receipt to begin preparation.`,
          trackingCode: order.trackingCode,
          url: `/track/${order.trackingCode}#payment-card`,
          type: "payment",
        });
      } else {
        sendNotificationForOrder(order, {
          title: `Order (${maskedCode}) Confirmed 🎉`,
          body: `Hi ${customerName}, your order (${maskedCode}) is confirmed. Total: ${total} Birr (Pay on delivery).`,
          url: `/track/${order.trackingCode}`,
          data: {
            orderId: order.id,
            trackingCode: order.trackingCode,
            type: "status",
            url: `/track/${order.trackingCode}`,
          },
        }).catch((err) => console.error("❌ Order confirmation push failed:", err?.message));

        emitTargetedOrderNotification(order, {
          title: "Order Confirmed 🎉",
          message: `Your order (${maskedCode}) is confirmed. Total: ${total} Birr (Cash on delivery).`,
          trackingCode: order.trackingCode,
          url: `/track/${order.trackingCode}`,
          type: "status",
        });
      }

      // Send SMS (non-blocking)
      const smsText =
        order.paymentMethod === "online"
          ? `💳 Hi ${customerName}! Please complete your transfer of ${total} Birr for Ertib order (${maskedCode}) via Telebirr/CBE & upload receipt: ${trackUrl}#payment-card`
          : `✅ Hi ${customerName}! Your Ertib order is confirmed (Cash on Delivery). Total: ${total} birr. Track here: ${trackUrl}`;
      sendSMS(normalizedPhone, smsText)
        .then((smsResp) =>
          prisma.order.update({
            where: { id: order.id },
            data: {
              smsHistory: [
                ...(order.smsHistory || []),
                {
                  type: "confirmation",
                  status: smsResp.status,
                  providerResponse: smsResp.info,
                  at: new Date().toISOString(),
                },
              ],
            },
          }),
        )
        .catch((err) => console.error("❌ SMS failed:", err));

      return res.json({
        message: "Order placed successfully",
        orderId: order.id,
        trackingCode,
        trackUrl,
      });
    } catch (err) {
      console.error("❌ Error creating order:", err);
      return res.status(500).json({ message: "Server error" });
    }
  },
);

/**
 * ------------------------
 *  Create Manual Order (Admin)
 * ------------------------
 */
router.post("/manual", authMiddleware, adminOrEmployMiddleware, async (req, res) => {
  try {
    const {
      customerName,
      phone,
      location,
      items,
      notes,
      forceCreateDuplicate,
    } = req.body;
    const pricing = await getActivePricing(prisma);
    const effectiveCustomerName = (customerName || "").trim() || "AASTU Student";

    if (!phone || !location || !items?.length) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const normalizedPhone = normalizePhone(phone);
    if (!isValidPhone(normalizedPhone)) {
      return res.status(400).json({ message: "Invalid phone number" });
    }

    const existingRecentOrder =
      await findRecentActiveOrderByPhone(normalizedPhone);
    if (existingRecentOrder && !forceCreateDuplicate) {
      return res.status(409).json({
        message:
          "A recent active order already exists for this phone number. Edit the previous order, or continue anyway as admin.",
        code: "EXISTING_PHONE_ORDER",
        existingOrder: {
          trackingCode: existingRecentOrder.trackingCode,
          status: existingRecentOrder.status,
          paymentStatus: existingRecentOrder.paymentStatus || "unpaid",
          createdAt: existingRecentOrder.createdAt,
          trackUrl:
            existingRecentOrder.trackUrl ||
            `${TRACK_BASE_URL}/${existingRecentOrder.trackingCode}`,
          editUrl: `/order?edit=${existingRecentOrder.trackingCode}`,
        },
      });
    }

    let total = 0;
    const builtItems = items.map((it) => {
      const unitPrice = calcUnitPrice(it, pricing);
      const quantity = parseInt(it.quantity) || 1;
      const lineTotal = unitPrice * quantity;
      total += lineTotal;

      return { ...it, quantity, unitPrice, lineTotal };
    });

    const trackingCode = generateTrackingCode();
    const trackUrl = `${TRACK_BASE_URL}/${trackingCode}`;

    const paymentMethod = req.body.paymentMethod === "cod" ? "cod" : "online";
    const changeRequested = req.body.changeRequested
      ? String(req.body.changeRequested).trim()
      : "exact";
    const paymentStatus =
      paymentMethod === "cod"
        ? "pending_cash"
        : (req.body.paymentStatus || "unpaid");

    // Put the order in the customer's account; never in the admin's. Anyone can
    // sign up with this number, so the account must have received food on it.
    let customerUserId = null;
    const existingCustomerUser = await prisma.user.findFirst({
      where: {
        OR: [
          { phone: normalizedPhone },
          { phone: String(phone).trim() },
          ...(normalizedPhone.startsWith("+251")
            ? [
                { phone: "0" + normalizedPhone.slice(4) },
                { phone: normalizedPhone.slice(4) },
              ]
            : []),
        ],
        orders: {
          some: { phone: normalizedPhone, source: "online", status: "delivered" },
        },
      },
      select: { id: true },
    });
    if (existingCustomerUser) {
      customerUserId = existingCustomerUser.id;
    }

    const order = await prisma.order.create({
      data: {
        customerName: effectiveCustomerName,
        phone: normalizedPhone,
        location,
        source: "manual",
        items: builtItems,
        smsHistory: [],
        total,
        trackingCode,
        trackUrl,
        notes,
        statusHistory: [{ status: "pending", at: new Date().toISOString() }],
        userId: customerUserId,
        paymentMethod,
        changeRequested,
        paymentStatus,
      },
    });
    rememberCode(getPhone(req), trackingCode);
    emitOrderUpdated(order, "created");

    const maskedCode = maskTrackingCode(order.trackingCode);
    if (order.paymentMethod === "online" && order.paymentStatus !== "paid") {
      sendNotificationForOrder(order, {
        title: `💳 Complete Payment for Order (${maskedCode})`,
        body: `Hi ${effectiveCustomerName}, please complete your transfer of ${total} Birr via Telebirr or CBE and upload receipt to begin preparation.`,
        url: `/track/${order.trackingCode}#payment-card`,
        data: {
          orderId: order.id,
          trackingCode: order.trackingCode,
          type: "payment",
          url: `/track/${order.trackingCode}#payment-card`,
        },
      }).catch((err) => console.error("❌ Manual order payment push failed:", err?.message));

      emitTargetedOrderNotification(order, {
        title: "💳 Complete Your Payment",
        message: `Please complete transfer of ${total} Birr via Telebirr or CBE and upload receipt to begin preparation.`,
        trackingCode: order.trackingCode,
        url: `/track/${order.trackingCode}#payment-card`,
        type: "payment",
      });
    } else {
      sendNotificationForOrder(order, {
        title: `Order (${maskedCode}) Placed 🎉`,
        body: `Hi ${effectiveCustomerName}, your order (${maskedCode}) has been placed. Total: ${total} Birr.`,
        url: `/track/${order.trackingCode}`,
        data: {
          orderId: order.id,
          trackingCode: order.trackingCode,
          type: "status",
          status: order.status || "pending",
          url: `/track/${order.trackingCode}`,
        },
      }).catch((err) => console.error("❌ Manual order confirmation push failed:", err?.message));

      emitTargetedOrderNotification(order, {
        title: `Order (${maskedCode}) Placed 🎉`,
        message: `Your order (${maskedCode}) has been placed. Total: ${total} Birr.`,
        trackingCode: order.trackingCode,
        url: `/track/${order.trackingCode}`,
        type: "status",
        status: order.status || "pending",
      });
    }

    // Optional SMS
    const smsText =
      order.paymentMethod === "online" && order.paymentStatus !== "paid"
        ? `💳 Hi ${effectiveCustomerName}! Please complete your transfer of ${total} Birr for Ertib order (${maskedCode}) via Telebirr/CBE & upload receipt: ${trackUrl}#payment-card`
        : `✅ Hi ${effectiveCustomerName}! Your Ertib order is confirmed. Total: ${total} birr. Track here: ${trackUrl}`;

    sendSMS(normalizedPhone, smsText)
      .then((smsResp) =>
        prisma.order.update({
          where: { id: order.id },
          data: {
            smsHistory: [
              ...(order.smsHistory || []),
              {
                type: "confirmation",
                status: smsResp.status,
                providerResponse: smsResp.info,
                at: new Date().toISOString(),
              },
            ],
          },
        }),
      )
      .catch((err) => console.error("❌ SMS failed:", err));

    return res.status(201).json({
      message: "Manual order created",
      order,
    });
  } catch (err) {
    console.error("❌ Manual order error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

/**
 * ------------------------
 *  Notification Content Builders
 * ------------------------
 */
function getOrderStatusNotification(status, trackingCode) {
  const maskedCode = maskTrackingCode(trackingCode);
  switch (status) {
    case "pending":
      return {
        title: `Order (${maskedCode}) Received 📋`,
        message: `Your order (${maskedCode}) has been received and queued in the kitchen.`,
      };
    case "in_progress":
      return {
        title: `Cooking Order (${maskedCode}) 🍳`,
        message: `The kitchen is preparing your meal! Your rider will pick it up soon.`,
      };
    case "arrived":
      return {
        title: `Rider Arrived! (${maskedCode}) 🛵`,
        message: `Your rider has arrived at your block! Please meet them to pick up your order.`,
      };
    case "delivered":
      return {
        title: `Order (${maskedCode}) Delivered 🎉`,
        message: `Your order has been delivered successfully. Enjoy your delicious meal!`,
      };
    case "canceled":
      return {
        title: `Order (${maskedCode}) Canceled ❌`,
        message: `Your order (${maskedCode}) has been canceled. Please contact support if you need help.`,
      };
    case "no_show":
      return {
        title: `Rider Waiting for (${maskedCode}) ⚠️`,
        message: `Your rider is waiting at your delivery point but couldn't reach you. Please meet them or call back!`,
      };
    default: {
      const formatted = String(status || "").replace("_", " ");
      return {
        title: `Order (${maskedCode}) Updated 🛵`,
        message: `Your order (${maskedCode}) status is now ${formatted}.`,
      };
    }
  }
}

function getOrderPaymentNotification(paymentStatus, updatedOrder) {
  const maskedCode = maskTrackingCode(updatedOrder.trackingCode);
  const total = updatedOrder.total ?? 0;
  const paid = updatedOrder.amountPaid ?? 0;
  const remaining = Math.max(0, total - paid);

  switch (paymentStatus) {
    case "paid":
      return {
        title: `Payment Confirmed! ✅`,
        message: `Payment for order (${maskedCode}) has been verified and confirmed. Thank you!`,
      };
    case "rejected":
      return {
        title: `Payment Proof Rejected ❌`,
        message: `Payment verification for order (${maskedCode}) could not be confirmed. Please check your transaction details or re-upload proof.`,
      };
    case "partially_paid":
      return {
        title: `Partial Payment Recorded ⚠️`,
        message: `Partial payment of ${paid} ETB received for order (${maskedCode}). Remaining balance is ${remaining} ETB.`,
      };
    case "verifying":
      return {
        title: `Payment Under Review ⏳`,
        message: `Payment proof for order (${maskedCode}) is currently being reviewed by our team.`,
      };
    case "pending_cash":
      return {
        title: `Cash on Delivery Selected 💵`,
        message: `Order (${maskedCode}) will be paid in cash upon delivery (${total} Birr). Please prepare exact change.`,
      };
    case "unpaid":
      return {
        title: `Payment Status: Unpaid ℹ️`,
        message: `Order (${maskedCode}) payment status is marked as unpaid.`,
      };
    default: {
      const formatted = String(paymentStatus || "").replace("_", " ");
      return {
        title: `Payment Status Updated 💳`,
        message: `Payment status for order (${maskedCode}) is now ${formatted}.`,
      };
    }
  }
}

/**
 * ------------------------
 *  Update Order Status
 * ------------------------
 */
router.put(
  "/:id/status",
  authMiddleware,
  adminOrEmployMiddleware,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      const allowedStatuses = [
        "pending",
        "in_progress",
        "arrived",
        "delivered",
        "canceled",
        "no_show",
      ];
      if (!allowedStatuses.includes(status))
        return res.status(400).json({ message: "Invalid status" });

      const order = await prisma.order.findUnique({
        where: { id: parseInt(id) },
      });
      if (!order) return res.status(404).json({ message: "Order not found" });

      // push to statusHistory
      const newStatusEntry = { status, at: new Date().toISOString() };
      const updatedHistory = [...(order.statusHistory || []), newStatusEntry];

      const updatedOrder = await prisma.order.update({
        where: { id: parseInt(id) },
        data: {
          status,
          statusHistory: updatedHistory,
        },
      });

      emitOrderUpdated(updatedOrder, "status");

      const { title: notificationTitle, message: notificationMessage } =
        getOrderStatusNotification(status, updatedOrder.trackingCode);

      // Send push notification ONLY to the customer device(s) that placed this order
      sendNotificationForOrder(updatedOrder, {
        title: notificationTitle,
        body: notificationMessage,
        url: `/track/${updatedOrder.trackingCode}`,
        data: {
          type: "status",
          status,
          orderId: String(updatedOrder.id),
          trackingCode: updatedOrder.trackingCode,
        },
      }).catch((err) => console.error("❌ Customer push failed:", err?.message));

      // Real-time targeted socket update ONLY to this order's owner and watching screens
      emitTargetedOrderNotification(updatedOrder, {
        type: "status",
        status,
        title: notificationTitle,
        message: notificationMessage,
      });

      res.json({ message: "Status updated", orderId: order.id });
    } catch (err) {
      console.error("❌ Error updating status:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.put(
  "/:id/payment-status",
  authMiddleware,
  adminOrEmployMiddleware,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { paymentStatus, amountPaid } = req.body;

      const allowedPaymentStatuses = [
        "paid",
        "unpaid",
        "partially_paid",
        "verifying",
        "pending_cash",
        "rejected",
      ];
      if (!allowedPaymentStatuses.includes(paymentStatus)) {
        return res.status(400).json({ message: "Invalid payment status" });
      }

      const order = await prisma.order.findUnique({
        where: { id: parseInt(id) },
      });
      if (!order) return res.status(404).json({ message: "Order not found" });

      const updateData = { paymentStatus };
      if (amountPaid !== undefined && !isNaN(Number(amountPaid))) {
        updateData.amountPaid = Math.max(0, Number(amountPaid));
      } else if (paymentStatus === "paid") {
        updateData.amountPaid = order.total;
      } else if (paymentStatus === "unpaid" || paymentStatus === "rejected") {
        updateData.amountPaid = 0;
      }

      // Approving a receipt that showed more than the total credits the total
      // and keeps the extra (a tip or a transfer fee) on the order's history.
      const reportedCents = Math.round((Number(order.amountPaid) || 0) * 100);
      const creditedCents = Math.round(Number(updateData.amountPaid ?? order.amountPaid ?? 0) * 100);
      const totalCents = Math.round((Number(order.total) || 0) * 100);
      if (
        order.paymentStatus === "verifying" &&
        paymentStatus === "paid" &&
        creditedCents >= totalCents &&
        reportedCents > creditedCents
      ) {
        const extra = (reportedCents - creditedCents) / 100;
        const fmt = (cents) => (cents / 100).toFixed(2);
        updateData.statusHistory = [
          ...(Array.isArray(order.statusHistory) ? order.statusHistory : []),
          {
            type: "payment_extra",
            at: new Date().toISOString(),
            amount: extra,
            receiptAmount: reportedCents / 100,
            note:
              reportedCents - creditedCents > MAX_RECEIPT_EXTRA_CENTS
                ? `Receipt showed ${fmt(reportedCents)} ETB, ${extra.toFixed(2)} ETB more than the ${fmt(creditedCents)} ETB credited. Check whether a refund is due.`
                : `Receipt showed ${fmt(reportedCents)} ETB, ${extra.toFixed(2)} ETB more than the ${fmt(creditedCents)} ETB credited (tip or transfer fee).`,
          },
        ];
      }

      const updatedOrder = await prisma.order.update({
        where: { id: parseInt(id) },
        data: updateData,
      });

      emitOrderUpdated(updatedOrder, "payment-status");

      // Notify customer room directly
      const socket = getSocket();
      if (socket) {
        socket.to(`order:${order.trackingCode}`).emit("order:payment-updated", updatedOrder);
      }

      const { title: payTitle, message: payMsg } = getOrderPaymentNotification(
        paymentStatus,
        updatedOrder,
      );

      // Send push notification ONLY to the customer device(s) that placed this order
      sendNotificationForOrder(updatedOrder, {
        title: payTitle,
        body: payMsg,
        url: `/track/${updatedOrder.trackingCode}#payment-card`,
        data: {
          type: "payment-status",
          paymentStatus,
          orderId: String(updatedOrder.id),
          trackingCode: updatedOrder.trackingCode,
        },
      }).catch((err) => console.error("❌ Customer payment push failed:", err?.message));

      // Real-time targeted socket update ONLY to this order's owner and watching screens
      emitTargetedOrderNotification(updatedOrder, {
        type: "payment-status",
        paymentStatus,
        title: payTitle,
        message: payMsg,
      });

      res.json({
        message: "Payment status updated",
        orderId: order.id,
        order: updatedOrder,
      });
    } catch (err) {
      console.error("❌ Error updating payment status:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.use("/track/:code", guardTrackingCode);

/**
 * ------------------------
 *  Track Order by Tracking Code
 * ------------------------
 */
router.get("/track/:code", async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0); // start of today
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1); // start of tomorrow

    const order = await prisma.order.findFirst({
      where: {
        trackingCode: req.params.code,
        createdAt: {
          gte: today,
          lt: tomorrow, // only today's orders
        },
      },
    });

    if (!order)
      return res
        .status(404)
        .json({ message: "No order found for today with this tracking code" });

    res.json({
      id: order.id,
      trackingCode: order.trackingCode,
      trackUrl: order.trackUrl,
      status: order.status,
      paymentStatus: order.paymentStatus || "unpaid",
      paymentMethod: order.paymentMethod || "online",
      changeRequested: order.changeRequested || "exact",
      paymentProofUrl: order.paymentProofUrl || null,
      transactionRef: order.transactionRef || null,
      amountPaid: order.amountPaid ?? 0,
      paymentProofAt: order.paymentProofAt || null,
      statusHistory: order.statusHistory || [],
      customerName: order.customerName,
      phone: order.phone,
      location: order.location,
      createdAt: order.createdAt,
      total: order.total,
      items: order.items || [],
      source: order.source,
    });
  } catch (err) {
    console.error("❌ Tracking error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * ------------------------
 *  Upload Payment Proof (Receipt Screenshot + Reference)
 * ------------------------
 */
router.post(
  "/track/:code/payment-proof",
  uploadReceipt.single("receiptImage"),
  async (req, res) => {
    try {
      const { code } = req.params;
      const { transactionRef, amountPaid, ocrRawText } = req.body;

      const order = await findOrderByCode(code);

      if (!order) {
        if (req.file) {
          await deleteUploadedFile(req.file);
        }
        return res
          .status(404)
          .json({ message: "Order not found for this tracking code" });
      }

      if (order.status === "canceled") {
        if (req.file) {
          await deleteUploadedFile(req.file);
        }
        return res.status(409).json({
          message:
            "This order was canceled, so it can't take a payment receipt. Contact support if you already paid.",
          code: "ORDER_CANCELED",
        });
      }

      // If user uploaded OCR raw text or ref, parse it
      const parsedOcr = parseReceiptText(ocrRawText || "");
      const normalizedRef = (transactionRef || parsedOcr.reference || "").trim();

      // Check lifetime uniqueness on reference code
      if (normalizedRef) {
        const existingOrderWithRef = await prisma.order.findFirst({
          where: {
            transactionRef: normalizedRef,
            NOT: { id: order.id },
          },
        });

        if (existingOrderWithRef) {
          if (req.file) {
            await deleteUploadedFile(req.file);
          }
          return res.status(409).json({
            message: `This transaction reference (${normalizedRef}) was already used for order (${existingOrderWithRef.trackingCode}). Reused receipts cannot be accepted.`,
            code: "DUPLICATE_TRANSACTION_REF",
          });
        }
      }

      // Determine amount paid
      const resolvedAmountPaid = Number(amountPaid ?? parsedOcr.amount);
      const receiptCents = Math.round(resolvedAmountPaid * 100);
      const requiredAmount = order.paymentStatus === "partially_paid"
        ? Math.max(0, Number(order.total) - (Number(order.amountPaid) || 0))
        : Number(order.total);
      const requiredCents = Math.round(requiredAmount * 100);
      const amountLabel = order.paymentStatus === "partially_paid" ? "remaining balance" : "order total";
      let amountError;
      if (!Number.isFinite(resolvedAmountPaid) || resolvedAmountPaid <= 0 ||
          !Number.isSafeInteger(receiptCents) ||
          Math.abs(resolvedAmountPaid * 100 - receiptCents) >= 0.000001) {
        amountError = {
          code: "RECEIPT_AMOUNT_REQUIRED",
          message: `Enter the amount shown on your receipt (up to 2 decimal places). It must cover the ${amountLabel} of ${requiredAmount.toFixed(2)} Birr.`,
        };
      } else if (!Number.isSafeInteger(requiredCents) || requiredCents <= 0) {
        amountError = { code: "NO_PAYMENT_DUE", message: "There is no outstanding balance for this order. Refresh the order before submitting a receipt." };
      } else if (receiptCents < requiredCents || receiptCents - requiredCents > MAX_RECEIPT_EXTRA_CENTS) {
        const short = receiptCents < requiredCents;
        amountError = {
          code: "RECEIPT_AMOUNT_MISMATCH",
          message: `Receipt amount ${resolvedAmountPaid.toFixed(2)} Birr does not match the ${amountLabel} of ${requiredAmount.toFixed(2)} Birr. It is ${(Math.abs(receiptCents - requiredCents) / 100).toFixed(2)} Birr ${short ? "short" : "over, and a receipt can be at most 50.00 Birr over"}. Choose the correct receipt, or correct the reading only if it differs from your receipt. Contact support if you transferred the wrong amount.`,
        };
      }
      if (amountError) {
        if (req.file) await deleteUploadedFile(req.file);
        return res.status(400).json({ ...amountError, expectedAmount: requiredCents / 100 });
      }

      const paymentProofUrl = req.file
        ? getUploadedFileUrl(req.file)
        : order.paymentProofUrl;

      // Determine cumulative amount paid and preserve multi-receipt transaction refs
      // The receipt covers what is due, so a remaining-balance receipt adds to
      // what was already paid. Any extra stays visible until staff approve.
      let newAmountPaid = resolvedAmountPaid;
      if (order.paymentStatus === "partially_paid" && (order.amountPaid || 0) > 0) {
        newAmountPaid = Math.round((Number(order.amountPaid || 0) + resolvedAmountPaid) * 100) / 100;
      }
      const extraCents = receiptCents - requiredCents;

      let updatedRef = normalizedRef || order.transactionRef;
      if (
        order.paymentStatus === "partially_paid" &&
        order.transactionRef &&
        normalizedRef &&
        !order.transactionRef.includes(normalizedRef)
      ) {
        updatedRef = `${order.transactionRef}, ${normalizedRef}`;
      }

      const updateData = {
        paymentProofUrl,
        transactionRef: updatedRef,
        amountPaid: newAmountPaid,
        paymentProofAt: new Date(),
        paymentStatus: "verifying",
      };

      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: updateData,
      });

      emitOrderUpdated(updatedOrder, "payment-proof");

      const maskedCode = maskTrackingCode(order.trackingCode);
      emitAdminNotification({
        type: "payment-proof",
        title: "Payment Proof Submitted",
        message: `${order.customerName} submitted payment receipt for (${maskedCode}) - ${resolvedAmountPaid} ETB${extraCents > 0 ? `, ${(extraCents / 100).toFixed(2)} ETB more than due (tip or transfer fee)` : ""}.`,
        trackingCode: order.trackingCode,
        url: `/track/${order.trackingCode}`,
      });

      const socket = getSocket();
      if (socket) {
        socket.to(`order:${order.trackingCode}`).emit("order:payment-updated", updatedOrder);
      }

      emitTargetedOrderNotification(updatedOrder, {
        type: "payment-status",
        paymentStatus: "verifying",
        title: "Payment Receipt Submitted ⏳",
        message: `Your payment receipt for (${maskedCode}) has been received and is under review.`,
      });

      res.json({
        message: "Payment proof submitted successfully",
        order: updatedOrder,
        parsedOcr,
      });
    } catch (err) {
      console.error("❌ Payment proof upload error:", err);
      if (req.file) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      res.status(500).json({
        message: err.message || "Failed to upload payment proof",
      });
    }
  },
);

/**
 * ------------------------
 *  Get Order For Edit Prefill (by Tracking Code)
 * ------------------------
 */
router.get("/track/:code/edit", optionalAuthMiddleware, preventEmployeeOrderChanges, async (req, res) => {
  try {
    const order = await findOrderByCode(req.params.code, req.user);

    if (!order) {
      return res
        .status(404)
        .json({ message: "This order can't be changed any more." });
    }

    res.json({
      id: order.id,
      trackingCode: order.trackingCode,
      trackUrl: order.trackUrl,
      status: order.status,
      paymentStatus: order.paymentStatus || "unpaid",
      paymentMethod: order.paymentMethod || "online",
      changeRequested: order.changeRequested || "exact",
      amountPaid: order.amountPaid ?? 0,
      transactionRef: order.transactionRef || null,
      paymentProofUrl: order.paymentProofUrl || null,
      statusHistory: order.statusHistory || [],
      customerName: order.customerName,
      phone: order.phone,
      location: order.location,
      createdAt: order.createdAt,
      total: order.total,
      items: order.items || [],
      source: order.source,
    });
  } catch (err) {
    console.error("❌ Edit prefill load error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * Update order by tracking code (guest or authenticated)
 * Admin can edit any time, guests follow service availability rules
 */
router.put(
  "/track/:code",
  optionalAuthMiddleware,
  preventEmployeeOrderChanges,
  checkServiceAvailabilityForNonAdmin,
  async (req, res) => {
    try {
      const code = req.params.code;
      let { customerName, phone, location, items, paymentMethod, changeRequested } = req.body;
      const pricing = await getActivePricing(prisma);

      const order = await findOrderByCode(code, req.user);

      if (!order) return res.status(404).json({ message: "Order not found" });

      if (order.status === "canceled" && req.user?.role !== "admin") {
        return res.status(409).json({
          message: "This order was canceled. Please place a new order instead.",
          code: "ORDER_CANCELED",
        });
      }

      let computedTotal = order.total;
      let builtItems = order.items;

      if (items && Array.isArray(items)) {
        if (req.user?.role !== "admin") {
          const currentItemAvailability = await getCurrentItemAvailability();
          const unavailableFoodTypes = getUnavailableFoodTypes(
            items,
            currentItemAvailability,
          );

          if (unavailableFoodTypes.length) {
            return res
              .status(400)
              .json(buildUnavailableItemsResponse(unavailableFoodTypes));
          }
        }

        computedTotal = 0;
        builtItems = items.map((it) => {
          const calculatedPrice = calcUnitPrice(it, pricing);
          const unitPrice =
            calculatedPrice > 0
              ? calculatedPrice
              : (Number(it.unitPrice) || 0);
          const quantity = parseInt(it.quantity) || 1;
          const lineTotal = unitPrice * quantity;
          computedTotal += lineTotal;
          return { ...it, quantity, unitPrice, lineTotal };
        });
      }

      const reqTotal = Number(req.body.total);
      if (computedTotal === 0 && Number.isFinite(reqTotal) && reqTotal > 0) {
        computedTotal = reqTotal;
      }

      // ----------------------------------------------------
      // Smart Payment Reconciliation Logic (Option 1)
      //
      // Only staff may approve a payment. While a receipt is being verified,
      // amountPaid is just what the customer reported, so an edit must never
      // treat it as money received.
      // ----------------------------------------------------
      const alreadyPaidAmount =
        order.amountPaid !== null && order.amountPaid !== undefined && Number(order.amountPaid) > 0
          ? Number(order.amountPaid)
          : order.paymentStatus === "paid"
            ? Number(order.total)
            : 0;

      let nextPaymentStatus = order.paymentStatus || "unpaid";
      let nextAmountPaid = alreadyPaidAmount;
      let editNotice = null;

      const hasApprovedPayment =
        order.paymentStatus === "paid" ||
        order.paymentStatus === "partially_paid";

      if (order.paymentStatus === "verifying") {
        // A receipt may be up to 50 Birr over (a tip or fee), so an edit needs
        // a second look when the total changes or the receipt no longer fits it.
        const receiptExtraCents = Math.round(alreadyPaidAmount * 100) - Math.round(computedTotal * 100);
        if (
          Math.round(computedTotal * 100) !== Math.round((Number(order.total) || 0) * 100) ||
          receiptExtraCents < 0 ||
          receiptExtraCents > MAX_RECEIPT_EXTRA_CENTS
        ) {
          editNotice = {
            type: "receipt_review",
            alreadyPaidAmount,
            computedTotal,
          };

          emitAdminNotification({
            type: "order-edited-receipt-review",
            title: "🔎 Order Edited: Check Receipt",
            message: `${order.customerName} edited order (${maskTrackingCode(order.trackingCode)}) before the receipt was checked. Receipt says: ${alreadyPaidAmount} ETB, New Total: ${computedTotal} ETB.`,
            trackingCode: order.trackingCode,
          });
        }
      } else if (hasApprovedPayment) {
        if (computedTotal > alreadyPaidAmount) {
          // Total INCREASED: shortfall detected
          const shortfall = computedTotal - alreadyPaidAmount;
          nextPaymentStatus = "partially_paid";
          editNotice = {
            type: "shortfall",
            shortfall,
            alreadyPaidAmount,
            computedTotal,
          };

          emitAdminNotification({
            type: "order-edited-shortfall",
            title: "⚠️ Order Edited: Shortfall",
            message: `${order.customerName} edited order (${maskTrackingCode(order.trackingCode)}). Paid: ${alreadyPaidAmount} ETB, New Total: ${computedTotal} ETB. Shortfall: ${shortfall} ETB.`,
            trackingCode: order.trackingCode,
          });
        } else if (computedTotal < alreadyPaidAmount) {
          // Total DECREASED: refund / credit due upon delivery
          const overpayment = alreadyPaidAmount - computedTotal;
          nextPaymentStatus = "paid"; // Remains paid, but flags credit
          editNotice = {
            type: "overpayment",
            overpayment,
            alreadyPaidAmount,
            computedTotal,
          };

          emitAdminNotification({
            type: "order-edited-overpayment",
            title: "💵 Order Edited: Refund Due",
            message: `${order.customerName} edited order (${maskTrackingCode(order.trackingCode)}). Paid: ${alreadyPaidAmount} ETB, New Total: ${computedTotal} ETB. Refund due: ${overpayment} ETB.`,
            trackingCode: order.trackingCode,
          });
        } else {
          // Total unchanged (condiments or room update only)
          nextPaymentStatus = "paid";
        }
      } else if (paymentMethod === "cod" || order.paymentMethod === "cod") {
        nextPaymentStatus = "pending_cash";
      }

      // Append edit audit note to statusHistory
      const currentHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
      let updatedHistory = currentHistory;
      if (editNotice) {
        updatedHistory = [
          ...currentHistory,
          {
            type: "order_edited",
            at: new Date().toISOString(),
            note:
              editNotice.type === "receipt_review"
                ? `Order edited while the receipt was being checked. New total: ${computedTotal} ETB.`
                : editNotice.type === "shortfall"
                  ? `Order edited after payment. New total: ${computedTotal} ETB (Shortfall: ${editNotice.shortfall} ETB unpaid).`
                  : `Order edited after payment. New total: ${computedTotal} ETB (Overpayment: ${editNotice.overpayment} ETB refund due).`,
          },
        ];
      }

      const updateData = {
        customerName: customerName ?? order.customerName,
        phone: phone ?? order.phone,
        location: location ?? order.location,
        items: builtItems,
        total: computedTotal,
        paymentStatus: nextPaymentStatus,
        amountPaid: nextAmountPaid,
        statusHistory: updatedHistory,
      };

      if (paymentMethod) {
        updateData.paymentMethod = paymentMethod;
      }
      if (changeRequested) {
        updateData.changeRequested = changeRequested;
      }

      const updated = await prisma.order.update({
        where: { id: order.id },
        data: updateData,
      });

      emitOrderUpdated(updated, "updated");
      emitOrderUpdated(updated, "payment-status");

      // Notify customer room in real time
      const io = getSocket();
      if (io) {
        io.to(`order:${order.trackingCode}`).emit("order:payment-updated", updated);
        io.to(`order:${order.trackingCode}`).emit("order:updated", updated);
      }

      if (editNotice?.type === "shortfall") {
        sendNotificationForOrder(updated, {
          title: "⚠️ Remaining Balance Required",
          body: `Hi ${updated.customerName}, your edited order has a remaining balance of ${editNotice.shortfall} Birr. Please upload proof of payment.`,
          url: `/track/${updated.trackingCode}#payment-card`,
          data: {
            orderId: updated.id,
            trackingCode: updated.trackingCode,
            type: "payment",
            url: `/track/${updated.trackingCode}#payment-card`,
          },
        }).catch((err) => console.error("❌ Shortfall push failed:", err?.message));

        emitTargetedOrderNotification(updated, {
          title: "⚠️ Remaining Balance Required",
          message: `Please complete transfer of ${editNotice.shortfall} Birr and upload receipt to confirm your updated order.`,
          trackingCode: updated.trackingCode,
          url: `/track/${updated.trackingCode}#payment-card`,
          type: "payment",
        });
      }

      res.json({
        message: "Order updated successfully",
        order: updated,
        editNotice,
      });
    } catch (err) {
      console.error("❌ Error updating order:", err);
      res.status(500).json({ message: "Server error updating order" });
    }
  },
);

/**
 * Cancel order by tracking code (guest or authenticated)
 * Admin can cancel any time, guests follow service availability rules
 *
 * The order is kept with status "canceled" so staff can still see what was
 * paid and refund it.
 */
router.delete(
  "/track/:code",
  optionalAuthMiddleware,
  preventEmployeeOrderChanges,
  checkServiceAvailabilityForNonAdmin,
  async (req, res) => {
    try {
      const code = req.params.code;

      const order = await findOrderByCode(code, req.user);

      if (!order) return res.status(404).json({ message: "Order not found" });

      const closedReason = {
        canceled: "This order is already canceled.",
        delivered: "This order was already delivered, so it can't be canceled.",
        no_show: "This order is already closed. Please contact support.",
      }[order.status];
      if (closedReason) {
        return res
          .status(409)
          .json({ message: closedReason, code: "ORDER_CLOSED" });
      }

      const canceledOrder = await prisma.order.update({
        where: { id: order.id },
        data: {
          status: "canceled",
          statusHistory: [
            ...(Array.isArray(order.statusHistory) ? order.statusHistory : []),
            {
              status: "canceled",
              at: new Date().toISOString(),
              by: req.user?.role === "admin" ? "admin" : "customer",
            },
          ],
        },
      });

      emitOrderUpdated(canceledOrder, "status");

      const maskedCode = maskTrackingCode(order.trackingCode);
      const cancelTitle = `Order (${maskedCode}) Canceled ❌`;
      const cancelMsg = `Your order (${maskedCode}) has been canceled.`;

      sendNotificationForOrder(canceledOrder, {
        title: cancelTitle,
        body: cancelMsg,
        url: `/track/${order.trackingCode}`,
        data: {
          type: "status",
          status: "canceled",
          orderId: String(order.id),
          trackingCode: order.trackingCode,
        },
      }).catch((err) => console.error("❌ Customer cancellation push failed:", err?.message));

      emitTargetedOrderNotification(canceledOrder, {
        type: "status",
        status: "canceled",
        title: cancelTitle,
        message: cancelMsg,
      });

      // Tell staff when a canceled order has money attached to it.
      const receiptUnchecked = order.paymentStatus === "verifying";
      if (
        receiptUnchecked ||
        order.paymentStatus === "paid" ||
        order.paymentStatus === "partially_paid"
      ) {
        const amount =
          Number(order.amountPaid) ||
          (order.paymentStatus === "paid" ? Number(order.total) : 0);
        emitAdminNotification({
          type: "order-canceled-payment",
          title: receiptUnchecked
            ? "🔎 Order Canceled: Check Receipt"
            : "💵 Order Canceled: Refund Due",
          message: receiptUnchecked
            ? `${order.customerName} canceled order (${maskedCode}) before the receipt was checked. Receipt says: ${amount} ETB.`
            : `${order.customerName} canceled order (${maskedCode}). Paid: ${amount} ETB.`,
          trackingCode: order.trackingCode,
        });
      }

      res.json({
        message: "Order canceled successfully",
        order: canceledOrder,
      });
    } catch (err) {
      console.error("❌ Error canceling order by tracking code:", err);
      res.status(500).json({ message: "Server error while canceling order" });
    }
  },
);

router.get("/latest", authMiddleware, async (req, res) => {
  try {
    const now = new Date();
    const twelvyHoursAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000); // 12 hours ago

    // Fetch all orders in the last 12 hours for the logged-in user
    const latestOrders = await prisma.order.findMany({
      where: {
        userId: req.user.id,
        createdAt: {
          gte: twelvyHoursAgo, // orders from 12 hours ago until now
          lt: now,
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    res.json(latestOrders || []);
  } catch (err) {
    console.error("❌ Error fetching latest order:", err);
    res.status(500).json({ error: err.message });
  }
});

// ✅ Fetch complete order history for authenticated user
router.get("/my-history", authMiddleware, async (req, res) => {
  try {
    // Not by phone number: signing up doesn't check that the number is theirs,
    // so that would show them a stranger's orders.
    const orders = await prisma.order.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    res.json(orders || []);
  } catch (err) {
    console.error("❌ Error fetching my-history:", err);
    res.status(500).json({ message: "Failed to fetch order history." });
  }
});

router.get(
  "/manual-orders",
  authMiddleware,
  adminEmploySupleyerReadMiddleware,
  async (req, res) => {
    try {
      const date = req.query.date;
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ message: "Invalid or missing date" });
      }

      // Compute start and end of the day
      const start = new Date(date + "T00:00:00Z");
      const end = new Date(date + "T23:59:59Z");

      const manualOrders = await prisma.order.findMany({
        where: {
          source: "manual",
          createdAt: { gte: start, lt: end }, // filter by date
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          trackingCode: true,
          customerName: true,
          phone: true,
          location: true,
          trackUrl: true,
          createdAt: true,
          items: true,
          total: true,
          status: true,
          paymentStatus: true,
        },
      });

      res.json(manualOrders);
    } catch (error) {
      console.error("Error fetching manual orders:", error);
      res.status(500).json({ message: "Failed to load manual orders." });
    }
  },
);

/**
 * ------------------------
 *  Resend SMS
 * ------------------------
 */
router.post(
  "/resend-sms",
  authMiddleware,
  adminMiddleware,
  async (req, res) => {
    try {
      const { orderId, type } = req.body;
      if (!orderId || !type)
        return res.status(400).json({ message: "Missing fields" });

      const order = await prisma.order.findUnique({
        where: { id: parseInt(orderId) },
      });
      if (!order) return res.status(404).json({ message: "Order not found" });

      let text;
      const custName = (order.customerName || "").trim() || "AASTU Student";
      if (type === "confirmation") {
        if (order.paymentMethod === "online" && order.paymentStatus !== "paid") {
          text = `💳 Hi ${custName}! Please transfer ${order.total} Birr for Ertib order (${maskTrackingCode(order.trackingCode)}) & upload receipt: ${order.trackUrl}#payment-card`;
        } else {
          text = `✅ Hi ${custName}! Your Ertib order is confirmed. Total: ${order.total} birr. Track: ${order.trackUrl}`;
        }
      } else if (type === "arrival")
        text = `📍 Hi ${custName}, your Ertib has arrived. Please come and take it. Track: ${order.trackUrl}`;
      else return res.status(400).json({ message: "Invalid SMS type" });

      sendSMS(order.phone, text)
        .then((smsResp) =>
          prisma.order
            .update({
              where: { id: parseInt(orderId) },
              data: {
                smsHistory: [
                  ...(order.smsHistory || []),
                  {
                    type,
                    providerResponse: smsResp.info,
                    status: smsResp.status,
                    at: new Date().toISOString(),
                  },
                ],
              },
            })
            .catch((err) =>
              console.error("❌ Failed to update SMS history:", err),
            ),
        )
        .catch((err) => console.error("❌ SMS send error:", err));

      res.json({ message: "SMS resend triggered" });
    } catch (err) {
      console.error("❌ Error resending SMS:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

/**
 * ---------------------------------------------------------
 *  Log Mobile SMS Sent (Admin using personal phone messaging)
 * ---------------------------------------------------------
 */
router.post(
  "/log-sms",
  authMiddleware,
  adminOrEmployMiddleware,
  async (req, res) => {
    try {
      const {
        orderId,
        trackingCode,
        type = "confirmation",
        messageText,
        recipientPhone,
      } = req.body;
      if (!orderId && !trackingCode) {
        return res
          .status(400)
          .json({ message: "orderId or trackingCode is required" });
      }

      const whereClause = orderId ? { id: parseInt(orderId) } : { trackingCode };
      const order = await prisma.order.findUnique({ where: whereClause });
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }

      const phoneToUse = recipientPhone || order.phone;
      const existingHistory = Array.isArray(order.smsHistory)
        ? order.smsHistory
        : [];
      const newEntry = {
        type,
        status: "sent_via_mobile_app",
        phone: phoneToUse,
        text: messageText || "",
        sentByAdminId: req.user?.id,
        sentByAdminRole: req.user?.role,
        at: new Date().toISOString(),
      };

      const updated = await prisma.order.update({
        where: whereClause,
        data: {
          smsHistory: [...existingHistory, newEntry],
        },
      });

      emitOrderUpdated(updated, "sms_sent");

      return res.json({
        success: true,
        message: "SMS logged as sent to customer",
        smsEntry: newEntry,
        order: updated,
      });
    } catch (err) {
      console.error("❌ Failed to log mobile SMS:", err);
      return res
        .status(500)
        .json({ message: "Server error logging mobile SMS" });
    }
  },
);

/**
 * ------------------------
 *  Delete Order (Admin)
 * ------------------------
 */
router.delete("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const order = await prisma.order.findUnique({
      where: { id: parseInt(id) },
    });
    if (!order) return res.status(404).json({ message: "Order not found" });

    await prisma.order.delete({ where: { id: parseInt(id) } });
    emitOrderDeleted(order);

    const maskedCode = maskTrackingCode(order.trackingCode);
    const cancelTitle = `Order (${maskedCode}) Canceled ❌`;
    const cancelMsg = `Your order (${maskedCode}) has been canceled by staff.`;

    sendNotificationForOrder(order, {
      title: cancelTitle,
      body: cancelMsg,
      url: `/track/${order.trackingCode}`,
      data: {
        type: "status",
        status: "canceled",
        orderId: String(order.id),
        trackingCode: order.trackingCode,
      },
    }).catch((err) => console.error("❌ Admin delete push failed:", err?.message));

    emitTargetedOrderNotification(order, {
      type: "status",
      status: "canceled",
      title: cancelTitle,
      message: cancelMsg,
    });

    res.json({ message: "Order deleted successfully" });
  } catch (err) {
    console.error("❌ Error deleting order:", err);
    res.status(500).json({ message: "Server error while deleting order" });
  }
});

/**
 * ---------------------------------------------------------
 *  BULK SMS SYSTEM
 * ---------------------------------------------------------
 */
router.post("/bulk-sms", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { message, title } = req.body;
    if (!message)
      return res.status(400).json({ message: "Message text is required" });

    const io = getSocket();
    const connectedUsers = io?.engine?.clientsCount || 0;
    const notificationTitle = title || "Fetan Delivery Announcement 📢";

    emitGlobalNotification({
      type: "announcement",
      title: notificationTitle,
      message,
      broadcastPush: true,
    });

    res.json({
      success: true,
      channel: "broadcast",
      deliveredToConnectedClients: connectedUsers,
      message: "Announcement broadcasted to connected users and push devices.",
    });
  } catch (err) {
    console.error("❌ Bulk broadcast error:", err);
    res.status(500).json({ message: "Server error" });
  }
});


module.exports = router;
