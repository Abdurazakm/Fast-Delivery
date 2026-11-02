import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { recognizeReceipt } from "../src/utils/receiptRecognition.js";
import { parseReceiptText } from "../src/utils/receiptText.js";

const require = createRequire(import.meta.url);
const {
  parseReceiptText: parseBackend,
} = require("../../backend/src/utils/receiptParser.js");
const text = (amount = "275.00", reference = "T261102.1200.A12345") =>
  `Telebirr Transaction ID: ${reference}\nAmount: ${amount} ETB`;
const reading = (value = text(), options = {}) => ({
  text: value,
  confidence: 95,
  resized: true,
  ...options,
});
function fixture(...results) {
  const calls = [];
  return {
    calls,
    scan: async (file, options) => {
      calls.push({ file, ...options });
      const result = results.shift();
      if (result instanceof Error) throw result;
      assert.ok(result, "Unexpected additional recognition pass");
      return result;
    },
  };
}

test("clear readings retain one-pass speed", async () => {
  const scanner = fixture(reading());
  const result = await recognizeReceipt(scanner, "original-file");
  assert.equal(scanner.calls.length, 1);
  assert.equal(result.amount, 275);
  assert.equal(result.reference, "T261102.1200.A12345");
  assert.equal(result.needsReview, false);
  assert.ok(result.rawText);
});

for (const uncertain of [
  reading("Telebirr Amount: 275.00 ETB"),
  reading("Telebirr Transaction ID: T261102.1200.A12345"),
  reading(text("275", "ID")),
  reading(text(), { confidence: 40 }),
  reading(text(), { confidence: null }),
]) {
  test(`uncertain reading retries original: ${uncertain.confidence}/${uncertain.text}`, async () => {
    const scanner = fixture(uncertain, reading());
    const stages = [];
    const result = await recognizeReceipt(scanner, "original-file", {
      onStage: (stage) => stages.push(stage),
    });
    assert.equal(scanner.calls.length, 2);
    assert.equal(scanner.calls[1].original, true);
    assert.equal(scanner.calls[1].file, "original-file");
    assert.deepEqual(stages, ["initial", "original"]);
    assert.equal(result.amount, 275);
    assert.equal(result.reference, "T261102.1200.A12345");
    assert.equal(result.needsReview, false);
  });
}

test("conflicting amounts are blank and cannot return via raw-text fallback", async () => {
  const scanner = fixture(
    reading(text("275"), { confidence: 50 }),
    reading(text("875")),
  );
  const result = await recognizeReceipt(scanner, "file");
  assert.equal(result.amount, null);
  assert.deepEqual(result.conflicts, ["amount"]);
  assert.equal(result.reference, "T261102.1200.A12345");
  assert.equal(result.rawText, "");
  assert.match(result.reviewWarning, /disagreed/);
  assert.equal(parseBackend(result.rawText).amount, null);
});

test("conflicting references are not chosen based on the higher confidence score", async () => {
  const scanner = fixture(
    reading(text("275", "FT1234567890"), { confidence: 70 }),
    reading(text("275", "FT1234567898")),
  );
  const result = await recognizeReceipt(scanner, "file");
  assert.equal(result.reference, "");
  assert.equal(result.amount, 275);
  assert.equal(result.rawText, "");
  assert.deepEqual(result.conflicts, ["reference"]);
});

test("uncertain original-sized images do not repeat an identical scan", async () => {
  const scanner = fixture(reading(text(), { confidence: 60, resized: false }));
  const result = await recognizeReceipt(scanner, "file");
  assert.equal(scanner.calls.length, 1);
  assert.equal(result.needsReview, true);
  assert.equal(result.reference, "");
  assert.equal(result.amount, null);
});

test("a poor original reading stops after one retry", async () => {
  const scanner = fixture(
    reading("unreadable"),
    reading("unreadable", { confidence: 20 }),
  );
  const result = await recognizeReceipt(scanner, "file");
  assert.equal(scanner.calls.length, 2);
  assert.equal(result.needsReview, true);
  assert.equal(result.rawText, "");
});

test("retry failure preserves usable first-pass fields and requests review", async () => {
  const scanner = fixture(
    reading("Telebirr Amount: 275.00 ETB"),
    new Error("recognition failed"),
  );
  const result = await recognizeReceipt(scanner, "file");
  assert.equal(result.amount, 275);
  assert.equal(result.needsReview, true);
  assert.equal(result.attempts, 2);
  assert.equal(result.rawText, "");
});

test("combining recovered fields retains the first reading's date warning", async () => {
  const scanner = fixture(
    reading("Telebirr Transaction ID: T200101.1200.A12345"),
    reading("Telebirr Amount: 275.00 ETB"),
  );
  const result = await recognizeReceipt(scanner, "file");
  assert.equal(result.reference, "T200101.1200.A12345");
  assert.equal(result.amount, 275);
  assert.equal(result.isOldDate, true);
  assert.match(result.dateWarning, /2020-01-01/);
});

test("cancellation during retry never publishes the first reading", async () => {
  const controller = new AbortController();
  const scanner = fixture(reading("Telebirr Amount: 275.00 ETB"));
  const originalScan = scanner.scan;
  scanner.scan = async (file, options) => {
    if (options.original) {
      controller.abort();
      throw controller.signal.reason;
    }
    return originalScan(file, options);
  };
  const result = await recognizeReceipt(scanner, "file", {
    signal: controller.signal,
  });
  assert.equal(result.success, false);
  assert.equal(result.cancelled, true);
  assert.equal(result.amount, null);
});

// Forty text fixtures exercise parsing, not real-image accuracy. Frontend and
// backend must agree before any raw-text fallback reaches payment-proof handling.
for (const label of [
  "Amount",
  "Transferred Amount",
  "Paid Amount",
  "Total",
  "ETB",
]) {
  for (const [value, expected] of [
    ["275", 275],
    ["275.50", 275.5],
    ["1250", 1250],
    ["1250.50", 1250.5],
    ["1,250.50", 1250.5],
    ["12,345,678.90", 12345678.9],
    ["12,50", null],
    ["275.OO", null],
  ]) {
    test(`synthetic amount parsing: ${label}: ${value}`, () => {
      const raw = `Commercial Bank of Ethiopia\nTransaction ID: FT1234567890\n${label}: ${value}`;
      for (const parser of [parseReceiptText, parseBackend]) {
        assert.equal(parser(raw).amount, expected);
        assert.equal(parser(raw).reference, "FT1234567890");
      }
    });
  }
}
