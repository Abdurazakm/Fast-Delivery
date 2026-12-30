import { useEffect, useState } from "react";
import API from "../api";
import { getSocket } from "../socket";

/** Today's prices from the server, kept current while the page is open. */
export function usePricing() {
  const [pricing, setPricing] = useState(null);

  useEffect(() => {
    let isMounted = true;
    API.get("/orders/pricing")
      .then((res) => {
        if (isMounted && res.data) setPricing(res.data);
      })
      .catch((err) => console.error("Failed to load prices:", err));

    const socket = getSocket();
    const handlePricingUpdated = (payload) => {
      if (payload) setPricing((prev) => ({ ...(prev || {}), ...payload }));
    };
    socket.on("pricing:updated", handlePricingUpdated);

    return () => {
      isMounted = false;
      socket.off("pricing:updated", handlePricingUpdated);
    };
  }, []);

  return pricing;
}
