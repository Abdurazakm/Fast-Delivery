import { Link } from "react-router-dom";
import { Sparkles, User, Phone, MapPin, Pencil } from "lucide-react";

export default function DeliveryDetails({
  hasPrefilledDelivery,
  isEditingDelivery,
  isUserAdmin,
  customer,
  user,
  setIsEditingDelivery,
  DEFAULT_CUSTOMER_NAME,
  handleCustomerChange,
  fieldErrors,
  setCustomer,
  setFieldErrors,
}) {
  return (
    <>
      {/* SECTION 2: DELIVERY DESTINATION */}
      <div className="order-delivery space-y-3 pt-3 border-t border-gray-200/80">
        <div className="px-1 flex items-center justify-between">
          <h2 data-order-guide="delivery" className="font-extrabold text-base text-gray-950 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-amber-600" />
            <span>Delivery Destination</span>
          </h2>
          {hasPrefilledDelivery && !isEditingDelivery && (
            <span className="text-xs font-semibold text-gray-500">
              AASTU Campus
            </span>
          )}
        </div>

        {/* Delivery Destination Card (Smart Collapsed vs Expanded) */}
        {hasPrefilledDelivery && !isEditingDelivery ? (
          <div className="space-y-2">
            <div className="bg-white rounded-3xl p-4 sm:p-5 border border-gray-100 shadow-sm flex items-center justify-between gap-3 group transition-all hover:border-amber-300">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 shadow-xs">
                  <MapPin className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-600 break-words min-w-0">
                      {customer.customerName} • {customer.phone}
                    </span>
                  </div>
                  <p className="font-extrabold text-sm sm:text-base text-gray-950 break-words">
                    {customer.location}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsEditingDelivery(true)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-800 active:bg-gray-200 text-gray-800 text-xs font-extrabold transition flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 shadow-xs"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Change</span>
              </button>
            </div>

            {!user && (
              <div className="flex items-center justify-between px-2 text-xs">
                <span className="flex items-center gap-1 text-gray-500 text-[11px]">
                  <Sparkles className="w-3 h-3 text-amber-600 shrink-0" />
                  Saved on this device
                </span>
                <Link
                  to="/login?redirect=/order"
                  className="text-amber-700 hover:text-amber-800 font-bold hover:underline text-[11px]"
                >
                  Have an account? Log in →
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-gray-100 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-amber-600" />
                <h2 className="font-extrabold text-base text-gray-950">
                  {isUserAdmin
                    ? "Customer Delivery Details"
                    : "Delivery Details"}
                </h2>
                {isUserAdmin && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-700">
                    Admin Mode
                  </span>
                )}
              </div>
              {hasPrefilledDelivery && (
                <button
                  type="button"
                  onClick={() => setIsEditingDelivery(false)}
                  className="text-xs font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-3 py-1 rounded-xl border border-amber-200 transition cursor-pointer"
                >
                  Done
                </button>
              )}
            </div>
            <div className="space-y-3.5">
              {/* Name Input */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="customer-name"
                    className="block text-xs sm:text-sm font-extrabold text-gray-800"
                  >
                    {isUserAdmin ? "Customer Name" : "Your Name"}
                  </label>
                  {isUserAdmin && (
                    <span className="text-[11px] font-bold text-gray-500">
                      Default:{" "}
                      <span className="text-blue-700 font-extrabold">
                        {DEFAULT_CUSTOMER_NAME}
                      </span>
                    </span>
                  )}
                </div>
                <div className="relative">
                  <User className="w-5 h-5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    name="customerName"
                    id="customer-name"
                    autoComplete="name"
                    aria-invalid={Boolean(fieldErrors.customerName)}
                    aria-describedby={
                      fieldErrors.customerName
                        ? "customer-name-error"
                        : undefined
                    }
                    placeholder={
                      isUserAdmin
                        ? `Default: "${DEFAULT_CUSTOMER_NAME}" (or custom name)`
                        : "e.g. Dawit Kebede"
                    }
                    value={customer.customerName}
                    onChange={handleCustomerChange}
                    className={`w-full pl-11 pr-4 py-3 min-h-[48px] rounded-xl border-2 text-base sm:text-sm font-semibold text-gray-950 bg-white placeholder:text-gray-400 focus:outline-none focus:ring-2 transition ${
                      fieldErrors.customerName
                        ? "border-rose-400 focus:ring-rose-400 focus:border-rose-400 bg-rose-50/20"
                        : "border-gray-200 focus:ring-amber-400 focus:border-amber-400"
                    }`}
                    required={!isUserAdmin}
                  />
                  {fieldErrors.customerName && (
                    <p
                      id="customer-name-error"
                      className="text-sm text-rose-700 mt-2"
                      role="alert"
                    >
                      Enter your name.
                    </p>
                  )}
                </div>
                {isUserAdmin && (
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    <span className="text-[11px] text-gray-500 font-medium">
                      Quick Presets:
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomer((prev) => ({
                          ...prev,
                          customerName: DEFAULT_CUSTOMER_NAME,
                        }));
                        if (fieldErrors.customerName)
                          setFieldErrors((prev) => ({
                            ...prev,
                            customerName: false,
                          }));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition border cursor-pointer active:scale-95 ${
                        customer.customerName === DEFAULT_CUSTOMER_NAME
                          ? "bg-blue-100 border-blue-300 text-blue-900 shadow-2xs"
                          : "bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700"
                      }`}
                    >
                      👤 {DEFAULT_CUSTOMER_NAME}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomer((prev) => ({
                          ...prev,
                          customerName: "Customer",
                        }));
                        if (fieldErrors.customerName)
                          setFieldErrors((prev) => ({
                            ...prev,
                            customerName: false,
                          }));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition border cursor-pointer active:scale-95 ${
                        customer.customerName === "Customer"
                          ? "bg-blue-100 border-blue-300 text-blue-900 shadow-2xs"
                          : "bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700"
                      }`}
                    >
                      👤 Customer
                    </button>
                    {customer.customerName && (
                      <button
                        type="button"
                        onClick={() =>
                          setCustomer((prev) => ({ ...prev, customerName: "" }))
                        }
                        className="px-2 py-1 rounded-lg text-xs font-semibold text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Phone Input */}
              <div>
                <label
                  htmlFor="customer-phone"
                  className="block text-xs sm:text-sm font-extrabold text-gray-800 mb-1.5"
                >
                  {isUserAdmin ? "Customer Phone Number" : "Phone Number"}
                </label>
                <div className="relative">
                  <Phone className="w-5 h-5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    name="phone"
                    id="customer-phone"
                    autoComplete="tel"
                    aria-invalid={Boolean(fieldErrors.phone)}
                    aria-describedby={
                      fieldErrors.phone ? "customer-phone-error" : undefined
                    }
                    placeholder={
                      isUserAdmin
                        ? "09... or 07... (Customer's active phone)"
                        : "0911 234 567"
                    }
                    value={customer.phone}
                    onChange={handleCustomerChange}
                    className={`w-full pl-11 pr-4 py-3 min-h-[48px] rounded-xl border-2 text-base sm:text-sm font-semibold text-gray-950 bg-white placeholder:text-gray-400 focus:outline-none focus:ring-2 transition ${
                      fieldErrors.phone
                        ? "border-rose-400 focus:ring-rose-400 focus:border-rose-400 bg-rose-50/20"
                        : "border-gray-200 focus:ring-amber-400 focus:border-amber-400"
                    }`}
                    required
                  />
                  {fieldErrors.phone && (
                    <p
                      id="customer-phone-error"
                      className="text-sm text-rose-700 mt-2"
                      role="alert"
                    >
                      Enter a valid phone number.
                    </p>
                  )}
                </div>
              </div>

              {/* Location Input with Datalist */}
              <div>
                <label
                  htmlFor="customer-location"
                  className="block text-xs sm:text-sm font-extrabold text-gray-800 mb-1.5"
                >
                  {isUserAdmin
                    ? "Customer Dorm Block & Room"
                    : "AASTU Dorm Block & Room"}
                </label>
                <div className="relative">
                  <MapPin className="w-5 h-5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    list="blockOptions"
                    type="text"
                    name="location"
                    id="customer-location"
                    autoComplete="street-address"
                    aria-invalid={Boolean(fieldErrors.location)}
                    aria-describedby={
                      fieldErrors.location
                        ? "customer-location-error"
                        : undefined
                    }
                    placeholder={
                      isUserAdmin
                        ? "e.g. Block 14, Room 204"
                        : "e.g. Block 14, Room 204"
                    }
                    value={customer.location}
                    onChange={handleCustomerChange}
                    className={`w-full pl-11 pr-4 py-3 min-h-[48px] rounded-xl border-2 text-base sm:text-sm font-semibold text-gray-950 bg-white placeholder:text-gray-400 focus:outline-none focus:ring-2 transition ${
                      fieldErrors.location
                        ? "border-rose-400 focus:ring-rose-400 focus:border-rose-400 bg-rose-50/20"
                        : "border-gray-200 focus:ring-amber-400 focus:border-amber-400"
                    }`}
                    required
                  />
                  {fieldErrors.location && (
                    <p
                      id="customer-location-error"
                      className="text-sm text-rose-700 mt-2"
                      role="alert"
                    >
                      Enter your delivery block or location.
                    </p>
                  )}
                  <datalist id="blockOptions">
                    {Array.from({ length: 28 }, (_, i) => (
                      <option key={i + 1} value={`Block ${i + 1}`} />
                    ))}
                  </datalist>
                </div>
              </div>

              {!user && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pt-1.5 border-t border-gray-100 text-xs">
                  <span className="flex items-center gap-1 text-amber-700 font-semibold text-[11px]">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    We'll remember your name & dorm on this device!
                  </span>
                  <Link
                    to="/login?redirect=/order"
                    className="text-amber-800 font-bold hover:underline text-[11px]"
                  >
                    Have an account? Log in →
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
