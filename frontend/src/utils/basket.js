import { FOOD_TYPES, toItem } from "./orderItems.js";
import { getOrderItems } from "./orderStatus.js";

// The food a customer picked but has not ordered yet, kept until the tab closes.
const BASKET_KEY = "ertib_basket";

export function readBasket() {
  try {
    const items = JSON.parse(sessionStorage.getItem(BASKET_KEY));
    return Array.isArray(items)
      ? items.filter((item) => FOOD_TYPES.includes(item?.foodType))
      : [];
  } catch {
    return [];
  }
}

export const saveBasket = (items) =>
  sessionStorage.setItem(BASKET_KEY, JSON.stringify(items));

export const clearBasket = () => sessionStorage.removeItem(BASKET_KEY);

/** Puts the food of an older order in the basket. Open `ORDER_AGAIN` next. */
export const refillBasket = (order) =>
  saveBasket(getOrderItems(order).map(toItem));

export const ORDER_AGAIN = "/order?again=1";
