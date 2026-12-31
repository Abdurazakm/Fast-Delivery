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
    <section className="ow-card track-line" aria-label="Notifications">
      {state === "on" ? <Check aria-hidden="true" /> : <BellRing aria-hidden="true" />}
      <p aria-live="polite">
        <b>
          {state === "on"
            ? "We'll tell you when your food is here"
            : "Know when your food is here"}
        </b>
      </p>
      {state !== "on" && (
        <button
          type="button"
          className="track-small-button"
          onClick={turnOn}
          disabled={state === "asking"}
        >
          {state === "asking" ? "Wait…" : "Tell me"}
        </button>
      )}
    </section>
  );
}
