import { MapPin, Pencil, Phone, Plus, User } from "lucide-react";
import OptionTags from "./OptionTags";
import Pair from "./Pair";
import Stepper from "./Stepper";
import WizardScreen from "./WizardScreen";
import {
  DEFAULT_CUSTOMER_NAME,
  describeOptions,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getItemName,
  getItemsTotal,
  getLineTotal,
  isPlainFood,
} from "../../../utils/orderItems";
import { itemPhoto } from "../../../utils/foodPhotos";
import { formatPhone } from "../../../utils/customerDetails";

const PAYMENTS = [
  { method: "cod", label: "Cash" },
  { method: "online", label: "Transfer" },
];

/** The pencil that says "tap to change this". Screen readers hear the word. */
function EditIcon() {
  return (
    <i className="ow-edit">
      <Pencil aria-hidden="true" />
      <span className="sr-only">Change</span>
    </i>
  );
}

function BasketRow({ item, pricing, soldOut, onChange, onQuantity }) {
  const name = FOOD_TYPE_LABELS[item.foodType];
  const quantity = Number(item.quantity) || 1;
  const options = describeOptions(item);
  const canChange = !soldOut && !isPlainFood(item.foodType);

  return (
    <li className={`ow-row ${soldOut ? "is-sold-out" : ""}`}>
      <button
        type="button"
        className="ow-row-item"
        onClick={onChange}
        disabled={!canChange}
        aria-label={canChange ? `Change ${name}: ${options}` : undefined}
      >
        <span className="ow-photo">
          <img src={itemPhoto(item)} alt="" width="68" height="68" />
          {canChange && <EditIcon />}
        </span>
        <span>
          <b>
            {getItemName(item)}
          </b>
          <small>{getLineTotal(item, pricing)} Birr</small>
          {soldOut && <em>Sold out</em>}
          {canChange && <OptionTags item={item} />}
        </span>
      </button>
      <Stepper
        name={name}
        count={quantity}
        // Sold-out food can only be taken out.
        min={soldOut ? quantity : 1}
        max={soldOut ? quantity : undefined}
        onChange={onQuantity}
        onRemove={() => onQuantity(0)}
      />
    </li>
  );
}

/** Every food, one tap away. It stays in view, however long the list gets. */
function AddFood({ isAvailable, onAdd }) {
  const foods = FOOD_TYPES.filter(isAvailable);
  if (foods.length === 0) return null;

  return (
    <div className="ui-card ow-add" role="group" aria-label="Add more food">
      <b>
        <Plus aria-hidden="true" />
        Add more food
      </b>
      <div>
        {foods.map((foodType) => (
          <button
            key={foodType}
            type="button"
            onClick={() => onAdd(foodType)}
            aria-label={`Add ${FOOD_TYPE_LABELS[foodType]}`}
          >
            <img src={itemPhoto({ foodType })} alt="" width="52" height="52" />
            {/* "Boiled Egg" is too long for a small phone. */}
            <span>
              {foodType === "boiled_egg" ? "Egg" : FOOD_TYPE_LABELS[foodType]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The food in the order. Each one can be changed, counted or taken out here. */
function ChosenFood({ items, pricing, isAvailable, onChange, onQuantity }) {
  return (
    <ul className="ui-card">
      {items.map((item, index) => (
        <BasketRow
          key={index}
          item={item}
          pricing={pricing}
          soldOut={!isAvailable(item.foodType)}
          onChange={() => onChange(index)}
          onQuantity={(quantity) => onQuantity(index, quantity)}
        />
      ))}
    </ul>
  );
}

function RemoveSoldOut({ onClick }) {
  return (
    <button type="button" className="ui-main-button" onClick={onClick}>
      Remove sold-out food
    </button>
  );
}

/**
 * All the food, before anything about the person is asked. Only those who gave
 * their block and phone before skip it, as the check below has the same food.
 */
export function ChosenScreen({
  items,
  pricing,
  isAvailable,
  onChange,
  onQuantity,
  onAdd,
  onRemoveSoldOut,
  onNext,
  isStaff,
  frame,
}) {
  return (
    <WizardScreen
      {...frame}
      title={isStaff ? "Customer's food" : "Your food"}
      bar={
        items.some((item) => !isAvailable(item.foodType)) ? (
          <RemoveSoldOut onClick={onRemoveSoldOut} />
        ) : (
          <button type="button" className="ui-main-button" onClick={onNext}>
            Next · {getItemsTotal(items, pricing)} Birr
          </button>
        )
      }
    >
      <div className="ow-check">
        <ChosenFood {...{ items, pricing, isAvailable, onChange, onQuantity }} />
        <AddFood isAvailable={isAvailable} onAdd={onAdd} />
      </div>
    </WizardScreen>
  );
}

function Detail({ icon, children, onClick }) {
  const Icon = icon;
  return (
    <button type="button" onClick={onClick}>
      <Icon aria-hidden="true" />
      <b>{children}</b>
      <EditIcon />
    </button>
  );
}

export default function BasketScreen({
  items,
  pricing,
  isAvailable,
  customer,
  paymentMethod,
  isEditing,
  arrival,
  addsBasket,
  isSending,
  onChange,
  onQuantity,
  onAdd,
  onRemoveSoldOut,
  onPlace,
  onPhone,
  onName,
  onPayment,
  onSend,
  isStaff,
  frame,
}) {
  // Staff can change an order whose food sold out after it was ordered.
  const hasSoldOut =
    !(isStaff && isEditing) && items.some((item) => !isAvailable(item.foodType));
  const total = `${getItemsTotal(items, pricing)} Birr`;

  return (
    <WizardScreen
      {...frame}
      // Not "Your order", which sounds as if it has already been sent.
      title={`${isEditing ? "Change" : "Check"} ${isStaff ? "the" : "your"} order`}
      bar={
        hasSoldOut ? (
          <RemoveSoldOut onClick={onRemoveSoldOut} />
        ) : (
          <button
            type="button"
            className="ui-main-button"
            onClick={onSend}
            disabled={isSending}
          >
            {/* The payment can be out of sight, so cash is said here too. */}
            {isSending
              ? "Sending…"
              : isEditing
                ? `Save changes · ${total}`
                : `Order · ${total}${paymentMethod === "online" ? "" : " cash"}`}
          </button>
        )
      }
    >
      <div className="ow-check">
        {addsBasket && (
          <p className="ow-note">Food added. Save to finish.</p>
        )}
        {/* Where it goes and who gets it, first, so a wrong block or number is seen
            however much food there is. */}
        <div className="ui-card ow-details">
          <Detail icon={MapPin} onClick={onPlace}>
            {customer.location}
            {arrival && <em> Arrives {arrival}</em>}
          </Detail>
          <Detail icon={Phone} onClick={onPhone}>
            {formatPhone(customer.phone)}
          </Detail>
          {isStaff && (
            <Detail icon={User} onClick={onName}>
              {customer.customerName || DEFAULT_CUSTOMER_NAME}
            </Detail>
          )}
        </div>
        <ChosenFood {...{ items, pricing, isAvailable, onChange, onQuantity }} />
        <AddFood isAvailable={isAvailable} onAdd={onAdd} />
        {/* Last, right above the button that sends the order. */}
        <Pair
          name={isStaff ? "How will they pay?" : "How will you pay?"}
          answers={PAYMENTS.map(({ method, label }) => ({
            label,
            isChosen: paymentMethod === method,
            onPick: () => onPayment(method),
          }))}
        />
      </div>
    </WizardScreen>
  );
}
