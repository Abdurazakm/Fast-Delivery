import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardList,
  Clock,
  Pause,
  Play,
  Tag,
  Users,
  Utensils,
} from "lucide-react";
import API from "../../api";
import Navbar from "../../components/Navbar";
import { itemPhoto } from "../../utils/foodPhotos";
import {
  DEFAULT_ITEM_AVAILABILITY,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
} from "../../utils/orderItems";
import { formatTime } from "../../utils/serviceHours";
import Toast from "../Toast";
import StaffAccountForm from "./StaffAccountForm";
import { getSocket } from "../../socket";

const PRICING_FIELDS = [
  "sambusaPrice",
  "boiledEggPrice",
  "ertibNormalPrice",
  "ertibSpecialPrice",
  "wrapNormalPrice",
  "wrapSpecialPrice",
  "fetiraBasePrice",
  "fetiraExtraEggPrice",
  "donut1PairPackagePrice",
  "donut2PairPackagePrice",
  "donut4PairPackagePrice",
  "donut6PairPackagePrice",
  "extraKetchupPrice",
  "doubleFelafilPrice",
  "sambusaCost",
  "boiledEggCost",
  "ertibNormalCost",
  "ertibSpecialCost",
  "wrapNormalCost",
  "wrapSpecialCost",
  "fetiraBaseCost",
  "fetiraExtraEggCost",
  "donut1PairPackageCost",
  "donut2PairPackageCost",
  "donut4PairPackageCost",
  "donut6PairPackageCost",
  "extraKetchupCost",
  "doubleFelafilCost",
];

const PRICING_GROUPS = [
  {
    category: "Meals",
    items: [
      ["ertibNormal", "Normal Ertib"],
      ["ertibSpecial", "Special Ertib"],
      ["wrapNormal", "Normal Wrap"],
      ["wrapSpecial", "Special Wrap"],
      ["fetiraBase", "Fetira"],
      ["fetiraExtraEgg", "Extra egg in a fetira"],
    ],
  },
  {
    category: "Donuts",
    items: [
      ["donut1PairPackage", "2 in a pack"],
      ["donut2PairPackage", "4 in a pack"],
      ["donut4PairPackage", "8 in a pack"],
      ["donut6PairPackage", "12 in a pack"],
    ],
  },
  {
    category: "Sides and extras",
    items: [
      ["sambusa", "Sambusa"],
      ["boiledEgg", "Boiled Egg"],
      ["extraKetchup", "Extra ketchup"],
      ["doubleFelafil", "Double felafil"],
    ],
  },
].map(({ category, items }) => ({
  category,
  items: items.map(([key, title]) => ({
    priceKey: `${key}Price`,
    costKey: `${key}Cost`,
    title,
  })),
}));

// Number("") is 0, so an emptied box must be caught before it is saved as free.
const isValidPrice = (value) => {
  const text = String(value ?? "").trim();
  return text !== "" && Number.isFinite(Number(text)) && Number(text) >= 0;
};

// Customers read these.
const PRESET_PAUSE_REASONS = [
  "The kitchen is very busy",
  "Today's food is sold out",
  "Heavy rain, no delivery now",
  "We are back soon",
];

const DAYS_OPTIONS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TABS = [
  ["schedule", "Hours", Clock],
  ["items", "Food", Utensils],
  ["pricing", "Prices", Tag],
  ["staff", "Staff", Users],
];

