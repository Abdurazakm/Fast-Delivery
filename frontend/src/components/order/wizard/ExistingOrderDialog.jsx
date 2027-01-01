import Dialog from "../../Dialog";

/**
 * One phone number has one open order, so new food goes into that order. Only
 * staff can make a second one, and employees cannot change the first.
 */
export default function ExistingOrderDialog({
  isStaff,
  onAdd,
  onSecondOrder,
  onView,
  onClose,
}) {
  return (
    <Dialog
      title={isStaff ? "This number already has an order" : "You already have an order"}
      onClose={onClose}
    >
      {onAdd && (
        <button type="button" className="ui-main-button" onClick={onAdd}>
          Add this food to it
        </button>
      )}
      {onSecondOrder && (
        <button
          type="button"
          className={onAdd ? "ui-text-button" : "ui-main-button"}
          onClick={onSecondOrder}
        >
          Make a second order
        </button>
      )}
      <button type="button" className="ui-text-button" onClick={onView}>
        See that order
      </button>
    </Dialog>
  );
}
