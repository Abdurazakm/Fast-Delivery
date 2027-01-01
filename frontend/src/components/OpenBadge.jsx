/** Open until when, or why not. */
export default function OpenBadge({ isOpen, until, reason }) {
  return (
    <p className={`ui-badge min-h-9 px-4 text-sm ${isOpen ? "is-good" : "is-bad"}`}>
      <i className="w-2.5 h-2.5 shrink-0 rounded-full bg-current" />
      {isOpen ? `Open • Order before ${until || "6:00 PM"}` : reason}
    </p>
  );
}
