import {
  describeOptions,
  getItemName,
  isSandwich,
} from "../../../utils/orderItems";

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

export const getSizeName = (item) =>
  item.ertibType === "special" ? "Special" : "Normal";

/**
 * What is in an item, as short tags, and "No spice" without spice. "Extra
 * ketchup" says it all, so "Ketchup" is left out beside it.
 */
export function getOptionTags(item) {
  if (!isSandwich(item.foodType)) {
    return [describeOptions(item)];
  }
  return TOPPINGS.filter(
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
}

const joinWords = (words) =>
  [words.slice(0, -1).join(", "), ...words.slice(-1)].filter(Boolean).join(" and ");

/**
 * A food in plain words, in parts: 1 "Normal Ertib" "with felafil and ketchup",
 * and what was left out of it, such as "no spice".
 */
export function describeItem(item) {
  const count = Number(item.quantity) || 1;
  const s = count > 1 ? "s" : "";
  const name = getItemName(item);

  if (item.foodType === "donut") {
    const donuts = (Number(item.donutPairsPerPackage) || 1) * 2;
    return { count, name: `pack${s} of ${donuts} Donuts`, inside: "", without: "" };
  }
  if (!isSandwich(item.foodType)) {
    const options = describeOptions(item);
    return {
      count,
      name,
      inside: options && `with ${options}${s && " each"}`,
      without: "",
    };
  }
  const tags = getOptionTags(item).map((tag) => tag.toLowerCase());
  const isLeftOut = (tag) => tag.startsWith("no ");
  const inside = joinWords(tags.filter((tag) => !isLeftOut(tag)));
  return {
    count,
    name: `${name}${s}`,
    inside: inside && `with ${inside}`,
    without: tags.filter(isLeftOut).join(", "),
  };
}
