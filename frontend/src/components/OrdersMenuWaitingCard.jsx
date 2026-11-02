export default function OrdersMenuWaitingCard() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="rounded-2xl border border-gray-200 bg-white p-6 space-y-4"
    >
      <h2 className="text-lg font-semibold">Loading your menu...</h2>
      <p className="text-sm text-gray-600">
        Getting the latest available food and prices.
      </p>
      <div aria-hidden="true" className="space-y-3">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="h-20 rounded-xl bg-gray-100 motion-safe:animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}
