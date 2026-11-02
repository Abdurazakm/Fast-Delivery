import {
  AlertCircle,
  X,
  Banknote,
  Smartphone,
  ArrowLeft,
  CheckCircle2,
} from "lucide-react";
import { FaPaperPlane as FaPaperPlaneIcon } from "react-icons/fa";
export default function OrderReview({
  isUserAdmin,
  message,
  setMessage,
  loading,
  editSection,
  customer,
  items,
  describeItem,
  FOOD_TYPE_LABELS,
  getUnitPrice,
  paymentMethod,
  setPaymentMethod,
  orderTotal,
  handleBack,
  submittingAction,
  handleConfirmOrder,
  editMode,
}) {
  return (
    <>
      <div className="order-review bg-white rounded-3xl p-5 sm:p-7 border border-gray-100 shadow-sm space-y-6">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-gray-950">
            {isUserAdmin ? "Review Customer Order" : "Review Your Order"}
          </h2>
          <p className="text-xs sm:text-sm text-gray-600 font-medium mt-0.5">
            {isUserAdmin
              ? "Verify customer details and order summary before confirming"
              : "Please verify your delivery location and items before confirming"}
          </p>
        </div>

        {/* Error / Status Alert in Review Mode */}
        {message && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex items-start justify-between gap-3 shadow-xs">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div role="alert">{message}</div>
            </div>
            <button
              type="button"
              onClick={() => setMessage("")}
              className="text-amber-700 hover:text-amber-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          className="order-edit-link"
          disabled={loading}
          onClick={() => editSection("delivery")}
        >
          Edit delivery details
        </button>
        {/* Delivery Recipient Summary */}
        <div className="p-4 sm:p-5 rounded-2xl bg-gray-50 border border-gray-200 text-xs sm:text-sm space-y-1.5">
          <p className="font-bold text-gray-900 text-sm sm:text-base">
            {isUserAdmin ? "Customer: " : "Recipient: "}
            {customer.customerName}
          </p>
          <p className="text-gray-700 font-medium">
            {isUserAdmin ? "Customer Phone: " : "Phone: "}
            <span className="font-mono font-bold text-gray-900">
              {customer.phone}
            </span>
          </p>
          <p className="text-gray-700 font-medium">
            {isUserAdmin ? "Delivery Dorm: " : "Dorm Location: "}
            <span className="text-gray-900 font-bold">{customer.location}</span>
          </p>
        </div>

        {/* Itemized Breakdown */}
        <div className="space-y-2.5">
          <h3 className="font-extrabold text-xs uppercase tracking-wider text-gray-700">
            Itemized Summary
          </h3>
          <div className="divide-y divide-gray-100 border-2 border-gray-100 rounded-2xl p-4">
            {items.map((item, i) => (
              <div
                key={i}
                className="py-3 flex items-center justify-between text-xs sm:text-sm gap-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 leading-relaxed">
                    {describeItem(item)}
                  </p>
                  <button
                    type="button"
                    disabled={loading}
                    className="order-edit-link"
                    onClick={() => editSection(i)}
                    aria-label={`Edit ${FOOD_TYPE_LABELS[item.foodType]} configuration ${i + 1}`}
                  >
                    Edit item
                  </button>
                </div>
                <span className="font-black text-gray-950 shrink-0 ml-3 text-sm sm:text-base">
                  {getUnitPrice(item) * item.quantity} Birr
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Payment Method Selection */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-xs uppercase tracking-wider text-gray-700">
              Payment Method
            </h3>
            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              Campus Friendly
            </span>
          </div>

          <div
            role="group"
            aria-label="Payment method"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
          >
            {/* Cash on Delivery option */}
            <button
              type="button"
              onClick={() => setPaymentMethod("cod")}
              aria-pressed={paymentMethod === "cod"}
              disabled={loading}
              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                paymentMethod === "cod"
                  ? "border-emerald-500 bg-emerald-50/50 shadow-sm ring-2 ring-emerald-500/20"
                  : "border-gray-200 bg-white hover:border-gray-300"
              }`}
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="flex items-center gap-2 font-black text-gray-950 text-sm">
                  <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
                  Cash on Delivery
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    paymentMethod === "cod"
                      ? "border-emerald-600 bg-emerald-600"
                      : "border-gray-300"
                  }`}
                >
                  {paymentMethod === "cod" && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  )}
                </span>
              </div>
              <p className="text-xs text-gray-600 font-medium">
                Pay cash directly to the runner when delivered to your dorm.
              </p>
            </button>

            {/* Mobile / Bank Transfer option */}
            <button
              type="button"
              onClick={() => setPaymentMethod("online")}
              aria-pressed={paymentMethod === "online"}
              disabled={loading}
              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex flex-col justify-between ${
                paymentMethod === "online"
                  ? "border-amber-500 bg-amber-50/50 shadow-sm ring-2 ring-amber-500/20"
                  : "border-gray-200 bg-white hover:border-gray-300"
              }`}
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="flex items-center gap-2 font-black text-gray-950 text-sm">
                  <Smartphone className="w-4 h-4 text-amber-600 shrink-0" />
                  Telebirr / CBE
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    paymentMethod === "online"
                      ? "border-amber-600 bg-amber-600"
                      : "border-gray-300"
                  }`}
                >
                  {paymentMethod === "online" && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  )}
                </span>
              </div>
              <p className="text-xs text-gray-600 font-medium">
                Pay via Telebirr/CBE & upload screenshot on tracking page.
              </p>
            </button>
          </div>

          {/* Payment Method Helper Tip */}
          {paymentMethod === "cod" ? (
            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-center gap-2.5 text-xs text-emerald-950 font-semibold">
              <Banknote className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Pay{" "}
                <strong className="font-extrabold text-emerald-900">
                  {orderTotal} Birr
                </strong>{" "}
                in cash when your order arrives at your dorm.
              </span>
            </div>
          ) : (
            <p className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-950">
              Complete your payment on the tracking page after placing your order.
            </p>
          )}
        </div>

        {/* Grand Total */}
        <div className="flex items-center justify-between pt-2 border-t-2 border-gray-100">
          <span className="font-bold text-sm text-gray-700">Total to Pay</span>
          <span className="text-2xl sm:text-3xl font-black text-amber-950">
            {orderTotal} Birr
          </span>
        </div>

        {/* Action Buttons */}
        <div
          className={`order-review-actions flex flex-col sm:flex-row gap-3 pt-2 ${isUserAdmin ? "order-staff-actions" : ""}`}
        >
          <button
            type="button"
            onClick={handleBack}
            disabled={Boolean(submittingAction)}
            className="w-full sm:flex-1 min-h-[50px] py-3.5 px-4 rounded-2xl bg-white hover:bg-gray-100 active:bg-gray-200 text-gray-900 border-2 border-gray-200 font-extrabold text-sm transition cursor-pointer active:scale-98 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <ArrowLeft className="w-4 h-4 text-gray-700" />
            <span>Back to Edit</span>
          </button>

          {isUserAdmin ? (
            <>
              <button
                type="button"
                onClick={() => handleConfirmOrder({ autoSendSms: true })}
                disabled={Boolean(submittingAction)}
                className="w-full sm:flex-1 min-h-[50px] py-3.5 px-4 rounded-2xl bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:bg-blue-800 text-white font-extrabold text-sm shadow-md shadow-blue-200 transition cursor-pointer flex items-center justify-center gap-2 active:scale-98 disabled:opacity-60"
              >
                {submittingAction === "sms" ? (
                  <span>Placing & Opening SMS...</span>
                ) : (
                  <>
                    <FaPaperPlaneIcon className="text-xs" />
                    <span>Confirm & Send SMS</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleConfirmOrder({ autoSendSms: false })}
                disabled={Boolean(submittingAction)}
                className="w-full sm:flex-1 min-h-[50px] py-3.5 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white font-extrabold text-sm shadow-md shadow-amber-200/60 transition cursor-pointer flex items-center justify-center gap-1.5 active:scale-98 disabled:opacity-60"
              >
                {submittingAction === "only" ? (
                  <span>Placing Order...</span>
                ) : (
                  <>
                    <span>Confirm Order Only</span>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleConfirmOrder({ autoSendSms: false })}
              disabled={Boolean(submittingAction)}
              className="w-full sm:flex-1 min-h-[50px] py-3.5 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white font-extrabold text-sm shadow-md shadow-amber-200/60 transition cursor-pointer flex items-center justify-center gap-1.5 active:scale-98 disabled:opacity-60"
            >
              {submittingAction === "only" ? (
                <span>Placing Order...</span>
              ) : (
                <>
                  <span>
                    {editMode ? "Save changes" : "Place order"} · {orderTotal}{" "}
                    Birr
                  </span>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