export default function AdminAvailability({ user }) {
  const [activeTab, setActiveTab] = useState("schedule"); // 'schedule' | 'items' | 'pricing' | 'staff'
  const [availability, setAvailability] = useState({
    weeklyDays: ["Mon", "Tue", "Wed", "Thu"],
    cutoffTime: "18:00",
    isTemporarilyClosed: false,
    tempCloseReason: "",
    itemAvailability: DEFAULT_ITEM_AVAILABILITY,
  });

  const [toastMessage, setToastMessage] = useState(null);
  const [toastType, setToastType] = useState("success");
  const [pricing, setPricing] = useState({});

  // Loading & Saving States
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [savingPrices, setSavingPrices] = useState(false);
  const [togglingItem, setTogglingItem] = useState(null);
  const [currentTimeEAT, setCurrentTimeEAT] = useState(new Date());

  // Clock tick for live status updates
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeEAT(new Date());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  // Fetch initial data
  useEffect(() => {
    Promise.all([API.get("/availability"), API.get("/admin/pricing")])
      .then(([availabilityRes, pricingRes]) => {
        if (availabilityRes.data) {
          setAvailability((prev) => ({
            ...prev,
            ...availabilityRes.data,
            itemAvailability: {
              ...DEFAULT_ITEM_AVAILABILITY,
              ...(availabilityRes.data.itemAvailability || {}),
            },
          }));
        }
        if (pricingRes.data) {
          setPricing((prev) => ({ ...prev, ...pricingRes.data }));
        }
      })
      .catch((err) => console.error("Error fetching availability:", err));
  }, []);

  // Real-time socket sync
  useEffect(() => {
    const socket = getSocket();

    const handleAvailabilityUpdated = (payload) => {
      if (payload) {
        setAvailability((prev) => ({
          ...prev,
          ...payload,
          itemAvailability: {
            ...DEFAULT_ITEM_AVAILABILITY,
            ...(payload.itemAvailability || {}),
          },
        }));
      }
    };

    const handlePricingUpdated = (payload) => {
      if (payload && typeof payload === "object") {
        setPricing((prev) => ({ ...prev, ...payload }));
      }
    };

    socket.on("availability:updated", handleAvailabilityUpdated);
    socket.on("pricing:updated", handlePricingUpdated);

    return () => {
      socket.off("availability:updated", handleAvailabilityUpdated);
      socket.off("pricing:updated", handlePricingUpdated);
    };
  }, []);

  // Calculate live operational state in Addis Ababa Time (EAT, UTC+3)
  const operationalStatus = useMemo(() => {
    try {
      const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "Africa/Addis_Ababa",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        hourCycle: "h23",
      });

      const parts = formatter.formatToParts(currentTimeEAT);
      const dayStr = parts.find((p) => p.type === "weekday")?.value;
      const currentHour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
      const currentMinute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);

      const [cutoffH, cutoffM] = (availability.cutoffTime || "18:00")
        .split(":")
        .map(Number);

      const currentTotalMin = currentHour * 60 + currentMinute;
      const cutoffTotalMin = (cutoffH || 18) * 60 + (cutoffM || 0);

      const isWorkingDay = (availability.weeklyDays || []).includes(dayStr);
      const isPastCutoff = currentTotalMin >= cutoffTotalMin;
      const minutesRemaining = cutoffTotalMin - currentTotalMin;

      const until = formatTime(availability.cutoffTime || "18:00");

      if (availability.isTemporarilyClosed) {
        return {
          tone: "is-bad",
          title: "Orders are paused",
          detail: "",
        };
      }
      if (!isWorkingDay) {
        return {
          tone: "is-wait",
          title: "Closed today",
          detail: `Open on ${(availability.weeklyDays || []).join(", ") || "no day"}.`,
        };
      }
      if (isPastCutoff) {
        return {
          tone: "",
          title: "Closed for today",
          detail: `The last order was at ${until}.`,
        };
      }

      const hrs = Math.floor(minutesRemaining / 60);
      const mins = minutesRemaining % 60;
      return {
        tone: minutesRemaining <= 45 ? "is-wait" : "is-good",
        title: minutesRemaining <= 45 ? "Closing soon" : "Open",
        detail: `Orders until ${until}, ${hrs > 0 ? `${hrs}h ` : ""}${mins}m left.`,
      };
    } catch {
      return { tone: "", title: "Hours", detail: "" };
    }
  }, [availability, currentTimeEAT]);

  // Handlers for Schedule
  const handleToggleDay = (day) => {
    setAvailability((prev) => {
      const isSelected = prev.weeklyDays.includes(day);
      return {
        ...prev,
        weeklyDays: isSelected
          ? prev.weeklyDays.filter((d) => d !== day)
          : [...prev.weeklyDays, day],
      };
    });
  };

  const setDays = (weeklyDays) =>
    setAvailability((prev) => ({ ...prev, weeklyDays }));
  const setReason = (tempCloseReason) =>
    setAvailability((prev) => ({ ...prev, tempCloseReason }));

  const handleSaveSchedule = async (overrides = {}) => {
    try {
      setSavingSchedule(true);
      const payload = { ...availability, ...overrides };
      await API.post("/availability", payload);
      setAvailability((prev) => ({ ...prev, ...payload }));
      setToastMessage("Saved.");
      setToastType("success");
    } catch (err) {
      console.error("Error updating availability:", err);
      setToastMessage("Not saved. Check your internet and try again.");
      setToastType("error");
    } finally {
      setSavingSchedule(false);
    }
  };

  // Instant Pause / Resume Quick Toggle
  const handleToggleEmergencyPause = async () => {
    const newClosedState = !availability.isTemporarilyClosed;
    const newReason = newClosedState
      ? availability.tempCloseReason || PRESET_PAUSE_REASONS[0]
      : "";

    await handleSaveSchedule({
      isTemporarilyClosed: newClosedState,
      tempCloseReason: newReason,
    });
  };

  // One food on sale or sold out, for customers at once
  const handleToggleItemAvailability = async (foodId) => {
    const currentStatus = (availability.itemAvailability || {})[foodId] !== false;
    const nextStatus = !currentStatus;

    const nextItemAvailability = {
      ...DEFAULT_ITEM_AVAILABILITY,
      ...(availability.itemAvailability || {}),
      [foodId]: nextStatus,
    };

    // Optimistic UI update
    setAvailability((prev) => ({
      ...prev,
      itemAvailability: nextItemAvailability,
    }));
    setTogglingItem(foodId);

    try {
      await API.post("/availability", {
        ...availability,
        itemAvailability: nextItemAvailability,
      });
      setToastMessage(
        `${FOOD_TYPE_LABELS[foodId]} is ${nextStatus ? "on sale" : "sold out"}.`,
      );
      setToastType("success");
    } catch (err) {
      console.error("Failed to update item status:", err);
      // Revert on error
      setAvailability((prev) => ({
        ...prev,
        itemAvailability: {
          ...prev.itemAvailability,
          [foodId]: currentStatus,
        },
      }));
      setToastMessage("Not saved. Check your internet and try again.");
      setToastType("error");
    } finally {
      setTogglingItem(null);
    }
  };

  const handleSetAllItemsStock = async (stockValue) => {
    const nextItemAvailability = Object.fromEntries(
      FOOD_TYPES.map((foodType) => [foodType, stockValue]),
    );

    try {
      await API.post("/availability", {
        ...availability,
        itemAvailability: nextItemAvailability,
      });
      setAvailability((prev) => ({
        ...prev,
        itemAvailability: nextItemAvailability,
      }));
      setToastMessage(
        stockValue
          ? "All food is on sale."
          : "All food is sold out."
      );
      setToastType("success");
    } catch (err) {
      console.error(err);
      setToastMessage("Not saved. Check your internet and try again.");
      setToastType("error");
    }
  };

  // Pricing Handlers
  const handlePriceChange = (field, value) => {
    setPricing((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSavePricing = async () => {
    const invalidKey = PRICING_FIELDS.find((key) => !isValidPrice(pricing[key]));
    if (invalidKey) {
      const field = PRICING_GROUPS.flatMap((group) => group.items).find(
        (item) => item.priceKey === invalidKey || item.costKey === invalidKey,
      );
      const isCost = field?.costKey === invalidKey;
      setToastMessage(
        `Type the ${isCost ? "cost" : "price"} of "${field?.title || invalidKey}". Nothing was saved.`,
      );
      setToastType("error");
      document.getElementById(`pricing-${invalidKey}`)?.focus();
      return;
    }

    try {
      setSavingPrices(true);
      const payload = {};
      PRICING_FIELDS.forEach((key) => {
        payload[key] = Number(pricing[key]);
      });

      const res = await API.put("/admin/pricing", payload);
      setPricing((prev) => ({ ...prev, ...(res.data || payload) }));
      setToastMessage("The prices are saved.");
      setToastType("success");
    } catch (err) {
      console.error("Error updating prices:", err);
      setToastMessage(err.response?.data?.message || "Not saved. Check your internet and try again.");
      setToastType("error");
    } finally {
      setSavingPrices(false);
    }
  };

  return (
    <div className="ui-page">
      {toastMessage && (
        <Toast
          message={toastMessage}
          type={toastType}
          onClose={() => setToastMessage(null)}
        />
      )}
      <Navbar user={user} />

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 pt-4 sm:pt-8 pb-28 sm:pb-16 space-y-4">
        <div className="flex items-center gap-2">
          <h1 className="ui-title mr-auto">Settings</h1>
          <Link to="/admin" className="ui-button is-white">
            <ClipboardList aria-hidden="true" />
            Orders
          </Link>
        </div>

        <section className="ui-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-48">
              <span className={`ui-badge ${operationalStatus.tone}`}>
                {operationalStatus.title}
              </span>
              {operationalStatus.detail && (
                <p className="mt-1.5 text-muted">{operationalStatus.detail}</p>
              )}
            </div>
            {availability.isTemporarilyClosed ? (
              <button
                type="button"
                onClick={handleToggleEmergencyPause}
                disabled={savingSchedule}
                className="ui-button max-sm:w-full"
              >
                <Play aria-hidden="true" />
                Take orders again
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleEmergencyPause}
                disabled={savingSchedule}
                className="ui-button is-red max-sm:w-full"
              >
                <Pause aria-hidden="true" />
                Pause orders
              </button>
            )}
          </div>

          {availability.isTemporarilyClosed && (
            <div className="pt-4 border-t border-line space-y-3">
              <label className="ui-field">
                Customers read
                <textarea
                  rows={2}
                  value={availability.tempCloseReason || ""}
                  onChange={(e) => setReason(e.target.value)}
                  className="ui-input"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {PRESET_PAUSE_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setReason(reason)}
                    className="ui-button is-soft px-3.5"
                  >
                    {reason}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleSaveSchedule()}
                disabled={savingSchedule}
                className="ui-main-button"
              >
                {savingSchedule ? "Saving…" : "Save the message"}
              </button>
            </div>
          )}
        </section>

        <div className="ui-tabs has-icons">
          {TABS.map(([tab, label, icon]) => {
            const Icon = icon;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                aria-pressed={activeTab === tab}
              >
                <Icon aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        {activeTab === "schedule" && (
          <section className="ui-card p-4 sm:p-5 space-y-5">
            <div>
              <div className="flex flex-wrap items-center gap-x-4 mb-2">
                <h2 className="ui-heading mr-auto">Open days</h2>
                {[
                  ["Mon to Thu", DAYS_OPTIONS.slice(0, 4)],
                  ["Every day", DAYS_OPTIONS],
                ].map(([label, days]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDays([...days])}
                    className="min-h-11 font-bold underline underline-offset-4"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                {DAYS_OPTIONS.map((day) => {
                  const isOpen = (availability.weeklyDays || []).includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => handleToggleDay(day)}
                      aria-pressed={isOpen}
                      className={`ui-button px-2 ${isOpen ? "" : "is-soft"}`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="ui-field">
              Last order at
              <input
                type="time"
                value={availability.cutoffTime}
                onChange={(e) =>
                  setAvailability((prev) => ({
                    ...prev,
                    cutoffTime: e.target.value,
                  }))
                }
                className="ui-input sm:max-w-60"
              />
            </label>

            <button
              type="button"
              onClick={() => handleSaveSchedule()}
              disabled={savingSchedule}
              className="ui-main-button"
            >
              {savingSchedule ? "Saving…" : "Save hours"}
            </button>
          </section>
        )}

        {activeTab === "items" && (
          <section className="ui-card px-4 sm:px-5 divide-y divide-line">
            {FOOD_TYPES.map((foodType) => {
              const isOnSale =
                (availability.itemAvailability || {})[foodType] !== false;
              return (
                <button
                  key={foodType}
                  type="button"
                  role="switch"
                  aria-checked={isOnSale}
                  disabled={togglingItem === foodType}
                  onClick={() => handleToggleItemAvailability(foodType)}
                  className="flex w-full items-center gap-3.5 py-3 text-left"
                >
                  <img
                    src={itemPhoto({ foodType })}
                    alt=""
                    width="56"
                    height="56"
                    className={`w-14 h-14 shrink-0 rounded-small object-cover ${
                      isOnSale ? "" : "grayscale opacity-60"
                    }`}
                  />
                  <span className="flex-1 min-w-0">
                    <b className="block font-extrabold">{FOOD_TYPE_LABELS[foodType]}</b>
                    <small
                      className={`text-[0.95rem] font-semibold ${
                        isOnSale ? "text-muted" : "text-bad"
                      }`}
                    >
                      {isOnSale ? "On sale" : "Sold out"}
                    </small>
                  </span>
                  <i className="ui-switch" aria-hidden="true" />
                </button>
              );
            })}
            <div className="grid grid-cols-2 gap-2 py-4">
              <button
                type="button"
                onClick={() => handleSetAllItemsStock(true)}
                className="ui-button is-soft px-2"
              >
                All on sale
              </button>
              <button
                type="button"
                onClick={() => handleSetAllItemsStock(false)}
                className="ui-button is-red px-2"
              >
                All sold out
              </button>
            </div>
          </section>
        )}

        {activeTab === "pricing" && (
          <>
            {PRICING_GROUPS.map((group) => (
              <section key={group.category} className="ui-card p-4 sm:p-5">
                <h2 className="ui-heading mb-4">{group.category}</h2>
                <div className="grid md:grid-cols-2 gap-x-8 gap-y-6">
                  {group.items.map((field) => {
                    const price = Number(pricing[field.priceKey]) || 0;
                    const cost = Number(pricing[field.costKey]) || 0;
                    const profit = price - cost;
                    const margin = price > 0 ? Math.round((profit / price) * 100) : 0;
                    return (
                      <div key={field.priceKey}>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <b className="font-extrabold">{field.title}</b>
                          <span className={`ui-badge ${profit > 0 ? "is-good" : "is-bad"}`}>
                            Profit {profit} Birr ({margin}%)
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          {[
                            [field.priceKey, "price", "Price"],
                            [field.costKey, "cost", "Cost"],
                          ].map(([key, name, label]) => (
                            <label key={key} className="ui-field">
                              <span className="font-semibold text-muted">{label}</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="1"
                                id={`pricing-${key}`}
                                aria-label={`${field.title} ${name}`}
                                aria-invalid={
                                  pricing[key] !== undefined &&
                                  !isValidPrice(pricing[key])
                                }
                                value={pricing[key] ?? ""}
                                onChange={(e) => handlePriceChange(key, e.target.value)}
                                className="ui-input"
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            {/* In reach while scrolling, above the phone's menu. */}
            <div className="sticky z-10 bottom-[calc(3.625rem+env(safe-area-inset-bottom,0px))] sm:bottom-0 py-3 bg-page">
              <button
                type="button"
                onClick={handleSavePricing}
                disabled={savingPrices}
                className="ui-main-button"
              >
                {savingPrices ? "Saving…" : "Save prices"}
              </button>
            </div>
          </>
        )}

        {activeTab === "staff" && (
          <StaffAccountForm
            onCreated={(message) => {
              setToastMessage(message);
              setToastType("success");
            }}
          />
        )}
      </main>
    </div>
  );
}
