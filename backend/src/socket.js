const { Server } = require("socket.io");
const {
  sendPushNotificationToAll,
  sendNotificationToAdmins,
} = require("./services/pushNotificationService");
const { getCurrentUser, isStaff } = require("./utils/currentUser");
const { checkCodes } = require("./utils/trackingCodeGuard");

let io = null;

/**
 * Join a room that carries customers' details. `getRoom` checks whether this
 * visitor belongs there, and names the room or returns nothing to refuse.
 *
 * Asking again or leaving replaces `socket.data[key]`, which cancels a check
 * that is still running. If the database can't be reached the check is tried
 * again, so nobody silently misses their orders.
 */
async function joinWhenAllowed(socket, key, getRoom) {
  const attempt = Symbol(key);
  socket.data[key] = attempt;
  const isCurrent = () => socket.connected && socket.data[key] === attempt;

  for (let wait = 1000; isCurrent(); wait = Math.min(wait * 2, 30000)) {
    try {
      const room = await getRoom();
      if (isCurrent()) {
        if (room) socket.join(room);
        delete socket.data[key];
      }
      return;
    } catch (err) {
      console.error("❌ Live updates: could not check a visitor:", err.message);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** `getRoom` names the room for the user this login belongs to. */
const joinWithLogin = (socket, key, token, getRoom) =>
  joinWhenAllowed(socket, key, async () => {
    try {
      const user = await getCurrentUser(token);
      return user && getRoom(user);
    } catch (err) {
      if (err.invalidToken) return null;
      throw err;
    }
  });

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    },
  });

  io.on("connection", (socket) => {
    socket.on("join-admin", (token) =>
      joinWithLogin(socket, "admin", token, (user) =>
        isStaff(user) ? "admin" : null,
      ),
    );

    socket.on("leave-admin", () => {
      socket.data.admin = null;
      socket.leave("admin");
    });

    // The tracking code is the key here: guests have no login. These messages
    // can come from anyone, and an odd value must not stop the server.
    socket.on("join-order", (trackingCode) => {
      if (!trackingCode || typeof trackingCode !== "string") return;
      const room = `order:${trackingCode}`;
      joinWhenAllowed(socket, room, async () => {
        const { known } = await checkCodes(
          socket.request,
          [trackingCode],
          socket.handshake.auth.device,
        );
        return known.length > 0 ? room : null;
      });
    });

    socket.on("leave-order", (trackingCode) => {
      if (!trackingCode || typeof trackingCode !== "string") return;
      delete socket.data[`order:${trackingCode}`];
      socket.leave(`order:${trackingCode}`);
    });

    socket.on("join-user", (userId, token) =>
      joinWithLogin(socket, "user", token, ({ id }) =>
        id === userId ? `user:${id}` : null,
      ),
    );

    socket.on("leave-user", (userId) => {
      socket.data.user = null;
      if (Number.isInteger(userId)) socket.leave(`user:${userId}`);
    });
  });

  return io;
}

function getSocket() {
  return io;
}

function toOrderPayload(order) {
  if (!order) return null;

  return {
    id: order.id,
    trackingCode: order.trackingCode,
    trackUrl: order.trackUrl,
    status: order.status,
    paymentStatus: order.paymentStatus || "unpaid",
    statusHistory: order.statusHistory || [],
    customerName: order.customerName,
    phone: order.phone,
    location: order.location,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    total: order.total,
    items: order.items || [],
    source: order.source,
    paymentMethod: order.paymentMethod || "online",
    changeRequested: order.changeRequested || "exact",
    amountPaid: order.amountPaid ?? 0,
    paymentProofUrl: order.paymentProofUrl || null,
    transactionRef: order.transactionRef || null,
    paymentProofAt: order.paymentProofAt || null,
    userId: order.userId || null,
  };
}

function emitOrderUpdated(order, changeType = "upsert") {
  if (!io || !order) return;

  const payload = toOrderPayload(order);
  io.to("admin").emit("admin:orders-changed", {
    type: changeType,
    order: payload,
  });

  if (payload?.trackingCode) {
    io.to(`order:${payload.trackingCode}`).emit("order:updated", payload);
  }
}

function emitOrderDeleted(order) {
  if (!io || !order) return;

  const payload = toOrderPayload(order);

  io.to("admin").emit("admin:orders-changed", {
    type: "delete",
    order: payload,
  });

  if (payload?.trackingCode) {
    io.to(`order:${payload.trackingCode}`).emit("order:deleted", payload);
  }
}

function emitPricingUpdated(pricing) {
  if (!io) return;

  io.emit("pricing:updated", pricing || null);
}

function emitAvailabilityUpdated(availability) {
  if (!io) return;

  io.emit("availability:updated", availability || null);
}

function emitGlobalNotification(notification) {
  if (!io || !notification) return;

  const payload = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    ...notification,
  };

  io.emit("notification:broadcast", payload);

  // Only broadcast push notification to ALL devices if explicitly flagged as an announcement
  if (notification.broadcastPush === true) {
    sendPushNotificationToAll({
      title: payload.title || "Fetan Delivery",
      body: payload.message || "You have a new update.",
      data: payload,
      url: payload.url || "/",
    }).catch((err) => {
      console.error(
        "❌ Push notification broadcast failed:",
        err?.message || err,
      );
    });
  }
}


function emitTargetedOrderNotification(order, notification) {
  if (!io || !order) return;

  const payload = {
    id: notification.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    orderId: order.id,
    trackingCode: order.trackingCode,
    status: order.status,
    url: `/track/${order.trackingCode}`,
    ...notification,
  };

  // Collect unique target customer rooms. There is none for the phone number:
  // signing up doesn't check it, so it doesn't prove whose order this is.
  const targetRooms = new Set();
  if (order.trackingCode) {
    targetRooms.add(`order:${order.trackingCode}`);
  }
  if (order.userId) {
    targetRooms.add(`user:${order.userId}`);
  }

  // Chaining rooms in a single emit guarantees each connected socket receives the event EXACTLY ONCE
  if (targetRooms.size > 0) {
    let emitter = io;
    targetRooms.forEach((room) => {
      emitter = emitter.to(room);
    });
    emitter.emit("order:notification", payload);
  }

  // Direct to admins for their dashboard alerts. The words are for the
  // customer, so say whose order it is.
  io.to("admin").emit("admin:order-notification", {
    ...payload,
    title: `${order.trackingCode}: ${payload.title}`,
  });
}

function emitAdminNotification(notification) {
  if (!io || !notification) return;

  const payload = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    ...notification,
  };

  io.to("admin").emit("admin:order-notification", payload);

  sendNotificationToAdmins({
    title: payload.title || "Admin Alert",
    body: payload.message || "New activity detected.",
    data: payload,
    url: payload.url || "/admin",
  }).catch((err) => {
    console.error("❌ Admin push notification failed:", err?.message || err);
  });
}

module.exports = {
  initSocket,
  getSocket,
  emitOrderUpdated,
  emitOrderDeleted,
  emitPricingUpdated,
  emitAvailabilityUpdated,
  emitGlobalNotification,
  emitAdminNotification,
  emitTargetedOrderNotification,
};
