/* global process */
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";

// Manifest entries: { file, provider, reference, amount }. Files are read locally
// and recognized in the browser; this runner never submits payment proofs.
if (!process.argv[2])
  throw new Error("Usage: npm run evaluate:ocr -- path/to/receipts.json");
const manifestPath = resolve(process.argv[2]);
const samples = JSON.parse(await readFile(manifestPath, "utf8"));
if (!Array.isArray(samples) || !samples.length)
  throw new Error("Provide a nonempty array of labeled receipts.");
for (const sample of samples) {
  if (
    typeof sample.file !== "string" ||
    typeof sample.provider !== "string" ||
    typeof sample.reference !== "string" ||
    !sample.reference.trim() ||
    typeof sample.amount !== "number" ||
    !Number.isFinite(sample.amount) ||
    sample.amount <= 0
  ) {
    throw new Error(
      "Every receipt needs a file, provider, expected reference, and positive numeric amount.",
    );
  }
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.goto(process.env.OCR_BASE_URL || "http://localhost:5173");
  const prewarmMs = await page.evaluate(async () => {
    const start = performance.now();
    const { warmReceiptScanner } = await import("/src/utils/receiptOcr.js");
    await warmReceiptScanner();
    return Math.round(performance.now() - start);
  });
  const results = [];
  for (const [index, sample] of samples.entries()) {
    const bytes = await readFile(resolve(dirname(manifestPath), sample.file));
    const observed = await page.evaluate(async (base64) => {
      const { scanReceiptImage } = await import("/src/utils/receiptOcr.js");
      const file = new Blob([
        Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)),
      ]);
      return scanReceiptImage(file);
    }, bytes.toString("base64"));
    // Report correctness, not customer names, receipt text, or transaction IDs.
    results.push({
      sample: index + 1,
      provider: sample.provider,
      success: observed.success,
      referenceExact: observed.reference === sample.reference,
      amountExact: observed.amount === sample.amount,
      needsReview: observed.needsReview ?? true,
      retry: observed.retryAttempted ?? false,
      totalMs: observed.timings?.totalMs ?? null,
    });
  }
  const times = results
    .map((result) => result.totalMs)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const percentile = (p) =>
    times.length ? times[Math.max(0, Math.ceil(times.length * p) - 1)] : null;
  console.log(
    JSON.stringify(
      {
        sampleCount: results.length,
        prewarmMs,
        referenceExactRate:
          results.filter((result) => result.referenceExact).length /
          results.length,
        amountExactRate:
          results.filter((result) => result.amountExact).length /
          results.length,
        bothExactRate:
          results.filter(
            (result) => result.referenceExact && result.amountExact,
          ).length / results.length,
        manualReviewRate:
          results.filter((result) => result.needsReview).length /
          results.length,
        medianMs: percentile(0.5),
        p95Ms: percentile(0.95),
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
