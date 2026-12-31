import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FaTelegram } from "react-icons/fa";
import {
  Phone,
  Clock,
  Sparkles,
  Search,
  ShieldCheck,
  MapPin,
  X,
  ExternalLink,
} from "lucide-react";
import API from "../api";
import TrackingInfoCard from "./TrackingInfoCard";
import Toast from "./Toast";
import { motion, AnimatePresence } from "framer-motion";
import { getSocket } from "../socket";
import {
  getPushNotificationStatus,
  enablePushNotificationsNow,
} from "../pushNotifications";
import { onMessageListener } from "../firebase";
import PushNotificationPrompt from "../components/PushNotificationPrompt";
import NotificationBell from "../components/NotificationBell";
import Navbar from "../components/Navbar";
import FoodCard from "../components/FoodCard";
import { usePricing } from "../utils/usePricing";
import {
  buildDefaultItem,
  DEFAULT_ITEM_AVAILABILITY,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getItemUnitPrice,
} from "../utils/orderItems";
import Logo from "../components/Logo";

// Customers know about orders they canceled themselves; don't list those as active.
const isCanceledByCustomer = (order) =>
  order.status === "canceled" &&
  Array.isArray(order.statusHistory) &&
  order.statusHistory.some((entry) => entry.by === "customer");

export default function Home({ user: appUser }) {
  const [user, setUser] = useState(null);
  const [userLoadFailed, setUserLoadFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [serviceAvailable, setServiceAvailable] = useState(true);
  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const [trackingCodeInput, setTrackingCodeInput] = useState("");
  const [trackingResult, setTrackingResult] = useState(null);
  const [trackingError, setTrackingError] = useState("");
  const [latestOrders, setLatestOrders] = useState([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [formattedCutoff, setFormattedCutoff] = useState("");
  const pricing = usePricing();
  const [itemAvailability, setItemAvailability] = useState(
    DEFAULT_ITEM_AVAILABILITY,
  );

  const roleLower = (user?.role || "").toLowerCase();

  // The app retries after a weak signal; load this page again once it gets through.
  const appUserRecovered = userLoadFailed && Boolean(appUser);

  // Fetch user & latest orders
  useEffect(() => {
    const fetchUserAndOrder = async () => {
      const token = localStorage.getItem("token");
      if (!token) return;

      try {
        const resUser = await API.get("/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        setUser(resUser.data);

        try {
          const resOrder = await API.get("/orders/latest", {
            headers: { Authorization: `Bearer ${token}` },
          });
          const orders = Array.isArray(resOrder.data)
            ? resOrder.data
            : resOrder.data
              ? [resOrder.data]
              : [];
          setLatestOrders(orders.filter((o) => !isCanceledByCustomer(o)));
        } catch {
          setLatestOrders([]);
        }
      } catch {
        setUser(null);
        setLatestOrders([]);
        setUserLoadFailed(true);
      }
    };

    fetchUserAndOrder();
  }, [appUserRecovered]);

  const handleTrackOrder = async () => {
    // The box shows small letters as capitals.
    const code = trackingCodeInput.trim().toUpperCase();
    if (!code) {
      setTrackingError("Please enter your tracking code.");
      setTrackingResult(null);
      return;
    }

    try {
      setTrackingResult(null);
      setTrackingError("");

      const res = await API.get(`/orders/track/${code}`);
      if (!res.data) {
        setTrackingResult(null);
        setTrackingError("No order found with this tracking code.");
        return;
      }

      setTrackingResult(res.data);
      setTrackingError("");
    } catch (err) {
      setTrackingResult(null);
      if (err.response?.status === 404) {
        setTrackingError("No order found with this tracking code.");
      } else if (err.response?.status === 429) {
        setTrackingError(err.response.data.message);
      } else {
        setTrackingError("Server error. Please try again.");
      }
    }
  };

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

    const now = new Date(Date.now() + serverOffsetMs);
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
  }, [serverOffsetMs]);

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

  const handleLogout = () => {
    localStorage.removeItem("token");
    setUser(null);
    setToast({ message: "Logged out successfully!", type: "success" });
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

          <a
            href="https://t.me/fetandelivery_aastu"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Join fetan delivery on Telegram (opens in a new tab)"
            className="mx-auto flex w-full max-w-xl items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-left transition hover:border-sky-300 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-600"
          >
            <FaTelegram className="h-10 w-10 shrink-0 text-[#229ED9]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-sky-950">
                Join our Telegram channel
              </span>
              <span className="block text-xs text-sky-800 mt-0.5">
                fetan delivery · Menu updates & announcements
              </span>
            </span>
            <ExternalLink className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
          </a>
        </section>

        {/* Active Orders Section (If logged-in and active orders exist) */}
        {latestOrders.length > 0 && user?.role !== "admin" && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm sm:text-base font-extrabold text-gray-950 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Your Active Orders</span>
              </h2>
              <span className="text-xs font-semibold text-gray-600">Last 12 hours</span>
            </div>
            <div className="space-y-4">
              {latestOrders.map((orderItem) => (
                <TrackingInfoCard
                  key={orderItem.id || orderItem.trackingCode}
                  order={orderItem}
                />
              ))}
            </div>
          </section>
        )}



        {/* Track Order By Code Section (For Guests or Quick Lookup) */}
        {latestOrders.length === 0 && (
          <section id="track-section" className="bg-white rounded-3xl border border-gray-200 shadow-sm p-5 sm:p-8 max-w-xl mx-auto text-center space-y-4">
            <div>
              <h2 className="text-base sm:text-lg font-black text-gray-950">
                Track your order
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 max-w-md mx-auto w-full">
              <input
                type="text"
                placeholder="e.g. FD-523814"
                aria-label="Tracking code"
                value={trackingCodeInput}
                onChange={(e) => setTrackingCodeInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleTrackOrder()}
                className="flex-1 min-h-[48px] px-4 py-3 rounded-xl border-2 border-gray-200 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-400 text-base font-mono font-bold text-gray-950 text-center sm:text-left uppercase placeholder:capitalize transition"
              />
              <button
                type="button"
                onClick={handleTrackOrder}
                className="min-h-[48px] px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white text-sm sm:text-base font-extrabold shadow-md shadow-amber-200/60 transition cursor-pointer active:scale-98"
              >
                Track Order
              </button>
            </div>

            {trackingError && (
              <p className="text-xs font-bold text-rose-600">
                {trackingError}
              </p>
            )}

            {trackingResult && (
              <div className="pt-4 text-left">
                <TrackingInfoCard order={trackingResult} />
              </div>
            )}
          </section>
        )}

        {/* Why Choose Fetan Delivery (Trust Badges) */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
          <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-gray-950">
                Straight to your dorm block
              </h3>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-gray-950">
                Fresh from Leyla’s Tuludimtu kitchen
              </h3>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-gray-950">
                Call or Telegram
              </h3>
              <p className="text-xs sm:text-sm text-gray-600 font-medium mt-0.5 leading-relaxed">
                <a
                  href="tel:+251954724664"
                  className="font-bold text-amber-800 hover:underline"
                >
                  +251 95 472 4664
                </a>
              </p>
            </div>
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
            <Link to="/photo-credits" className="hover:text-amber-700 underline">
              Photo credits
            </Link>
            <a
              href="https://abdurazak.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-gray-600 hover:text-amber-700 font-medium transition flex items-center gap-1"
            >
              <span>Developed by Abdurazak</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </footer>

      {/* Soft Push Notification Opt-in Prompt */}
      <PushNotificationPrompt mode="soft-modal" />
    </div>
  );
}
