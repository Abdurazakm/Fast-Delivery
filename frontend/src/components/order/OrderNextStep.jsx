export default function OrderNextStep({ order }) {
  const status = order.status || "pending";
  const payment = order.paymentStatus || "unpaid";
  const cash = order.paymentMethod === "cod";
  let title;
  let description;
  let paymentAction = false;

  if (["canceled", "cancelled", "no_show"].includes(status)) {
    title = status === "no_show" ? "Delivery was not completed" : "Your order was canceled";
    description = "Contact support if you need help with this order or a payment you already made.";
  } else if (!cash && ["unpaid", "partially_paid", "rejected"].includes(payment)) {
    title = payment === "rejected" ? "Your payment needs attention" : payment === "partially_paid" ? "Complete the remaining payment" : "Upload your payment receipt";
    description = payment === "rejected"
      ? "Your previous proof was not approved. Check the payment details and submit a clear receipt for review."
      : "After transferring, choose your screenshot and check that its amount matches the amount due. You can enter the receipt amount manually while it is being read.";
    paymentAction = true;
  } else if (status === "delivered") {
    title = "Your order has been delivered";
    description = "Enjoy your meal. Keep this tracking link if you need help with your order.";
  } else if (status === "arrived") {
    title = "Your order is on the way";
    description = `Keep your phone nearby for delivery to ${order.location || "your chosen location"}.${cash && payment !== "paid" ? ` Have ${order.total} Birr ready to pay on delivery.` : ""}`;
  } else if (status === "in_progress") {
    title = "We're preparing your food";
    description = "You can leave this page and return using your tracking link to check progress.";
  } else {
    title = "Your order is received";
    description = cash && payment !== "paid"
      ? "No online payment is needed. Pay when you receive your food and follow progress here."
      : "Follow preparation and delivery updates here. Keep your tracking link handy.";
  }

  return (
    <section id="order-next-step" tabIndex={-1} aria-labelledby="order-next-step-title" className="scroll-mt-24 rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2 focus:outline-amber-700">
      <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Your next step</p>
      <div aria-live="polite" aria-atomic="true">
        <h2 id="order-next-step-title" className="font-bold text-lg text-gray-950">{title}</h2>
        <p className="text-sm text-gray-700 mt-1">{description}</p>
        {!cash && payment === "verifying" && !["canceled", "cancelled", "no_show"].includes(status) && (
          <p className="text-sm font-semibold text-blue-800 mt-2">Payment verification pending. Your receipt is with our team; no further action is needed unless we request a correction.</p>
        )}
      </div>
      {paymentAction && <a href="#payment-card" className="inline-flex items-center min-h-11 rounded-xl bg-amber-800 hover:bg-amber-900 text-white font-semibold px-4 text-sm">Go to payment</a>}
    </section>
  );
}
