import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaTelegram } from "react-icons/fa";
import {
  Phone,
  X,
  ExternalLink,
} from "lucide-react";
import API from "../api";
import Toast from "./Toast";
import { getSocket } from "../socket";
import Navbar from "../components/Navbar";
import FoodCard from "../components/FoodCard";
import OpenOrders from "../components/order/tracking/OpenOrders";
import { usePricing } from "../utils/usePricing";
import {
  buildDefaultItem,
  DEFAULT_ITEM_AVAILABILITY,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getItemUnitPrice,
} from "../utils/orderItems";
import Logo from "../components/Logo";

export default function Home({ user: appUser, availability }) {
  const [user, setUser] = useState(null);
  const [userLoadFailed, setUserLoadFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [serviceAvailable, setServiceAvailable] = useState(true);
  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const [formattedCutoff, setFormattedCutoff] = useState("");
  const pricing = usePricing();
  const [itemAvailability, setItemAvailability] = useState(
    DEFAULT_ITEM_AVAILABILITY,
  );

  // The app retries after a weak signal; load this page again once it gets through.
  const appUserRecovered = userLoadFailed && Boolean(appUser);

  useEffect(() => {
    const fetchUser = async () => {
      const token = localStorage.getItem("token");
      if (!token) return;

      try {
        const resUser = await API.get("/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        setUser(resUser.data);
      } catch {
        setUser(null);
        setUserLoadFailed(true);
      }
    };

    fetchUser();
  }, [appUserRecovered]);

  const formatCutoffTime = (hour, minute) => {
    const h12 = hour % 12 || 12;
    const ampm = hour >= 12 ? "PM" : "AM";
    const paddedMin = minute.toString().padStart(2, "0");
    return `${h12}:${paddedMin} ${ampm}`;
  };

  const getEATNowParts = (referenceDate = new Date()) => {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Addis_Ababa",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      hourCycle: "h23",
    });

    const parts = formatter.formatToParts(referenceDate);

    return {
      dayStr: parts.find((p) => p.type === "weekday")?.value,
      hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0),
      minute: Number(parts.find((p) => p.type === "minute")?.value ?? 0),
    };
  };

  const applyAvailabilityState = (availability) => {
    if (!availability) {
      setServiceAvailable(true);
      setMessage(null);
      return;
    }

    const { weeklyDays, cutoffTime, isTemporarilyClosed, tempCloseReason } =
      availability;

    setItemAvailability({
      ...DEFAULT_ITEM_AVAILABILITY,
      ...(availability.itemAvailability || {}),
    });

    const now = new Date();
    const nowEAT = getEATNowParts(now);

    const withinDays = weeklyDays.includes(nowEAT.dayStr);
    const [cutHour, cutMinute] = cutoffTime.split(":").map(Number);

    const beforeCutoff =
      nowEAT.hour < cutHour ||
      (nowEAT.hour === cutHour && nowEAT.minute <= cutMinute);

    const cutoffFormatted = formatCutoffTime(cutHour, cutMinute);
    setFormattedCutoff(cutoffFormatted);

    const weekOrder = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const sortedDays = [...weeklyDays].sort(
      (a, b) => weekOrder.indexOf(a) - weekOrder.indexOf(b),
    );

    if (isTemporarilyClosed) {
      setServiceAvailable(false);
      setMessage(
        <span>
          ⚠️ Service temporarily closed.{" "}
          {tempCloseReason || "Please check back later."}
        </span>,
      );
    } else if (!withinDays) {
      setServiceAvailable(false);
      setMessage(
        <span>
          ⚠️ Our service is not available today. We operate on:{" "}
          <strong>{sortedDays.join(", ")}</strong>.
        </span>,
      );
    } else if (!beforeCutoff) {
      setServiceAvailable(false);
      setMessage(
        <span>
          ⏰ Closed for today. Orders stop at {cutoffFormatted}.
        </span>,
      );
    } else {
      setServiceAvailable(true);
      setMessage(null);
    }
  };

  useEffect(() => {
    const fetchAvailability = async () => {
      try {
        const res = await API.get("/availability");
        applyAvailabilityState(res.data);
      } catch {
        setServiceAvailable(true);
        setMessage(null);
      }
    };

    fetchAvailability();

    const socket = getSocket();
    const handleAvailabilityUpdated = (payload) => {
      if (payload) {
        applyAvailabilityState(payload);
        return;
      }
      fetchAvailability();
    };

    socket.on("availability:updated", handleAvailabilityUpdated);
    return () => {
      socket.off("availability:updated", handleAvailabilityUpdated);
    };
  }, []);

  const handleOrderClick = (foodId) => {
    if (itemAvailability[foodId] === false && user?.role !== "admin") {
      setToast({
        message: `⚠️ ${FOOD_TYPE_LABELS[foodId] || "This item"} is currently sold out.`,
        type: "error",
      });
      return;
    }

    if (!serviceAvailable && user?.role !== "admin") {
      let warningMessage =
        "⚠️ Ordering is currently not available. Please check the schedule.";
      if (message) {
        warningMessage = message.props ? message.props.children : message;
      }

      setToast({
        message: warningMessage,
        type: "error",
      });
      return;
    }
    navigate(`/order?food=${foodId}`);
  };

  return (
    <div className="min-h-screen bg-gray-50/70 text-gray-900 flex flex-col justify-between selection:bg-amber-100 selection:text-amber-900">
      {/* Toast Notification */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Responsive Top Navbar */}
      <Navbar user={user} />

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-4 sm:pt-10 pb-28 sm:pb-16 space-y-8 sm:space-y-12">
        {/* Service Warning Banner (if closed) */}
        {user?.role !== "admin" && !serviceAvailable && message && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex items-start justify-between gap-3 shadow-xs">
            <div className="flex items-start gap-2.5">
              <span className="text-lg">⏰</span>
              <div>{message}</div>
            </div>
            <button
              onClick={() => setMessage(null)}
              className="text-amber-700 hover:text-amber-900 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {user?.role !== "admin" && (
          <OpenOrders
            accountId={user?.id}
            cutoffTime={availability?.cutoffTime}
          />
        )}

        {/* Hero Section */}
        <section className="text-center max-w-2xl mx-auto pt-2 sm:pt-4 space-y-4">
          {/* Availability Status Pill */}
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white border border-gray-300 text-xs sm:text-sm shadow-xs">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                serviceAvailable
                  ? "bg-emerald-500 animate-pulse"
                  : "bg-amber-500"
              }`}
            />
            {serviceAvailable ? (
              <span className="font-bold text-gray-800">
                Open now • Order before{" "}
                <strong className="text-amber-800 font-extrabold">
                  {formattedCutoff || "6:00 PM"}
                </strong>
              </span>
            ) : (
              <span className="font-bold text-gray-700">
                Ordering Currently Closed
              </span>
            )}
          </div>

          <h1 className="text-3xl sm:text-5xl font-black text-gray-950 tracking-tight leading-tight">
            Hot & Fresh Food, <br className="hidden sm:inline" />
            <span className="text-transparent bg-clip-text bg-linear-to-r from-amber-600 to-orange-600">
              Delivered To Your Dorm.
            </span>
          </h1>

          <div className="food-grid text-left">
            {FOOD_TYPES.map((foodType) => (
              <FoodCard
                key={foodType}
                foodType={foodType}
                price={getItemUnitPrice(buildDefaultItem(foodType), pricing)}
                soldOut={
                  itemAvailability[foodType] === false && user?.role !== "admin"
                }
                closed={!serviceAvailable && user?.role !== "admin"}
                onOpen={() => handleOrderClick(foodType)}
              />
            ))}
          </div>

          <div className="mx-auto grid w-full max-w-3xl gap-3 md:grid-cols-2">
            <a
              href="https://t.me/fetandelivery_aastu"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Join fetan delivery on Telegram (opens in a new tab)"
              className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-left transition hover:bg-gray-50"
            >
              <FaTelegram className="h-10 w-10 shrink-0 text-[#229ED9]" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-extrabold text-gray-950">
                  Join our Telegram channel
                </span>
                <span className="block text-sm text-gray-600">Menu updates</span>
              </span>
            </a>
            <a
              href="tel:+251954724664"
              className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-left transition hover:bg-gray-50"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-600 text-white">
                <Phone className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-extrabold text-gray-950">Call us</span>
                <span className="block text-sm text-gray-600">+251 95 472 4664</span>
              </span>
            </a>
          </div>
        </section>
      </main>

      {/* Clean Modern Footer */}
      <footer className="border-t border-gray-200/80 bg-white pt-8 pb-24 sm:pb-8 text-center text-xs text-gray-500">
        <div className="max-w-5xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Logo variant="mark" size={26} />
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-gray-950 text-sm tracking-tight">
                Fetan <span className="text-amber-600">Delivery</span>
              </span>
              <span className="text-gray-300">|</span>
              <span className="text-gray-500 font-medium">AASTU Campus Food</span>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-gray-400">
            <p>
              © {new Date().getFullYear()} Fetan Delivery. Exclusively for AASTU Students.
            </p>
            <a
              href="https://abdurazak.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-10 text-gray-600 hover:text-amber-700 font-medium transition flex items-center gap-1"
            >
              <span>Developed by Abdurazak</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </footer>

    </div>
  );
}
