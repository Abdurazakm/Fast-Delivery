const DEVICE = "ertib_device";

/**
 * A random name for this phone. With it the server recognises the phone that
 * made or opened an order, so that phone can always open it again.
 */
export function getDeviceId() {
  const saved = localStorage.getItem(DEVICE);
  if (saved) return saved;

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(DEVICE, id);
  return id;
}
