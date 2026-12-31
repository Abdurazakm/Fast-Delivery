const ADDIS_OFFSET = 3 * 60 * 60 * 1000; // Ethiopia has no summer time.
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const parseTime = (time) => {
  const [hour, minute = 0] = String(time || "").split(":").map(Number);
  return !time || Number.isNaN(hour) || Number.isNaN(minute)
    ? null
    : { hour, minute };
};

/**
 * When food arrives: 1 to 2 hours after ordering closes. "18:00" becomes
 * "7:00 – 8:00 PM".
 */
export function getDeliveryWindow(cutoffTime) {
  const closing = parseTime(cutoffTime);
  if (!closing) return null;

  const [start, end] = [1, 2].map((hours) => {
    const hour = closing.hour + hours;
    return {
      time: `${hour % 12 || 12}:${String(closing.minute).padStart(2, "0")}`,
      half: hour % 24 >= 12 ? "PM" : "AM",
    };
  });
  const startHalf = start.half === end.half ? "" : ` ${start.half}`;
  return `${start.time}${startHalf} – ${end.time} ${end.half}`;
}

/**
 * When the food of one order arrives: "7:00 – 8:00 PM", or "late" after that.
 * Null when we can't tell, such as for food staff ordered after closing.
 */
export function getArrival(cutoffTime, orderedAt, now = Date.now()) {
  const arrival = getDeliveryWindow(cutoffTime);
  const ordered = new Date(orderedAt || now).getTime();
  if (!arrival || Number.isNaN(ordered)) return arrival;

  const { hour, minute } = parseTime(cutoffTime);
  const midnight =
    Math.floor((ordered + ADDIS_OFFSET) / DAY) * DAY - ADDIS_OFFSET;
  const closing = midnight + (hour * 60 + minute) * MINUTE;
  // The whole closing minute is still open.
  if (ordered >= closing + MINUTE) return null;
  return now > closing + 120 * MINUTE ? "late" : arrival;
}
