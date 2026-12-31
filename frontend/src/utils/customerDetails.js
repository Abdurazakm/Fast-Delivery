// Phone number and address rules used by the order screens.

/** "+251 911 234 567" or "911234567" becomes "0911234567", as far as typed. */
export function toLocalPhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("251")) digits = digits.slice(3);
  if (/^[79]/.test(digits)) digits = `0${digits}`;
  return digits.slice(0, 10);
}

/** The same rule the server uses: 09 or 07, then eight digits. */
export const isValidPhone = (value) => /^0[79]\d{8}$/.test(toLocalPhone(value));

/** How the server stores phone numbers. */
export const toServerPhone = (value) =>
  isValidPhone(value) ? `+251${toLocalPhone(value).slice(1)}` : value;

/** Shows "0911 234 567", also while the number is still being typed. */
export function formatPhone(value) {
  const digits = toLocalPhone(value);
  return [digits.slice(0, 4), digits.slice(4, 7), digits.slice(7)]
    .filter(Boolean)
    .join(" ");
}

/** The number in "Block 14", also when an older address has a room after it. */
export function getBlock(location) {
  const match =
    /^(?:block\s*)?(\d{1,2})(?:[\s,/]+(?:room\b.*|[a-z]?\d[\w-]*))?$/i.exec(
      String(location || "").trim(),
    );
  const block = Number(match?.[1]);
  return block >= 1 && block <= 28 ? block : null;
}

/** Food comes to the block, so a room number that was saved earlier is left out. */
export function toBlockAddress(location) {
  const block = getBlock(location);
  return block ? `Block ${block}` : location || "";
}
