import { describeOptions, isSandwich } from "../../../utils/orderItems";

/**
 * Everything that can go in an Ertib or Wrap. An extra `needs` what it is more
 * of: double felafil without felafil makes no sense, so they move together.
 */
export const TOPPINGS = [
  { field: "Felafil", label: "Felafil" },
  { field: "spices", label: "Spice" },
  { field: "ketchup", label: "Ketchup" },
  {
    field: "extraKetchup",
    label: "Extra ketchup",
    needs: "ketchup",
    priceKey: "extraKetchupPrice",
  },
  {
    field: "doubleFelafil",
    label: "Double felafil",
    needs: "Felafil",
    priceKey: "doubleFelafilPrice",
  },
];

/** The ones with a price are extras: off unless chosen. The others are on. */
export const hasTopping = (item, { field, priceKey }) =>
  priceKey ? Boolean(item[field]) : item[field] !== false;

export function toggleTopping(item, topping) {
  const isOn = !hasTopping(item, topping);
  const next = { ...item, [topping.field]: isOn };
  if (isOn && topping.needs) next[topping.needs] = true;
  if (!isOn) {
    for (const extra of TOPPINGS) {
      if (extra.needs === topping.field) next[extra.field] = false;
    }
  }
  return next;
}

export const isSpecial = (item) => item.ertibType === "special";

export const getSizeName = (item) => (isSpecial(item) ? "Special" : "Normal");

/** What a Special has that a Normal does not. */
const SPECIAL_EXTRA = "1 egg";

/**
 * What is in an item, as short tags, and "No spice" without spice. "Extra
 * ketchup" says it all, so "Ketchup" is left out beside it.
 */
export function getOptionTags(item) {
  if (!isSandwich(item.foodType)) {
    return [describeOptions(item)];
  }
  const toppings = TOPPINGS.filter(
    (topping) =>
      (hasTopping(item, topping) || !topping.priceKey) &&
      !TOPPINGS.some(
        (extra) => extra.needs === topping.field && hasTopping(item, extra),
      ),
  ).map((topping) =>
    hasTopping(item, topping)
      ? topping.label
      : `No ${topping.label.toLowerCase()}`,
  );
  return isSpecial(item) ? [SPECIAL_EXTRA, ...toppings] : toppings;
}
