import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X, ExternalLink } from "lucide-react";
import API from "../api";
import Toast from "./Toast";
import { getSocket } from "../socket";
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

export default function Menu({ user: propUser, availability: propAvailability, serverOffsetMs: propOffset = 0 }) {
  const [user, setUser] = useState(propUser || null);
  const [message, setMessage] = useState("");
  const [serviceAvailable, setServiceAvailable] = useState(true);
  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const [serverOffsetMs, setServerOffsetMs] = useState(propOffset);
  const [formattedCutoff, setFormattedCutoff] = useState("");
  const [itemAvailability, setItemAvailability] = useState(DEFAULT_ITEM_AVAILABILITY);
  const pricing = usePricing();

  const roleLower = (user?.role || "").toLowerCase();

  // Fetch user if not provided in props
  useEffect(() => {
    if (propUser) {
      setUser(propUser);
      return;
    }
    const token = localStorage.getItem("token");
    if (!token) return;

    API.get("/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => setUser(res.data))
      .catch(() => setUser(null));
  }, [propUser]);

  const formatCutoffTime = (hour, minute) => {
    const h12 = hour % 12 || 12;
    const ampm = hour >= 12 ? "PM" : "AM";
    const paddedMin = minute.toString().padStart(2, "0");
    return `${h12}:${paddedMin} ${ampm} EAT`;
  };

  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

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

  const applyAvailabilityState = (availabilityData) => {
    if (!availabilityData) {
      setServiceAvailable(true);
      setMessage(null);
      return;
    }

    const { weeklyDays, cutoffTime, isTemporarilyClosed, tempCloseReason } = availabilityData;

    setItemAvailability({
      ...DEFAULT_ITEM_AVAILABILITY,
      ...(availabilityData.itemAvailability || {}),
    });

    const now = new Date(Date.now() + serverOffsetMs);
    const nowEAT = getEATNowParts(now);

    const withinDays = weeklyDays?.includes(nowEAT.dayStr);
    const [cutHour, cutMinute] = (cutoffTime || "18:00").split(":").map(Number);

    const beforeCutoff =
      nowEAT.hour < cutHour ||
      (nowEAT.hour === cutHour && nowEAT.minute <= cutMinute);

    const cutoffFormatted = formatCutoffTime(cutHour, cutMinute);
    setFormattedCutoff(cutoffFormatted);

    const weekOrder = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const sortedDays = [...(weeklyDays || [])].sort(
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
          ⏰ Ordering for today has ended (cutoff was {cutoffFormatted}).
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

    if (propAvailability) {
      applyAvailabilityState(propAvailability);
    } else {
      fetchAvailability();
    }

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
  }, [serverOffsetMs, propAvailability]);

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
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-4 sm:pt-8 pb-28 sm:pb-16 space-y-6 sm:space-y-8">
        {/* Service Warning Banner (if closed) */}
        {user?.role !== "admin" && !serviceAvailable && message && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex items-start justify-between gap-3 shadow-xs">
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

        {/* Page Hero / Heading */}
        <section className="text-center max-w-2xl mx-auto space-y-3 px-1">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-gray-300 text-xs sm:text-sm shadow-xs max-w-full">
            <span
              className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 ${
                serviceAvailable
                  ? "bg-emerald-500 animate-pulse"
                  : "bg-amber-500"
              }`}
            />
            {serviceAvailable ? (
              <span className="font-bold text-gray-800 text-[11px] sm:text-sm truncate">
                Accepting Orders • Cutoff:{" "}
                <strong className="text-amber-800 font-extrabold">
                  {formattedCutoff || "6:00 PM"}
                </strong>
              </span>
            ) : (
              <span className="font-bold text-gray-700 text-[11px] sm:text-sm truncate">
                Ordering Currently Closed
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-4xl font-black text-gray-950 tracking-tight">
            Today's menu
          </h1>
        </section>

        <section className="max-w-2xl mx-auto">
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
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-200/80 bg-white pt-6 pb-24 sm:pb-6 text-center text-xs text-gray-500">
        <div className="max-w-5xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>
            © {new Date().getFullYear()} Fetan Delivery Service — Exclusively for AASTU Students.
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
      </footer>
    </div>
  );
}
