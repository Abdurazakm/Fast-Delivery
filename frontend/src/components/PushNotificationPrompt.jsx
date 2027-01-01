import { useEffect, useState } from "react";
import { BellRing, Check } from "lucide-react";
import {
  enablePushNotificationsNow,
  getPushNotificationStatus,
} from "../pushNotifications";

/** Offers news about the order, only on phones where it can be turned on. */
export default function PushNotificationPrompt() {
  const [state, setState] = useState("hidden");

  useEffect(() => {
    getPushNotificationStatus()
      .then(({ supported, permission }) => {
        if (supported && permission === "default") setState("off");
      })
      .catch(() => {});
  }, []);

  const turnOn = async () => {
    setState("asking");
    const { enabled } = await enablePushNotificationsNow();
    if (enabled) setState("on");
    else setState(Notification.permission === "default" ? "off" : "hidden");
  };

  if (state === "hidden") return null;
  return (
    <section className="ui-card track-line" aria-label="Notifications">
      {state === "on" ? <Check aria-hidden="true" /> : <BellRing aria-hidden="true" />}
      <p aria-live="polite">
        <b>
          {state === "on"
            ? "Order alerts are on"
            : "Order alerts"}
        </b>
      </p>
      {state !== "on" && (
        <button
          type="button"
          className="ui-button"
          onClick={turnOn}
          disabled={state === "asking"}
        >
          {state === "asking" ? "Wait…" : "Turn on"}
        </button>
      )}
    </section>
  );
}
