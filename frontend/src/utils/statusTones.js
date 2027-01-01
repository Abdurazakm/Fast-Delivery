// The states of an order and its payment, as staff choose them. `tone` is the
// colour of the ui-select or ui-badge, the same for staff and customers.
export const ORDER_STATUSES = [
  { value: "pending", label: "Received", tone: "is-wait" },
  { value: "in_progress", label: "Cooking", tone: "is-info" },
  { value: "arrived", label: "At the block", tone: "is-dark" },
  { value: "delivered", label: "Delivered", tone: "is-good" },
  { value: "canceled", label: "Canceled", tone: "is-bad" },
  { value: "no_show", label: "Not delivered", tone: "is-bad" },
];

export const PAYMENT_STATUSES = [
  { value: "unpaid", label: "Not paid", tone: "is-bad" },
  { value: "pending_cash", label: "Pays cash", tone: "is-wait" },
  { value: "verifying", label: "Check receipt", tone: "is-info" },
  { value: "partially_paid", label: "Partly paid", tone: "is-wait" },
  { value: "paid", label: "Paid", tone: "is-good" },
  { value: "rejected", label: "Receipt refused", tone: "is-bad" },
];

const find = (statuses, value) =>
  statuses.find((status) => status.value === value) || {
    value,
    label: value || "Unknown",
    tone: "",
  };

export const getOrderStatus = (value) => find(ORDER_STATUSES, value);
export const getPaymentStatus = (value) => find(PAYMENT_STATUSES, value);
