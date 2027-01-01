import { useEffect, useRef, useState } from "react";
import {
  FoodScreen,
  ItemScreen,
} from "./FoodScreens";
import {
  BlockScreen,
  NameScreen,
  PhoneScreen,
  PlaceScreen,
} from "./DetailsScreens";
import BasketScreen from "./BasketScreen";
import PhoneHasOrderDialog from "./PhoneHasOrderDialog";
import { useStepHistory } from "./useStepHistory";
import {
  addToItems,
  buildDefaultItem,
  replaceItem,
} from "../../../utils/orderItems";
import { formatPhone, isValidPhone } from "../../../utils/customerDetails";
import "./wizard.css";

const FOOD = { screen: "food" };
const BLOCK = { screen: "block" };
const PHONE = { screen: "phone" };
const NAME = { screen: "name" };
const BASKET = { screen: "basket" };

/** The question about a food. `index` and `item` are the row being changed. */
const askAbout = (foodType, index, item = buildDefaultItem(foodType)) => ({
  screen: "item",
  foodType,
  index,
  item,
});

/** The next thing we still need, or the order itself. */
function getBasketSteps(details) {
  if (!details.location?.trim()) return [FOOD, BLOCK];
  return isValidPhone(details.phone) ? [FOOD, BASKET] : [FOOD, PHONE];
}

/**
 * The order page: tap a food, tap Add, tap Order. Block and phone are asked
 * only while they are missing. Staff take a customer's order in the same steps,
 * with a name if they want one.
 */
