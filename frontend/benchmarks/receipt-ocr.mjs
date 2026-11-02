import { chromium } from "@playwright/test";

// Run with the frontend dev server running. Synthetic receipts only; no uploads.
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.goto("http://localhost:5173");
  const results = await page.evaluate(async () => {
    const {
      default: { createWorker },
    } = await import("/node_modules/tesseract.js/dist/tesseract.esm.min.js");
    const { scanReceiptImage, warmReceiptScanner, parseReceiptText } =
      await import("/src/utils/receiptOcr.js");
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 3200;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 2400, 3200);
    ctx.fillStyle = "black";
    ctx.font = "80px Arial";
    [
      "Telebirr",
      "Payment successful",
      "Transaction ID: T261102.1200.A12345",
      "Amount: 275.00 ETB",
      "Date: 2026-11-02",
    ].forEach((text, index) => ctx.fillText(text, 120, 280 + index * 220));
    const image = await new Promise((resolve) => canvas.toBlob(resolve));
    const output = {
      fixture: "Synthetic 2400x3200 receipt, desktop Chromium",
      baseline: [],
      optimized: [],
    };
    for (let index = 0; index < 2; index++) {
      const start = performance.now();
      const worker = await createWorker("eng");
      const ready = performance.now();
      const result = await worker.recognize(image);
      await worker.terminate();
      const parsed = parseReceiptText(result.data.text);
      output.baseline.push({
        setupMs: Math.round(ready - start),
        totalMs: Math.round(performance.now() - start),
        reference: parsed.reference,
        amount: parsed.amount,
      });
    }
    const warmStart = performance.now();
    await warmReceiptScanner();
    output.prewarmMs = Math.round(performance.now() - warmStart);
    for (let index = 0; index < 3; index++) {
      const result = await scanReceiptImage(image);
      output.optimized.push({
        success: result.success,
        attempts: result.attempts,
        confidence: result.confidence,
        needsReview: result.needsReview,
        ...result.timings,
        reference: result.reference,
        amount: result.amount,
      });
    }
    return output;
  });
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
