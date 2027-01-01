import { Check, Plus, ShoppingBag } from "lucide-react";
import FoodCard from "../../FoodCard";
import WizardScreen from "./WizardScreen";
import OptionTags from "./OptionTags";
import Pair from "./Pair";
import Stepper from "./Stepper";
import {
  describeItem,
  getSizeName,
  hasTopping,
  TOPPINGS,
  toggleTopping,
} from "./choices";
import {
  addToItems,
  buildDefaultItem,
  FETIRA_DEFAULT_EGGS,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getCount,
  getItemName,
  getItemsTotal,
  getItemUnitPrice,
  isSandwich,
} from "../../../utils/orderItems";
import { itemPhoto } from "../../../utils/foodPhotos";

const describeUsual = (items) =>
  items
    .map((item) => {
      const name = getItemName(item);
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
  isStaff,
  frame,
}) {
  const usual = usualItems.filter((item) => isAvailable(item.foodType));
  const usualSoldOut = usualItems
    .filter((item) => !isAvailable(item.foodType))
    .map((item) => FOOD_TYPE_LABELS[item.foodType]);

  return (
    <WizardScreen
      {...frame}
      title={
        items.length > 0
          ? "Add more food"
          : isStaff
            ? "Which food?"
            : "What would you like?"
      }
      bar={
        items.length > 0 && (
          <button type="button" className="ui-main-button" onClick={onBasket}>
            <ShoppingBag aria-hidden="true" />
            Back to {isStaff ? "the" : "your"} order · {getItemsTotal(items, pricing)} Birr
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
              {describeUsual(usual)}
            </span>
            {usual.length === 1 && isSandwich(usual[0].foodType) && (
              <OptionTags item={usual[0]} />
            )}
            {usualSoldOut.length > 0 && (
              <small>Sold out: {[...new Set(usualSoldOut)].join(", ")}</small>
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
  const getPrice = (options) =>
    getItemUnitPrice({ ...buildDefaultItem(item.foodType), ...options }, pricing);

  return (
    <Pair
      name="Size"
      answers={sizes.map(({ label, options, isChosen }) => ({
        label,
        details: [`${getPrice(options)} Birr`],
        isChosen,
        onPick: () => onChange({ ...item, ...options }),
      }))}
    />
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
          options: { ertibType },
          isChosen: getSizeName(item) === getSizeName({ ertibType }),
        }))}
      />
      <div className="ui-card ow-toppings">
        {TOPPINGS.map((topping) => (
          <button
            key={topping.field}
            type="button"
            role="switch"
            aria-checked={hasTopping(item, topping)}
            aria-label={topping.label}
            onClick={() => onChange(toggleTopping(item, topping))}
          >
            <b>{topping.label}</b>
            {topping.priceKey && (
              <span>+{Number(pricing?.[topping.priceKey]) || 0} Birr</span>
            )}
            <i className="ui-switch" aria-hidden="true" />
          </button>
        ))}
      </div>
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
        Eggs
        <small>+{Number(pricing?.fetiraExtraEggPrice) || 0} Birr per extra egg</small>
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

const ORDINALS = new Intl.PluralRules("en", { type: "ordinal" });
const ENDINGS = { one: "st", two: "nd", few: "rd", other: "th" };
const getOrdinal = (number) => `${number}${ENDINGS[ORDINALS.select(number)]}`;

/** What was chosen before this one, a sentence each, the newest on top. */
function MadeList({ items }) {
  return (
    <section className="ow-made">
      <h2 id="ow-made">
        Chosen preferences
        <Check aria-hidden="true" />
      </h2>
      <ul aria-labelledby="ow-made">
        {items
          .reduce((rows, item) => addToItems(rows, item), [])
          .reverse()
          .map(describeItem)
          .map(({ count, name, inside, without }) => (
            <li key={name + inside + without}>
              <i>{count}</i>{" "}
              <span>
                <b>{name}</b>
                {inside && ` ${inside}`}
                {without && (
                  <>
                    , <strong>{without}</strong>
                  </>
                )}
              </span>
            </li>
          ))}
      </ul>
    </section>
  );
}

/**
 * One food on one page: how it is made, how many, and Add. Another one, made
 * differently, gets a page just like it; `kept` are the ones made before it.
 */
export function ItemScreen({
  item,
  kept = [],
  isChange,
  pricing,
  onChange,
  onAnother,
  onDone,
  isStaff,
  frame,
}) {
  const { foodType } = item;
  const name = FOOD_TYPE_LABELS[foodType];
  const Options = OPTIONS[foodType];
  const count = Number(item.quantity) || 1;
  const keptCount = getCount(kept, foodType);
  const isAnother = keptCount > 0;
  const noun = foodType === "donut" ? "Donut pack" : name;
  const title = isAnother ? `${getOrdinal(keptCount + 1)} ${noun}` : name;
  const total = getItemsTotal([...kept, item], pricing);
  const verb = isChange ? "Save" : "Add";
  // The toppings fill the page, so there the number sits beside the button.
  const isInBar = isSandwich(foodType);
  // Someone changing one food came for that, and not for another.
  const another = Options && (count > 1 || !isChange || isAnother) && (
    <button type="button" className="ow-another" onClick={onAnother}>
      <Plus aria-hidden="true" />
      {count > 1 ? "Make one different" : `Add a different ${noun} too`}
    </button>
  );
  const quantity = !isAnother && (
    <div className={`ow-quantity ${isInBar ? "" : "is-big"}`}>
      <b>How many{COUNTED[foodType]}?</b>
      <Stepper
        name={name}
        count={count}
        onChange={(next) => onChange({ ...item, quantity: next })}
      />
    </div>
  );

  return (
    <WizardScreen
      {...frame}
      title={isStaff ? title : `Your ${title}`}
      bar={
        <>
          {isInBar && quantity}
          <button type="button" className="ui-main-button" onClick={onDone}>
            {verb}
            {isAnother && (keptCount === 1 ? " both" : ` all ${keptCount + 1}`)} · {total} Birr
          </button>
        </>
      }
    >
      {Options && <Options item={item} pricing={pricing} onChange={onChange} />}
      {!isInBar && quantity}
      {another}
      {isAnother && <MadeList items={kept} />}
    </WizardScreen>
  );
}
