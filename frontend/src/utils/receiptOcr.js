import { recognizeReceipt } from "./receiptRecognition.js";
export { parseReceiptText } from "./receiptText.js";
import { createReceiptScanner, prepareReceiptImage } from "./receiptScanner";

// The accuracy retry reads the image at full size. That is fine for screenshots,
// but a full-size camera photo can use enough memory to crash a phone.
const MAX_RETRY_EDGE = 4000;

const scanner = createReceiptScanner({
  createWorker: async (logger) => {
    const tesseract = await import("tesseract.js");
    const createWorker =
      tesseract.createWorker || tesseract.default.createWorker;
    return createWorker("eng", 1, { logger });
  },
  prepareImage: prepareReceiptImage,
  prepareOriginal: (file) => prepareReceiptImage(file, MAX_RETRY_EDGE),
});

// Preloading roughly doubles the page's memory. On phones with 2 GB or less, load
// the scanner only once a receipt is chosen. (iPhones do not report memory.)
export const warmReceiptScanner = async () => {
  if (navigator.deviceMemory <= 2) return;
  await scanner.warmup();
};

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    void scanner.dispose();
  });
}

/** OCR stays optional; the accuracy pass never blocks manual submission. */
export function scanReceiptImage(
  imageFile,
  onProgress = () => {},
  options = {},
) {
  return recognizeReceipt(scanner, imageFile, { ...options, onProgress });
}
