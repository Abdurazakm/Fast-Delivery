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
import BasketScreen, { ChosenScreen } from "./BasketScreen";
import PhoneHasOrderDialog from "./PhoneHasOrderDialog";
import { useStepHistory } from "./useStepHistory";
import { useGoBack } from "../../../utils/useGoBack";
import {
  addToItems,
  areItemsSameSpec,
  buildDefaultItem,
  replaceItem,
} from "../../../utils/orderItems";
import { formatPhone, isValidPhone } from "../../../utils/customerDetails";
import "./wizard.css";

const FOOD = { screen: "food" };
const HOME = [FOOD];
const CHOSEN = { screen: "chosen" };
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
function getNextStep(details) {
  if (!details.location?.trim()) return BLOCK;
  return isValidPhone(details.phone) ? BASKET : PHONE;
}

/** After a food: all the food, with more to add, before any question. */
const getFoodStep = (details) =>
  getNextStep(details) === BASKET ? BASKET : CHOSEN;

/**
 * The order page: tap a food, tap Add, tap Order. Block and phone are asked
 * only while they are missing, and only after all the food. Staff take a customer's order in the same steps,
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

  const [steps, showSteps, finishSteps] = useStepHistory(
    (openBefore) => {
      // After a refresh, or back from another page: what still makes sense.
      const stillOpen = openBefore.filter(({ screen, foodType, index }) => {
        if (screen === "food") return true;
        if (screen !== "item") return items.length > 0;
        return index === undefined
          ? isAvailable(foodType)
          : items[index]?.foodType === foodType;
      });
      if (stillOpen.length > 0) return stillOpen;
      if (editCode) return [BASKET];
      if (opensBasket && items.length > 0) return [getFoodStep(customer)];
      return canOpenFirstFood ? [askAbout(firstFood)] : HOME;
    },
    editCode
      ? `/order?${addsBasket ? "add=basket&" : ""}edit=${encodeURIComponent(editCode)}`
      : "/order",
    HOME,
  );
  const step = steps[steps.length - 1];
  const root = useRef(null);
  const shownStep = useRef(null);
  const savedItem = useRef(null); // the food just added or changed

  const open = (next) => {
    setMessage("");
    showSteps([...steps, next]);
  };

  // Back always shows what the person saw before. From the first screen that is
  // the page they came from, such as the home page or the order they track.
  const leave = useGoBack(() => showSteps(HOME));
  const back = () =>
    steps.length > 1 ? showSteps(steps.slice(0, -1)) : leave();

  /** Opens `next`, after the screens in `before` or as the one of them it is. */
  const openStep = (next, before = steps) => {
    setMessage("");
    const open = before.findIndex(({ screen }) => screen === next.screen);
    showSteps(open === -1 ? [...before, next] : before.slice(0, open + 1));
  };

  const finishItem = (item) => {
    const { index, kept = [] } = step;
    const [first, ...others] = [...kept, item];
    const rows =
      index === undefined
        ? [first, ...others].reduce((next, one) => addToItems(next, one), items)
        : others.reduce(
            (next, one, i) => addToItems(next, one, index + 1 + i),
            replaceItem(items, index, first),
          );
    savedItem.current = item;
    setItems(rows);
    // Back from here opens this food again, now to change it. Foods before it
    // are in the order, so Back does not go through them one by one.
    const saved = rows.findIndex((row) => areItemsSameSpec(row, item));
    openStep(getFoodStep(customer), [
      ...steps.slice(0, 1).filter(({ screen }) => screen === "food"),
      askAbout(item.foodType, saved, rows[saved]),
    ]);
  };

  // Another one of this food, made differently, on a page of its own. Nothing is
  // added before the button there is tapped, so Back returns to the one before.
  const openAnother = () => {
    const { item, foodType, kept = [] } = step;
    const isOneOfSeveral = item.quantity > 1;
    open({
      ...step,
      // One of several starts like the rest, a new one like any other.
      item: isOneOfSeveral ? { ...item, quantity: 1 } : buildDefaultItem(foodType),
      kept: [
        ...kept,
        isOneOfSeveral ? { ...item, quantity: item.quantity - 1 } : item,
      ],
    });
  };

  /** Changes the order, and the food behind it that Back would open. */
  const updateItems = (next) => {
    setItems(next);
    showSteps(
      next.length === 0
        ? HOME
        : steps.flatMap((open) => {
            if (open.index === undefined) return [open];
            const index = next.findIndex((row) => areItemsSameSpec(row, open.item));
            return index === -1 ? [] : [askAbout(open.foodType, index, next[index])];
          }),
    );
  };

  const setQuantity = (index, quantity) => {
    updateItems(
      quantity < 1
        ? items.filter((_, i) => i !== index)
        : items.map((item, i) => (i === index ? { ...item, quantity } : item)),
    );
  };

  const removeSoldOut = () =>
    updateItems(items.filter((item) => isAvailable(item.foodType)));

  const saveDetails = (details) => {
    onCustomerChange(details);
    openStep(getNextStep({ ...customer, ...details }));
  };

  const [isFirstFoodSoldOut] = useState(Boolean(firstFood) && !canOpenFirstFood);
  useEffect(() => {
    if (isFirstFoodSoldOut) setMessage("That food is sold out today.");
  }, [isFirstFoodSoldOut, setMessage]);

  // Start each screen at the top, and tell screen readers what it asks.
  const stepName = [
    step.screen,
    step.foodType,
    step.index,
    step.kept?.length,
  ].join();
  useEffect(() => {
    const isFirst = shownStep.current === null;
    if (shownStep.current === stepName) return;
    shownStep.current = stepName;
    if (isFirst) return;
    window.scrollTo(0, 0);
    // In a long order, show the food that was just added.
    const saved = savedItem.current;
    savedItem.current = null;
    if (saved) {
      const row = items.findIndex((item) => areItemsSameSpec(item, saved));
      const rows = root.current?.querySelectorAll(".ow-row") || [];
      rows[row]?.scrollIntoView({ block: "nearest" });
    }
    const target =
      root.current?.querySelector("[data-first-focus]") ||
      root.current?.querySelector("h1");
    target?.focus({ preventScroll: true });
  }, [stepName, step.screen, items]);

  const shared = {
    pricing,
    isStaff,
    frame: {
      onBack: steps.length > 1 || step.screen !== "food" ? back : undefined,
      message,
      onCloseMessage: () => setMessage(""),
    },
  };

  // What can be done with the food, before and after the questions.
  const food = {
    items,
    isAvailable,
    onChange: (index) =>
      open(askAbout(items[index].foodType, index, items[index])),
    onQuantity: setQuantity,
    onAdd: (foodType) => open(askAbout(foodType)),
    onRemoveSoldOut: removeSoldOut,
  };

  const send = async () => {
    // Back, pressed before the next page is there, must not open a sent order.
    if (await onSend()) finishSteps(() => setItems([]));
  };

  const screens = {
    food: () => (
      <FoodScreen
        {...shared}
        items={items}
        isAvailable={isAvailable}
        usualItems={usualItems}
        onUsual={() => openStep(getFoodStep(onUsual()))}
        onOpen={(foodType) => open(askAbout(foodType))}
        onBasket={() => openStep(getFoodStep(customer))}
      />
    ),
    item: () => (
      <ItemScreen
        {...shared}
        item={step.item}
        kept={step.kept}
        isChange={step.index !== undefined}
        onChange={(item) => showSteps([...steps.slice(0, -1), { ...step, item }])}
        onAnother={openAnother}
        onDone={() => finishItem(step.item)}
      />
    ),
    chosen: () => (
      <ChosenScreen
        {...shared}
        {...food}
        onNext={() => openStep(getNextStep(customer))}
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
        {...food}
        customer={customer}
        paymentMethod={paymentMethod}
        isEditing={Boolean(editCode)}
        arrival={arrival}
        addsBasket={addsBasket}
        isSending={isSending}
        onPlace={() => open(BLOCK)}
        onPhone={() => open(PHONE)}
        onName={() => open(NAME)}
        onPayment={setPaymentMethod}
        onSend={send}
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
