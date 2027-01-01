// The server decides with the same rule in serviceAvailability.js: Addis Ababa
// time, and the whole closing minute is still open.
const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Addis_Ababa",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function getAddisTime(date) {
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return {
    day: parts.weekday,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const getMinutes = (time) => {
  const [hour, minute = 0] = String(time || "").split(":").map(Number);
  return time && !Number.isNaN(hour + minute) ? hour * 60 + minute : null;
};

/** "18:00" becomes "6:00 PM". */
export function formatTime(time) {
  const minutes = getMinutes(time);
  if (minutes === null) return "";
  const hour = Math.floor(minutes / 60) % 24;
  const half = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${half}`;
}

/**
 * Why nobody can order now: "paused", "day" or "time", or null while ordering
 * is open. Open when we don't know, because the server checks again.
 */
export function getClosedReason(availability, now = new Date()) {
  if (!availability) return null;
  if (availability.isTemporarilyClosed) return "paused";

  const { day, minutes } = getAddisTime(now);
  const { weeklyDays, cutoffTime } = availability;
  if (Array.isArray(weeklyDays) && !weeklyDays.includes(day)) return "day";

  const closing = getMinutes(cutoffTime);
  return closing !== null && minutes > closing ? "time" : null;
}

const LAST_HOUR = 60;

/**
 * Open until when, or why not. `isKnown` is false until we have asked, and
 * `minutesLeft` is there only in the last hour.
 */
export function getOpenStatus(availability, now = new Date()) {
  const reason = getClosedReason(availability, now);
  if (reason) {
    return { isKnown: true, isOpen: false, ...describeClosed(reason, availability) };
  }
  const closing = getMinutes(availability?.cutoffTime);
  const left = closing === null ? Infinity : closing - getAddisTime(now).minutes;
  return {
    isKnown: Boolean(availability),
    isOpen: true,
    until: formatTime(availability?.cutoffTime),
    // The whole closing minute is still open.
    minutesLeft: left < LAST_HOUR ? Math.max(left, 1) : null,
  };
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The reason of getClosedReason, as a title and at most one short line. */
export function describeClosed(reason, availability) {
  if (reason === "paused") {
    return { title: "Closed for now", text: availability.tempCloseReason || "" };
  }
  if (reason === "day") {
    const days = WEEK.filter((day) => availability.weeklyDays.includes(day));
    return {
      title: "Closed today",
      text: days.length > 0 ? `Open ${days.join(", ")}` : "",
    };
  }
  return {
    title: "Closed for today",
    text: `Ordering closes at ${formatTime(availability.cutoffTime)}`,
  };
}
