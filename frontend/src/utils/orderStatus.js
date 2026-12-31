// What an order's status and payment mean to the customer, in plain words. The
// phone notifications on the server (utils/customerMessages.js) say the same.
import { getArrival } from "./deliveryTime.js";

export const ORDER_STEPS = [
  { status: "pending", label: "Received" },
  { status: "in_progress", label: "Cooking" },
  { status: "arrived", label: "At your block" },
  { status: "delivered", label: "Delivered" },
];

const LABELS = {
  ...Object.fromEntries(ORDER_STEPS.map(({ status, label }) => [status, label])),
  canceled: "Canceled",
  no_show: "Not delivered",
};

export function getStatus(order) {
  const status = String(order?.status || "pending").toLowerCase();
  return status === "cancelled" ? "canceled" : status;
}

export const getStatusLabel = (order) => LABELS[getStatus(order)] || "Received";

/** While the food is still coming, or the rider can't find the customer. */
export const isOpenOrder = (order) =>
  !["delivered", "canceled"].includes(getStatus(order));

/** The server refuses changes later than this too. */
export const canStillChange = (order) =>
  ["pending", "in_progress"].includes(getStatus(order));

/** 290 stays "290", and 175.2 becomes "175.20". */
export const formatBirr = (amount) =>
  Number.isInteger(amount) ? String(amount) : amount.toFixed(2);

const toCents = (amount) => Math.round((Number(amount) || 0) * 100);

/**
 * What is left to pay. `kind` is what the customer has to do about it:
 * - "cash": pay `due` when the food arrives
 * - "transfer": send `due` and a photo of the receipt
 * - "checking": nothing, staff look at the receipt
 * - "paid": nothing, and `refund` comes back in cash if they paid too much
 */
export function getPayment(order) {
  const status = String(order?.paymentStatus || "unpaid").toLowerCase();
  const total = toCents(order?.total);
  // Before staff approve a receipt, the amount is only what the customer said.
  const isApproved = status === "paid" || status === "partially_paid";
  const paid = isApproved ? toCents(order.amountPaid) : 0;
  const amounts = {
    paid: paid / 100,
    due: Math.max(0, total - paid) / 100,
    refund: Math.max(0, paid - total) / 100,
    isRejected: status === "rejected",
  };

  if (status === "paid") return { ...amounts, kind: "paid", due: 0 };
  // Also after a change to cash: nobody should pay twice.
  if (status === "verifying") return { ...amounts, kind: "checking" };
  if (order?.paymentMethod === "cod") return { ...amounts, kind: "cash" };
  return { ...amounts, kind: "transfer" };
}

/** We cook an order that is not cash after it is paid. */
export function mustPayFirst(order) {
  const { kind, due } = getPayment(order);
  return getStatus(order) === "pending" && kind === "transfer" && due > 0;
}

/** Where the food is and what to do now, in one title and one short text. */
export function describeOrder(order, cutoffTime, now) {
  const status = getStatus(order);
  // "Block 12" stays on one line.
  const place = (order.location || "your block").replace(
    /^block (?=\d+$)/i,
    "Block\u00a0",
  );
  const payment = getPayment(order);

  if (status === "canceled") {
    const hasPaid =
      payment.paid > 0 || ["paid", "checking"].includes(payment.kind);
    return {
      title: "This order was canceled",
      text: hasPaid ? "Call us about the money you sent." : "",
    };
  }
  if (status === "no_show") {
    return {
      title: "We can't reach you",
      text: `Our rider came to ${place} but couldn't find you. Go there now, or call us.`,
    };
  }
  if (status === "delivered") {
    return { title: "Enjoy your food!", text: "Your order was delivered." };
  }
  if (status === "arrived") {
    return { title: "Your food is here!", text: `Meet the rider at ${place}.` };
  }

  const arrival = getArrival(cutoffTime, order.createdAt, now);
  const text = !arrival
    ? `We bring it to ${place}.`
    : arrival === "late"
      ? `It should be at ${place} by now. If it isn't, call us.`
      : `Arrives ${arrival} at\u00a0${place}.`;

  if (status === "in_progress") return { title: "We're cooking your food", text };
  if (mustPayFirst(order)) {
    const title = payment.isRejected
      ? "Check your payment"
      : `Now pay ${formatBirr(payment.due)} Birr${payment.paid > 0 ? " more" : ""}`;
    return { title, text };
  }
  return { title: "We got your order", text };
}

/** The food of an order. Older orders keep it as text. */
export function getOrderItems(order) {
  try {
    const items =
      typeof order?.items === "string" ? JSON.parse(order.items) : order?.items;
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}
