// How customers reach us, in one place.
export const SUPPORT_CALL = "tel:+251954724664";
export const SUPPORT_PHONE = "0954 724 664";

export const SUPPORT_TELEGRAM = "ABDURAZACQ";

/** Opens a chat with us, with `text` ready to send. */
export const getTelegramLink = (text) =>
  `https://t.me/${SUPPORT_TELEGRAM}?text=${encodeURIComponent(text)}`;
