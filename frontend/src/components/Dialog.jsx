import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

/** A question or a short form above the page. Escape and the cross close it. */
export default function Dialog({ title, isWide, onClose, children }) {
  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`ui-dialog ${isWide ? "is-wide" : ""}`}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <button
        type="button"
        className="ui-dialog-close"
        onClick={onClose}
        aria-label="Close"
      >
        <X aria-hidden="true" />
      </button>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}
