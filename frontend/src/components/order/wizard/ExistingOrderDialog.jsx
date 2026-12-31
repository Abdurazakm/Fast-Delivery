import WizardDialog from "./WizardDialog";

/** One phone number has one open order, so new food goes into that order. */
export default function ExistingOrderDialog({ code, onAdd, onView, onClose }) {
  return (
    <WizardDialog title="You already have an order" onClose={onClose}>
      <p>Order {code} is not delivered yet.</p>
      <button type="button" className="ow-main-button" onClick={onAdd}>
        Add this food to it
      </button>
      <button type="button" className="ow-second-button" onClick={onView}>
        See that order
      </button>
    </WizardDialog>
  );
}
