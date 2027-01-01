export default function OrdersMenuWaitingCard() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="ui-card p-5 space-y-3">
      <h2 className="ui-heading">Loading your menu...</h2>
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          aria-hidden="true"
          className="h-20 rounded-small bg-line motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}
