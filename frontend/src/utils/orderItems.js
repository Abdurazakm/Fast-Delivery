// Everything the order screens share about the food itself: names, options,
// prices and photos.
export const DEFAULT_CUSTOMER_NAME = "AASTU Student";
export const FETIRA_DEFAULT_EGGS = 2;

export const FOOD_TYPE_LABELS = {
  ertib: "Ertib",
  wrap: "Wrap",
  fetira: "Fetira",
  donut: "Donut",
  sambusa: "Sambusa",
  boiled_egg: "Boiled Egg",
};
export const FOOD_TYPES = Object.keys(FOOD_TYPE_LABELS);

export const DEFAULT_ITEM_AVAILABILITY = Object.fromEntries(
  FOOD_TYPES.map((foodType) => [foodType, true]),
);

/** Ertib and Wrap share the same options. */
export const isSandwich = (foodType) =>
  foodType === "ertib" || foodType === "wrap";

/** Sambusa and egg have no options, only a quantity. */
export const isPlainFood = (foodType) =>
  foodType === "sambusa" || foodType === "boiled_egg";

export function buildDefaultItem(foodType = "ertib") {
  if (isPlainFood(foodType)) return { foodType, quantity: 1 };

  if (foodType === "fetira") {
    return {
      foodType: "fetira",
      quantity: 1,
      defaultEggs: FETIRA_DEFAULT_EGGS,
      extraEggs: 0,
    };
  }

  if (foodType === "donut") {
    return { foodType: "donut", quantity: 1, donutPairsPerPackage: 1 };
  }

  return {
    foodType: foodType === "wrap" ? "wrap" : "ertib",
    ertibType: "normal",
    Felafil: true,
    ketchup: true,
    spices: true,
    extraKetchup: false,
    doubleFelafil: false,
    quantity: 1,
  };
}

/** The food and its options from an order, without that order's prices. */
export function toItem(item) {
  const foodType = item.foodType || "ertib";
  return {
    foodType,
    ertibType: item.ertibType || "normal",
    Felafil: item.Felafil !== false,
    ketchup: item.ketchup !== false,
    spices: item.spices !== false,
    extraKetchup: Boolean(item.extraKetchup),
    doubleFelafil: Boolean(item.doubleFelafil),
    quantity: Number(item.quantity) || 1,
    ...(foodType === "fetira" && {
      defaultEggs: FETIRA_DEFAULT_EGGS, // older orders may still say 3
      extraEggs: Number(item.extraEggs) || 0,
    }),
    ...(foodType === "donut" && {
      donutPairsPerPackage: Number(item.donutPairsPerPackage) || 1,
    }),
  };
}

export function areItemsSameSpec(a, b) {
  if (!a || !b) return false;
  if (a.foodType !== b.foodType) return false;

  if (isSandwich(a.foodType)) {
    return (
      (a.ertibType || "normal") === (b.ertibType || "normal") &&
      (a.Felafil !== false) === (b.Felafil !== false) &&
      (a.ketchup !== false) === (b.ketchup !== false) &&
      (a.spices !== false) === (b.spices !== false) &&
      Boolean(a.extraKetchup) === Boolean(b.extraKetchup) &&
      Boolean(a.doubleFelafil) === Boolean(b.doubleFelafil)
    );
  }

  if (a.foodType === "fetira") {
    return (Number(a.extraEggs) || 0) === (Number(b.extraEggs) || 0);
  }

  if (a.foodType === "donut") {
    return (
      (Number(a.donutPairsPerPackage) || 1) ===
      (Number(b.donutPairsPerPackage) || 1)
    );
  }

  return true;
}

function getDonutPackageUnitPrice(item, pricing) {
  const pairs = Number(item?.donutPairsPerPackage) || 1;
  const perPairRate =
    Number(pricing.donut1PairPackagePrice) ||
    (Number(pricing.donut2PairPackagePrice) || 0) / 2;
  if (pairs === 1) return perPairRate;
  if (pairs === 2) return Number(pricing.donut2PairPackagePrice) || 0;
  if (pairs === 4) return Number(pricing.donut4PairPackagePrice) || 0;
  if (pairs === 6) return Number(pricing.donut6PairPackagePrice) || 0;
  return Math.max(0, pairs * perPairRate);
}

export function getItemUnitPrice(item, pricing) {
  if (!item || !pricing) return 0;

  if (item.foodType === "sambusa") return Number(pricing.sambusaPrice) || 0;
  if (item.foodType === "boiled_egg") return Number(pricing.boiledEggPrice) || 0;
  if (item.foodType === "donut") return getDonutPackageUnitPrice(item, pricing);

  if (item.foodType === "fetira") {
    const extraEggs = Math.max(0, Number(item.extraEggs) || 0);
    return (
      (Number(pricing.fetiraBasePrice) || 0) +
      extraEggs * (Number(pricing.fetiraExtraEggPrice) || 0)
    );
  }

  const prefix = item.foodType === "wrap" ? "wrap" : "ertib";
  const size = item.ertibType === "special" ? "Special" : "Normal";
  let price = Number(pricing[`${prefix}${size}Price`]) || 0;
  if (item.extraKetchup) price += Number(pricing.extraKetchupPrice) || 0;
  if (item.doubleFelafil) price += Number(pricing.doubleFelafilPrice) || 0;
  return price;
}

export const getLineTotal = (item, pricing) =>
  getItemUnitPrice(item, pricing) * (Number(item.quantity) || 1);

/** How many are in the basket, of one food or of everything. */
export const getCount = (items, foodType) =>
  items
    .filter((item) => !foodType || item.foodType === foodType)
    .reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);

export const getItemsTotal = (items, pricing) =>
  items.reduce((sum, item) => sum + getLineTotal(item, pricing), 0);

/** "Normal Ertib", "Special Wrap" or "Donut". */
export function getItemName({ foodType, ertibType }) {
  const name = FOOD_TYPE_LABELS[foodType] || "Ertib";
  if (!isSandwich(foodType)) return name;
  return `${ertibType === "special" ? "Special" : "Normal"} ${name}`;
}

/** Short words for the options, such as "Special, no spice". */
export function describeOptions(item) {
  if (item.foodType === "fetira") {
    return `${FETIRA_DEFAULT_EGGS + (Number(item.extraEggs) || 0)} eggs`;
  }
  if (item.foodType === "donut") {
    return `${(Number(item.donutPairsPerPackage) || 1) * 2} in a pack`;
  }
  if (!isSandwich(item.foodType)) return "";

  return [
    item.ertibType === "special" ? "Special" : "Normal",
    item.Felafil === false && "no felafil",
    item.spices === false && "no spice",
    item.ketchup === false && "no ketchup",
    item.extraKetchup && "extra ketchup",
    item.doubleFelafil && "double felafil",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Adds an item, joining it to a row that is already the same. */
export function addToItems(items, item, position = items.length) {
  const match = items.findIndex((row) => areItemsSameSpec(row, item));
  if (match === -1) {
    return [...items.slice(0, position), { ...item }, ...items.slice(position)];
  }
  return items.map((row, index) =>
    index === match
      ? {
          ...row,
          quantity: (Number(row.quantity) || 1) + (Number(item.quantity) || 1),
        }
      : row,
  );
}

/** Changes a whole row, joining it to another row if they become the same. */
export function replaceItem(items, index, item) {
  return addToItems(
    items.filter((_, i) => i !== index),
    item,
    index,
  );
}