export default function OrderWizard({
  items,
  setItems,
  customer,
  onCustomerChange,
  paymentMethod,
  setPaymentMethod,
  pricing,
  itemAvailability,
  usualItems,
  onUsual,
  firstFood, // the food whose photo was tapped on another page
  opensBasket, // "Order again": the food is already chosen
  editCode,
  arrival, // when the food comes, such as "7:00 – 8:00 PM"
  addsBasket, // the food just picked is being added to the order in editCode
  isStaff, // ordering for a customer
  isSending,
  onSend,
  message,
  setMessage,
  phoneHasOrder,
  onClosePhoneHasOrder,
  children,
}) {
  const isAvailable = (foodType) => itemAvailability[foodType] !== false;
  const canOpenFirstFood = firstFood && isAvailable(firstFood);

  const [steps, showSteps] = useStepHistory(
    () => {
      if (editCode) return [FOOD, BASKET];
      if (opensBasket && items.length > 0) return getBasketSteps(customer);
      return canOpenFirstFood ? [FOOD, askAbout(firstFood)] : [FOOD];
    },
    editCode
      ? `/order?${addsBasket ? "add=basket&" : ""}edit=${encodeURIComponent(editCode)}`
      : "/order",
  );
  const step = steps[steps.length - 1];
  const root = useRef(null);
  const shownStep = useRef(null);

  const open = (next) => {
    setMessage("");
    showSteps([...steps, next]);
  };
  const back = () => showSteps(steps.slice(0, -1));

  const openBasket = (details = customer) => {
    setMessage("");
    const next = getBasketSteps(details);
    // After picking a block, Back returns to the blocks.
    const pickedBlock = step.screen === "block" || step.screen === "place";
    showSteps(
      pickedBlock && next[1] === PHONE ? [FOOD, BLOCK, PHONE] : next,
    );
  };

  const finishItem = (item) => {
    const { index } = step;
    setItems((rows) =>
      index === undefined
        ? addToItems(rows, item)
        : replaceItem(rows, index, item),
    );
    openBasket();
  };

  const setQuantity = (index, quantity) => {
    const next =
      quantity < 1
        ? items.filter((_, i) => i !== index)
        : items.map((item, i) => (i === index ? { ...item, quantity } : item));
    setItems(next);
    if (next.length === 0) showSteps([FOOD]);
  };

  const removeSoldOut = () => {
    const next = items.filter((item) => isAvailable(item.foodType));
    setItems(next);
    if (next.length === 0) showSteps([FOOD]);
  };

  const saveDetails = (details) => {
    onCustomerChange(details);
    openBasket({ ...customer, ...details });
  };

  const [isFirstFoodSoldOut] = useState(Boolean(firstFood) && !canOpenFirstFood);
  useEffect(() => {
    if (isFirstFoodSoldOut) setMessage("That food is sold out today.");
  }, [isFirstFoodSoldOut, setMessage]);

  // Start each screen at the top, and tell screen readers what it asks.
  const stepName = [step.screen, step.foodType, step.index].join();
  useEffect(() => {
    const isFirst = shownStep.current === null;
    if (shownStep.current === stepName) return;
    shownStep.current = stepName;
    if (isFirst) return;
    window.scrollTo(0, 0);
    const target =
      root.current?.querySelector("[data-first-focus]") ||
      root.current?.querySelector("h1");
    target?.focus({ preventScroll: true });
  }, [stepName]);

  const shared = {
    pricing,
    isStaff,
    frame: {
      onBack: steps.length > 1 ? back : undefined,
      message,
      onCloseMessage: () => setMessage(""),
    },
  };

  const screens = {
    food: () => (
      <FoodScreen
        {...shared}
        items={items}
        isAvailable={isAvailable}
        usualItems={usualItems}
        onUsual={() => openBasket(onUsual())}
        onOpen={(foodType) => open(askAbout(foodType))}
        onBasket={() => openBasket()}
      />
    ),
    item: () => (
      <ItemScreen
        {...shared}
        item={step.item}
        isChange={step.index !== undefined}
        onChange={(item) => showSteps([...steps.slice(0, -1), { ...step, item }])}
        onDone={() => finishItem(step.item)}
      />
    ),
    block: () => (
      <BlockScreen
        {...shared}
        location={customer.location}
        onPick={(location) => saveDetails({ location })}
        onOther={() => open({ screen: "place" })}
      />
    ),
    place: () => (
      <PlaceScreen
        {...shared}
        location={customer.location}
        onSave={(location) => saveDetails({ location })}
      />
    ),
    phone: () => (
      <PhoneScreen
        {...shared}
        phone={customer.phone}
        onSave={(phone) => saveDetails({ phone })}
      />
    ),
    name: () => (
      <NameScreen
        {...shared}
        name={customer.customerName}
        onSave={(customerName) => saveDetails({ customerName })}
      />
    ),
    basket: () => (
      <BasketScreen
        {...shared}
        items={items}
        isAvailable={isAvailable}
        customer={customer}
        paymentMethod={paymentMethod}
        isEditing={Boolean(editCode)}
        arrival={arrival}
        addsBasket={addsBasket}
        isSending={isSending}
        onChange={(index) => open(askAbout(items[index].foodType, index, items[index]))}
        onQuantity={setQuantity}
        onAdd={() => showSteps([FOOD])}
        onRemoveSoldOut={removeSoldOut}
        onPlace={() => open(BLOCK)}
        onPhone={() => open(PHONE)}
        onName={() => open(NAME)}
        onPayment={setPaymentMethod}
        onSend={onSend}
      />
    ),
  };

  // On phones the bottom menu is there only until the first food is chosen.
  const isFood = step.screen === "food";
  const isOrdering = !isFood || items.length > 0;

  return (
    <div
      className={`order-wizard ${isFood ? "" : "is-focused"} ${isOrdering ? "is-ordering" : ""}`}
      ref={root}
      key={stepName}
    >
      {screens[step.screen]()}
      {phoneHasOrder && (
        <PhoneHasOrderDialog
          phone={formatPhone(customer.phone)}
          onChangePhone={() => {
            onClosePhoneHasOrder();
            open(PHONE);
          }}
          onClose={onClosePhoneHasOrder}
        />
      )}
      {children}
    </div>
  );
}
