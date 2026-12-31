import { describeOptions, isSandwich } from "../../../utils/orderItems";

/**
 * Everything that can go in an Ertib or Wrap. `key` is the CSS class with the
 * topping's own colour, used on every screen.
 */
export const TOPPINGS = [
  { key: "is-spice", field: "spices", label: "Spice" },
  { key: "is-ketchup", field: "ketchup", label: "Ketchup" },
  {
    key: "is-extra-ketchup",
    field: "extraKetchup",
    label: "Extra ketchup",
    priceKey: "extraKetchupPrice",
  },
  {
    key: "is-felafil",
    field: "doubleFelafil",
    label: "Double felafil",
    priceKey: "doubleFelafilPrice",
  },
];

/** The ones with a price are extras: off unless chosen. The others are on. */
export const hasTopping = (item, { field, priceKey }) =>
  priceKey ? Boolean(item[field]) : item[field] !== false;

export function toggleTopping(item, topping) {
  const isOn = !hasTopping(item, topping);
  const next = { ...item, [topping.field]: isOn };
  // Extra ketchup without ketchup makes no sense, so they move together.
  if (topping.field === "ketchup" && !isOn) next.extraKetchup = false;
  if (topping.field === "extraKetchup" && isOn) next.ketchup = true;
  return next;
}

export const isSpecial = (item) => item.ertibType === "special";

export const getSizeName = (item) => (isSpecial(item) ? "Special" : "Normal");

/** What a Special has that a Normal does not. */
export const SPECIAL_EXTRA = "1 egg";

/** What is in an item, as short coloured tags, and "No spice" without spice. */
export function getOptionTags(item) {
  if (!isSandwich(item.foodType)) {
    return [{ key: "", label: describeOptions(item) }];
  }
  const toppings = TOPPINGS.filter(
    (topping) =>
      (hasTopping(item, topping) || !topping.priceKey) &&
      !(topping.field === "ketchup" && item.extraKetchup),
  ).map((topping) =>
    hasTopping(item, topping)
      ? topping
      : { key: "", label: `No ${topping.label.toLowerCase()}` },
  );
  return isSpecial(item)
    ? [{ key: "", label: SPECIAL_EXTRA }, ...toppings]
    : toppings;
}
