import { useEffect, useState } from "react";
import API from "../api";
import { getSocket } from "../socket";

// The prices this visit has seen, so the next page can open at once.
let knownPricing = null;
export const getKnownPricing = () => knownPricing;
export const keepPricing = (prices) => {
  knownPricing = { ...knownPricing, ...prices };
  return knownPricing;
};

/** Today's prices from the server, kept current while the page is open. */
export function usePricing() {
  const [pricing, setPricing] = useState(getKnownPricing);

  useEffect(() => {
    let isMounted = true;
    API.get("/orders/pricing")
      .then((res) => {
        if (isMounted && res.data) setPricing(keepPricing(res.data));
      })
      .catch((err) => console.error("Failed to load prices:", err));

    const socket = getSocket();
    const handlePricingUpdated = (payload) => {
      if (payload) setPricing(keepPricing(payload));
    };
    socket.on("pricing:updated", handlePricingUpdated);

    return () => {
      isMounted = false;
      socket.off("pricing:updated", handlePricingUpdated);
    };
  }, []);

  return pricing;
}
