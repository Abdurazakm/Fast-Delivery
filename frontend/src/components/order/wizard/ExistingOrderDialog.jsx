import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/** One phone number has one open order, so new food goes into that order. */
export default function ExistingOrderDialog({ code, onAdd, onView, onClose }) {
  const dialog = useRef(null);

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="ow-dialog"
      aria-labelledby="existing-order"
      onClose={onClose}
    >
      <button
        type="button"
        className="ow-dialog-close"
        onClick={onClose}
        aria-label="Close"
      >
        <X aria-hidden="true" />
      </button>
      <h2 id="existing-order">You already have an order</h2>
      <p>Order {code} is not delivered yet.</p>
      <button type="button" className="ow-main-button" onClick={onAdd}>
        Add this food to it
      </button>
      <button type="button" className="ow-second-button" onClick={onView}>
        See that order
      </button>
    </dialog>
  );
}
