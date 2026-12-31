import { ArrowRight } from "lucide-react";
export default function OrderActionBar({
  totalItemsCount,
  orderTotal,
  items,
  FOOD_TYPE_LABELS,
}) {
  return (
    <>
      {/* Floating Checkout Bar (Mobile: Stacked on top of mobile nav, Desktop: Clean card) */}
      <div
        className="order-build-actions fixed inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] px-4 py-3 sm:static sm:inset-auto sm:z-auto sm:bg-white sm:backdrop-blur-none sm:rounded-3xl sm:border sm:border-gray-150 sm:shadow-xs sm:p-5 sm:mt-6 transition-all"
        style={{
          bottom: "calc(3.625rem + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-gray-500 block">
                Total
              </span>
              <span className="text-[10px] sm:text-[11px] font-semibold text-gray-700 bg-gray-100 px-2 py-0.5 rounded-full inline-flex items-center">
                {totalItemsCount} {totalItemsCount === 1 ? "unit" : "units"}
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-gray-900 leading-none mt-1">
              {orderTotal}{" "}
              <span className="text-xs sm:text-sm text-gray-500 font-bold">
                Birr
              </span>
            </div>
            {/* Real-time Cart Items Summary */}
            {items.length > 0 && (
              <p className="text-[11px] text-gray-500 font-medium truncate max-w-[190px] sm:max-w-xs mt-0.5">
                {items
                  .map(
                    (it) => `${it.quantity}× ${FOOD_TYPE_LABELS[it.foodType]}`,
                  )
                  .join(", ")}
              </p>
            )}
          </div>

          <button
            type="submit"
            data-order-guide="review"
            disabled={items.length === 0}
            className="min-h-[46px] sm:min-h-[48px] py-2.5 sm:py-3 px-5 sm:px-7 rounded-2xl bg-amber-500 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm sm:text-base shadow-md shadow-amber-300/60 transition active:scale-98 flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <span className="text-center">Review order <span className="block text-xs font-semibold">{orderTotal} Birr</span></span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    </>
  );
}
