import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Phone, Send } from "lucide-react";
import API from "../api";
import Toast from "./Toast";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";
import OpenCard from "../components/OpenCard";
import FoodCard from "../components/FoodCard";
import OpenOrders from "../components/order/tracking/OpenOrders";
import { SUPPORT_CALL, SUPPORT_PHONE } from "../utils/support";
import { usePricing } from "../utils/usePricing";
import { useOpenStatus } from "../utils/useOpenStatus";
import {
  buildDefaultItem,
  FOOD_TYPE_LABELS,
  FOOD_TYPES,
  getItemUnitPrice,
} from "../utils/orderItems";

export default function Home({ user: appUser, availability, serverOffsetMs }) {
  const [user, setUser] = useState(null);
  const [userLoadFailed, setUserLoadFailed] = useState(false);
  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const pricing = usePricing();
  const { status, itemAvailability } = useOpenStatus(availability, serverOffsetMs);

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

  const handleOrderClick = (foodId) => {
    if (itemAvailability[foodId] === false && user?.role !== "admin") {
      setToast({
        message: `${FOOD_TYPE_LABELS[foodId] || "This food"} is sold out.`,
        type: "error",
      });
      return;
    }

    if (!status.isOpen && user?.role !== "admin") {
      setToast({
        message: [status.title, status.text].filter(Boolean).join(" • "),
        type: "error",
      });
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
          <OpenCard
            status={status}
            title={
              <>
                Leyla Fast Food or{" "}
                {/* Joined, like the name of the place. */}
                <span className="whitespace-nowrap">
                  3<span className="-ml-[0.09em] text-main">H</span>
                </span>
              </>
            }
            text="From Tuludimtu to AASTU student blocks"
          />

          <div className="food-grid text-left">
            {FOOD_TYPES.map((foodType) => (
              <FoodCard
                key={foodType}
                foodType={foodType}
                price={getItemUnitPrice(buildDefaultItem(foodType), pricing)}
                soldOut={
                  itemAvailability[foodType] === false && user?.role !== "admin"
                }
                closed={!status.isOpen && user?.role !== "admin"}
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
