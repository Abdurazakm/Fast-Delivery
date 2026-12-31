import { Plus } from "lucide-react";
import { FOOD_TYPE_LABELS } from "../utils/orderItems";
import { itemPhoto } from "../utils/foodPhotos";
import "./foodCard.css";

/** A food photo. The whole card is one button, so there is one way forward. */
export default function FoodCard({
  foodType,
  price,
  soldOut,
  closed, // no + while nobody can order; a tap still says why
  count = 0, // how many are in the basket already
  onOpen,
}) {
  const name = FOOD_TYPE_LABELS[foodType];
  const status = soldOut ? "sold out" : price ? `${price} Birr` : "price loading";

  return (
    <button
      type="button"
      className="food-card"
      onClick={onOpen}
      disabled={soldOut}
      aria-label={`${name}, ${status}${count > 0 ? `, ${count} in your order` : ""}`}
    >
      <span className="food-card-photo">
        <img
          src={itemPhoto({ foodType })}
          alt=""
          width="460"
          height="460"
          decoding="async"
        />
        {count > 0 && <span className="food-card-count">{count}</span>}
      </span>
      <span className="food-card-caption">
        <span className="food-card-name">
          {name}
          {foodType === "wrap" && <small lang="am"> ቂጣ</small>}
          {soldOut ? (
            <span className="food-card-price is-sold-out">Sold out</span>
          ) : price ? (
            <span className="food-card-price">{price} Birr</span>
          ) : (
            <span className="food-card-price is-loading" />
          )}
        </span>
        {!soldOut && !closed && (
          <span className="food-card-plus">
            <Plus />
          </span>
        )}
      </span>
    </button>
  );
}
