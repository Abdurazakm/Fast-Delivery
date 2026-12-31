// The tracking codes of orders made or opened on this phone, newest first. They
// show the server that an order is ours, which a phone number does not.
const LAST_CODE = "last_order_tracking";
const CODES = "ertib_order_codes";
const MAX_CODES = 10; // The server looks at no more.

const newestFirst = (codes) =>
  [...new Set(codes)].filter(Boolean).slice(0, MAX_CODES);

export function getOrderCodes() {
  const last = localStorage.getItem(LAST_CODE);
  try {
    const codes = JSON.parse(localStorage.getItem(CODES)) || [];
    return newestFirst([last, ...codes]);
  } catch {
    return newestFirst([last]);
  }
}

export function rememberOrderCode(code) {
  const codes = newestFirst([code, ...getOrderCodes()]);
  localStorage.setItem(CODES, JSON.stringify(codes));
  localStorage.setItem(LAST_CODE, code);
}

export const getLastOrderCode = () => localStorage.getItem(LAST_CODE);

/** The server no longer opens this order, so don't open it by itself again. */
export function forgetLastOrder(code) {
  if (getLastOrderCode() === code) localStorage.removeItem(LAST_CODE);
}
