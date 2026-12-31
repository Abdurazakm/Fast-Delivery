// What we tell customers about their order, in plain words. The page of the
// order says the same (frontend/src/utils/orderStatus.js).
const formatBirr = (amount) =>
  Number.isInteger(amount) ? String(amount) : amount.toFixed(2);

const getPlace = (order) => order.location || "your block";
const getTotal = (order) => Number(order.total) || 0;

function getStatusMessage(order) {
  switch (order.status) {
    case "in_progress":
      return {
        title: "We're cooking your food",
        message: `We bring it to ${getPlace(order)}.`,
      };
    case "arrived":
      return {
        title: "Your food is here!",
        message: `Meet the rider at ${getPlace(order)}.`,
      };
    case "delivered":
      return { title: "Enjoy your food!", message: "Your order was delivered." };
    case "canceled":
      return {
        title: "Your order was canceled",
        message: "Call us if you need help.",
      };
    case "no_show":
      return {
        title: "We can't reach you",
        message: `Our rider came to ${getPlace(order)} but couldn't find you. Go there now, or call us.`,
      };
    default:
      return {
        title: "We got your order",
        message: `Total ${formatBirr(getTotal(order))} Birr.`,
      };
  }
}

function getPaymentMessage(order) {
  const total = getTotal(order);
  const paid = Number(order.amountPaid) || 0;
  const isCash = order.paymentMethod === "cod";

  // Without an accepted receipt, a cash order is simply paid in cash.
  switch (isCash && order.paymentStatus === "rejected" ? "" : order.paymentStatus) {
    case "paid":
      return { title: "We got your payment", message: "Thank you!" };
    case "rejected":
      return {
        title: "Check your payment",
        message: "We couldn't accept your receipt. Open your order and send it again.",
      };
    case "partially_paid":
      return {
        title: `Pay ${formatBirr(Math.max(0, total - paid))} Birr more`,
        message: `You paid ${formatBirr(paid)} of ${formatBirr(total)} Birr.`,
      };
    case "verifying":
      return {
        title: "We're checking your receipt",
        message: "You don't need to do anything.",
      };
    default:
      return isCash
        ? {
            title: `Pay ${formatBirr(total)} Birr in cash`,
            message: "When your food arrives.",
          }
        : {
            title: `Now pay ${formatBirr(total)} Birr`,
            message: "Send it with Telebirr or CBE, then add your receipt.",
          };
  }
}

module.exports = { getStatusMessage, getPaymentMessage };
