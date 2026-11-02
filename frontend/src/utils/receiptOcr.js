import { recognizeReceipt } from "./receiptRecognition.js";
export { parseReceiptText } from "./receiptText.js";
import { createReceiptScanner, prepareReceiptImage } from "./receiptScanner";

const scanner = createReceiptScanner({
  createWorker: async (logger) => {
    const tesseract = await import("tesseract.js");
    const createWorker =
      tesseract.createWorker || tesseract.default.createWorker;
    return createWorker("eng", 1, { logger });
  },
  prepareImage: prepareReceiptImage,
});

export const warmReceiptScanner = () => scanner.warmup();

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
