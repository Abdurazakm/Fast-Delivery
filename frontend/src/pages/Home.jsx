import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Phone, Send } from "lucide-react";
import API from "../api";
import Toast from "./Toast";
import { getSocket } from "../socket";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";
import OpenBadge from "../components/OpenBadge";
import {
  describeClosed,
  formatTime,
  getClosedReason,
} from "../utils/serviceHours";
import FoodCard from "../components/FoodCard";
import OpenOrders from "../components/order/tracking/OpenOrders";
import { SUPPORT_CALL, SUPPORT_PHONE } from "../utils/support";
import { usePricing } from "../utils/usePricing";
import {
  buildDefaultItem,
  DEFAULT_ITEM_AVAILABILITY,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getItemUnitPrice,
} from "../utils/orderItems";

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

  const applyAvailabilityState = (latest) => {
    const reason = getClosedReason(latest, new Date());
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

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-4 sm:pt-8 pb-8 sm:pb-16 space-y-6">
        {user?.role !== "admin" && (
          <OpenOrders
            accountId={user?.id}
            cutoffTime={availability?.cutoffTime}
          />
        )}

        <section className="text-center max-w-2xl mx-auto space-y-4">
          <OpenBadge
            isOpen={serviceAvailable}
            until={formattedCutoff}
            reason={message}
          />

          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
            Leyla Fast Food or{" "}
            {/* Joined, like the name of the place. */}
            <span className="whitespace-nowrap">
              3<span className="-ml-[0.09em] text-main">H</span>
            </span>
            <span className="block mt-1 text-base sm:text-xl font-bold text-muted tracking-normal">
              From Tuludimtu to your AASTU block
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

          <div className="grid gap-3 sm:grid-cols-2">
            <a
              href="https://t.me/fetandelivery_aastu"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Join fetan delivery on Telegram (opens in a new tab)"
              className="ui-card ui-row"
            >
              <Send aria-hidden="true" />
              Join our Telegram channel
            </a>
            <a href={SUPPORT_CALL} className="ui-card ui-row">
              <Phone aria-hidden="true" />
              Call {SUPPORT_PHONE}
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
