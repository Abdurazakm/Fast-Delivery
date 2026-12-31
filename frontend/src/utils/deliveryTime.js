/**
 * When food arrives: 1 to 2 hours after ordering closes. "18:00" becomes
 * "7:00 – 8:00 PM".
 */
export function getDeliveryWindow(cutoffTime) {
  const [hour, minute = 0] = String(cutoffTime || "").split(":").map(Number);
  if (!cutoffTime || Number.isNaN(hour) || Number.isNaN(minute)) return null;

  const [start, end] = [hour + 1, hour + 2].map((value) => ({
    time: `${value % 12 || 12}:${String(minute).padStart(2, "0")}`,
    half: value % 24 >= 12 ? "PM" : "AM",
  }));
  const startHalf = start.half === end.half ? "" : ` ${start.half}`;
  return `${start.time}${startHalf} – ${end.time} ${end.half}`;
}
