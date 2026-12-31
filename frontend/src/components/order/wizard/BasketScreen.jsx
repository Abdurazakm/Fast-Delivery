import {
  Banknote,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Smartphone,
} from "lucide-react";
import OptionTags from "./OptionTags";
import Stepper from "./Stepper";
import WizardScreen from "./WizardScreen";
import { getSizeName } from "./choices";
import {
  describeOptions,
  FOOD_TYPE_LABELS,
  getItemsTotal,
  getLineTotal,
  isPlainFood,
  isSandwich,
} from "../../../utils/orderItems";
import { itemPhoto } from "../../../utils/foodPhotos";
import { formatPhone } from "../../../utils/customerDetails";

function BasketRow({ item, pricing, soldOut, onChange, onQuantity }) {
  const name = FOOD_TYPE_LABELS[item.foodType];
  const quantity = Number(item.quantity) || 1;
  const options = describeOptions(item);

  return (
    <li className={`ow-row ${soldOut ? "is-sold-out" : ""}`}>
      <button
        type="button"
        className="ow-row-item"
        onClick={onChange}
        disabled={soldOut}
        aria-label={`Change ${name}${options ? `: ${options}` : ""}`}
      >
        <img src={itemPhoto(item)} alt="" width="68" height="68" />
        <span>
          <b>
            {isSandwich(item.foodType) && `${getSizeName(item)} `}
            {name}
          </b>
          <small>
            {getLineTotal(item, pricing)} Birr
            {!soldOut && <Pencil aria-hidden="true" />}
          </small>
          {soldOut ? (
            <em>Sold out</em>
          ) : (
            !isPlainFood(item.foodType) && <OptionTags item={item} />
          )}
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

function Detail({ icon, note, children, onClick }) {
  const Icon = icon;
  return (
    <button type="button" onClick={onClick}>
      <Icon aria-hidden="true" />
      <b>
        {children}
        {note && <small> {note}</small>}
      </b>
      <u>Change</u>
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
  addsBasket,
  isSending,
  onChange,
  onQuantity,
  onAdd,
  onRemoveSoldOut,
  onPlace,
  onPhone,
  onPayment,
  onSend,
  frame,
}) {
  const hasSoldOut = items.some((item) => !isAvailable(item.foodType));
  const total = `${getItemsTotal(items, pricing)} Birr`;

  return (
    <WizardScreen
      {...frame}
      title={isEditing ? "Change your order" : "Your order"}
      bar={
        hasSoldOut ? (
          <button type="button" className="ow-main-button" onClick={onRemoveSoldOut}>
            Remove sold-out food
          </button>
        ) : (
          <button
            type="button"
            className="ow-main-button"
            onClick={onSend}
            disabled={isSending}
          >
            {/* The payment row can be out of sight, so cash is said here too. */}
            {isSending
              ? "Sending…"
              : isEditing
                ? `Save changes · ${total}`
                : `Order · ${total}${paymentMethod === "online" ? "" : " cash"}`}
          </button>
        )
      }
    >
      {addsBasket && (
        <p className="ow-note">Your new food is in. Save to finish.</p>
      )}
      {/* First, so it is seen however much food there is. */}
      <div className="ow-card ow-details">
        <Detail icon={MapPin} note="Delivery included" onClick={onPlace}>
          {customer.location}
        </Detail>
      </div>
      <ul className="ow-card">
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
      <button type="button" className="ow-add" onClick={onAdd}>
        <Plus aria-hidden="true" />
        Add another item
      </button>

      <div className="ow-card ow-details">
        <Detail icon={Phone} onClick={onPhone}>
          {formatPhone(customer.phone)}
        </Detail>
        {paymentMethod === "online" ? (
          <Detail icon={Smartphone} onClick={onPayment}>
            Pay by Telebirr or bank
          </Detail>
        ) : (
          <Detail icon={Banknote} onClick={onPayment}>
            Pay with cash
          </Detail>
        )}
      </div>
    </WizardScreen>
  );
}
