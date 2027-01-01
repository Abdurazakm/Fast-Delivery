import "./openCard.css";

/** The top of a page with food: its title, and until when people can order. */
export default function OpenCard({ status, title, text }) {
  const { isKnown, isOpen, until, minutesLeft } = status;
  const tone = !isOpen ? "is-bad" : minutesLeft ? "is-wait" : "is-good";

  return (
    <header className="ui-card open-card">
      <h1>
        {title}
        {text && <small>{text}</small>}
      </h1>
      <p className="open-card-status" aria-busy={!isKnown}>
        {isKnown && (
          <>
            <b className={tone}>
              {!isOpen
                ? status.title
                : minutesLeft
                  ? `${minutesLeft} min left`
                  : "Open"}
            </b>
            {isOpen && until && (
              <span>
                Order before <strong>{until}</strong>
              </span>
            )}
            {!isOpen && status.text && <span>{status.text}</span>}
          </>
        )}
      </p>
    </header>
  );
}
