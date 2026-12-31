import { Check, ShoppingBag } from "lucide-react";
import FoodCard from "../../FoodCard";
import WizardScreen from "./WizardScreen";
import OptionTags from "./OptionTags";
import Stepper from "./Stepper";
import {
  getSizeName,
  hasTopping,
  SPECIAL_EXTRA,
  TOPPINGS,
  toggleTopping,
} from "./choices";
import {
  buildDefaultItem,
  FETIRA_DEFAULT_EGGS,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getCount,
  getItemsTotal,
  getItemUnitPrice,
  getLineTotal,
  isSandwich,
} from "../../../utils/orderItems";
import { itemPhoto } from "../../../utils/foodPhotos";

const describeUsual = (items) =>
  items
    .map((item) => {
      const name = FOOD_TYPE_LABELS[item.foodType];
      return Number(item.quantity) > 1 ? `${item.quantity} ${name}` : name;
    })
    .join(", ");

export function FoodScreen({
  pricing,
  isAvailable,
  items,
  usualItems,
  onUsual,
  onOpen,
  onBasket,
  frame,
}) {
  const usual = usualItems.filter((item) => isAvailable(item.foodType));
  const usualSoldOut = usualItems
    .filter((item) => !isAvailable(item.foodType))
    .map((item) => FOOD_TYPE_LABELS[item.foodType]);

  return (
    <WizardScreen
      {...frame}
      title={items.length > 0 ? "Add another item" : "What would you like?"}
      bar={
        items.length > 0 && (
          <button type="button" className="ow-main-button" onClick={onBasket}>
            <ShoppingBag aria-hidden="true" />
            Back to your order · {getItemsTotal(items, pricing)} Birr
          </button>
        )
      }
    >
      {items.length === 0 && usual.length > 0 && (
        <button type="button" className="ow-usual" onClick={onUsual}>
          <img src={itemPhoto(usual[0])} alt="" width="62" height="62" />
          <span className="ow-usual-text">
            <b>Your usual</b>
            <span>
              {usual.length === 1 && isSandwich(usual[0].foodType)
                ? `${getSizeName(usual[0])} ${describeUsual(usual)}`
                : describeUsual(usual)}
            </span>
            {usual.length === 1 && isSandwich(usual[0].foodType) && (
              <OptionTags item={usual[0]} />
            )}
            {usualSoldOut.length > 0 && (
              <small>Sold out today: {[...new Set(usualSoldOut)].join(", ")}</small>
            )}
          </span>
          <b className="ow-usual-price">{getItemsTotal(usual, pricing)} Birr</b>
        </button>
      )}
      <div className="food-grid">
        {FOOD_TYPES.map((foodType) => (
          <FoodCard
            key={foodType}
            foodType={foodType}
            price={getItemUnitPrice(buildDefaultItem(foodType), pricing)}
            soldOut={!isAvailable(foodType)}
            count={getCount(items, foodType)}
            onOpen={() => onOpen(foodType)}
          />
        ))}
      </div>
    </WizardScreen>
  );
}

/** Two sizes to pick from: Normal or Special, or a pack of 2 or 4 Donuts. */
function Sizes({ item, sizes, pricing, onChange }) {
  return (
    <div className="ow-sizes" role="group" aria-label="Size">
      {sizes.map(({ label, note, options, isChosen }) => (
        <button
          key={label}
          type="button"
          aria-pressed={isChosen}
          onClick={() => onChange({ ...item, ...options })}
        >
          {isChosen && <Check aria-hidden="true" />}
          <b>{label}</b>
          {note && <small>{note}</small>}
          {getItemUnitPrice({ ...buildDefaultItem(item.foodType), ...options }, pricing)} Birr
        </button>
      ))}
    </div>
  );
}

function SandwichOptions({ item, pricing, onChange }) {
  return (
    <>
      <Sizes
        item={item}
        pricing={pricing}
        onChange={onChange}
        sizes={["normal", "special"].map((ertibType) => ({
          label: getSizeName({ ertibType }),
          note: ertibType === "special" && `with ${SPECIAL_EXTRA}`,
          options: { ertibType },
          isChosen: getSizeName(item) === getSizeName({ ertibType }),
        }))}
      />
      {TOPPINGS.map((topping) => {
        const isOn = hasTopping(item, topping);
        return (
          <button
            key={topping.key}
            type="button"
            role="switch"
            aria-checked={isOn}
            aria-label={topping.label}
            className={`ow-answer ow-topping ${topping.key}`}
            onClick={() => onChange(toggleTopping(item, topping))}
          >
            <b>{topping.label}</b>
            {topping.priceKey && (
              <span>+{Number(pricing?.[topping.priceKey]) || 0} Birr</span>
            )}
            <i className="ow-switch" aria-hidden="true" />
          </button>
        );
      })}
    </>
  );
}

function DonutOptions({ item, pricing, onChange }) {
  return (
    <Sizes
      item={item}
      pricing={pricing}
      onChange={onChange}
      sizes={[1, 2].map((pairs) => ({
        label: `${pairs * 2} Donuts`,
        options: { donutPairsPerPackage: pairs },
        isChosen: (Number(item.donutPairsPerPackage) || 1) === pairs,
      }))}
    />
  );
}

function FetiraOptions({ item, pricing, onChange }) {
  return (
    <div className="ow-answer">
      <b>
        Eggs in it
        <small>+{Number(pricing?.fetiraExtraEggPrice) || 0} Birr for one more</small>
      </b>
      <Stepper
        name="egg"
        count={FETIRA_DEFAULT_EGGS + (Number(item.extraEggs) || 0)}
        min={FETIRA_DEFAULT_EGGS}
        max={FETIRA_DEFAULT_EGGS + 3}
        onChange={(eggs) => onChange({ ...item, extraEggs: eggs - FETIRA_DEFAULT_EGGS })}
      />
    </div>
  );
}

const OPTIONS = {
  ertib: SandwichOptions,
  wrap: SandwichOptions,
  donut: DonutOptions,
  fetira: FetiraOptions,
};

// What is counted, where "How many?" alone could mean the eggs or the donuts.
const COUNTED = { donut: " packs", fetira: " Fetira" };

/** One food on one page: how it is made, how many, and Add. */
export function ItemScreen({ item, isChange, pricing, onChange, onDone, frame }) {
  const { foodType } = item;
  const name = FOOD_TYPE_LABELS[foodType];
  const Options = OPTIONS[foodType];
  // The toppings fill the page, so there the number sits beside the button.
  const isInBar = isSandwich(foodType);
  const quantity = (
    <div className={`ow-quantity ${isInBar ? "" : "is-big"}`}>
      <b>How many{COUNTED[foodType]}?</b>
      <Stepper
        name={name}
        count={Number(item.quantity) || 1}
        onChange={(count) => onChange({ ...item, quantity: count })}
      />
    </div>
  );

  return (
    <WizardScreen
      {...frame}
      title={`Your ${name}`}
      bar={
        <>
          {isInBar && quantity}
          <button type="button" className="ow-main-button" onClick={onDone}>
            {isChange ? "Save" : "Add"} · {getLineTotal(item, pricing)} Birr
          </button>
        </>
      }
    >
      {Options && <Options item={item} pricing={pricing} onChange={onChange} />}
      {!isInBar && quantity}
    </WizardScreen>
  );
}
