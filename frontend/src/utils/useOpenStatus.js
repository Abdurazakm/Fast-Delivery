import { useEffect, useState } from "react";
import API from "../api";
import { getSocket } from "../socket";
import { DEFAULT_ITEM_AVAILABILITY } from "./orderItems";
import { getOpenStatus } from "./serviceHours";

/**
 * Whether people can order now, and which food is on sale. Follows the clock
 * and what staff change, so a page left open never says "Open" too long.
 */
export function useOpenStatus(known, serverOffsetMs = 0) {
  const [latest, setLatest] = useState(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const { data } = await API.get("/availability");
        if (!stopped) setLatest(data);
      } catch {
        // Open when we can't tell: the server checks again.
        if (!stopped) setLatest((current) => current ?? {});
      }
    };
    load();

    const socket = getSocket();
    const onUpdated = (payload) => (payload ? setLatest(payload) : load());
    socket.on("availability:updated", onUpdated);
    return () => {
      stopped = true;
      socket.off("availability:updated", onUpdated);
    };
  }, []);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const availability = latest ?? known;
  return {
    status: getOpenStatus(availability, new Date(now + serverOffsetMs)),
    itemAvailability: {
      ...DEFAULT_ITEM_AVAILABILITY,
      ...availability?.itemAvailability,
    },
  };
}
