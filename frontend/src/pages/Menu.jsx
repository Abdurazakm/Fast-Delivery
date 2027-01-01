import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import API from "../api";
import Toast from "./Toast";
import { getSocket } from "../socket";
import NotificationBell from "../components/NotificationBell";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";
import OpenBadge from "../components/OpenBadge";
import {
  describeClosed,
  formatTime,
  getClosedReason,
} from "../utils/serviceHours";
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

  const applyAvailabilityState = (latest) => {
    const reason = getClosedReason(latest, new Date(Date.now() + serverOffsetMs));
    setServiceAvailable(!reason);
    if (reason) {
      const { title, text } = describeClosed(reason, latest);
      setMessage(text ? `${title} • ${text}` : title);
    }
    if (!latest) return;
    setItemAvailability({
      ...DEFAULT_ITEM_AVAILABILITY,
      ...(latest.itemAvailability || {}),
    });
    setFormattedCutoff(formatTime(latest.cutoffTime));
  };

  useEffect(() => {
    const fetchAvailability = async () => {
      try {
        const res = await API.get("/availability");
        applyAvailabilityState(res.data);
      } catch {
        setServiceAvailable(true);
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
        message: `${FOOD_TYPE_LABELS[foodId] || "This food"} is sold out.`,
        type: "error",
      });
      return;
    }

    if (!serviceAvailable && user?.role !== "admin") {
      setToast({ message, type: "error" });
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
    <div className="ui-page">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      <Navbar user={user} />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-4 sm:pt-8 pb-8 sm:pb-16 space-y-4">
        <section className="text-center space-y-4">
          <OpenBadge
            isOpen={serviceAvailable}
            until={formattedCutoff}
            reason={message}
          />
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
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

      <Footer />
    </div>
  );
}
