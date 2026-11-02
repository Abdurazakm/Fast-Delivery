import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { parseReceiptText } from "../src/utils/receiptText.js";
import { recognizeReceipt } from "../src/utils/receiptRecognition.js";

const require = createRequire(import.meta.url);
const { parseReceiptText: parseBackend } = require("../../backend/src/utils/receiptParser.js");

// Synthetic OCR transcripts reproduce parser failures, not real-image accuracy.
const fixtures = [
  ["Transaction No.: FT26102AB9X7", "FT26102AB9X7"],
  ["Transaction Number: FT26102AB9X7", "FT26102AB9X7"],
  ["Transaction ID: FT26102AB9X7", "FT26102AB9X7"],
  ["Reference Number: FT26102AB9X7", "FT26102AB9X7"],
  ["Reference No.: FT26102AB9X7", "FT26102AB9X7"],
  ["Reference ID: FT26102AB9X7", "FT26102AB9X7"],
  ["Transaction Reference Number: FT26102AB9X7", "FT26102AB9X7"],
  ["Transaction Ref. No.: FT26102AB9X7", "FT26102AB9X7"],
  ["Txn No.: FT26102AB9X7", "FT26102AB9X7"],
  ["Txn Ref: FT26102AB9X7", "FT26102AB9X7"],
  ["Voucher No.: FT26102AB9X7", "FT26102AB9X7"],
  ["Reference Number\nFT26102AB9X7", "FT26102AB9X7"],
  ["Transaction # FT26102AB9X7", "FT26102AB9X7"],
  ["FT26102AB9X7", "FT26102AB9X7"],
  ["FT1234567890AB7", "FT1234567890AB7"],
  ["Transaction ID: FT26102AB9X7. Reason: MB Transfer", "FT26102AB9X7"],
  ["FT26102AB9X7.", "FT26102AB9X7"],
  ["Reference: AB12-CD3456.\nReason: transfer", "AB12-CD3456"],
  ["Transaction ID: T261102.1200.A12345. Reason: transfer", "T261102.1200.A12345"],
  ["Reference: AB12.CD3456", "AB12.CD3456"],
  ["Transaction No.: T261102.1200.A12345", "T261102.1200.A12345"],
  ["Transaction No.: T261102 . 1200 . A12345", "T261102.1200.A12345"],
  ["Transaction No.: T261102.1200.\nA12345", "T261102.1200.A12345"],
  ["Reference: AB12-CD3456", "AB12-CD3456"],
  ["Transaction Number: 123456789012", "123456789012"],
  ["Reference: AB01OI23", "AB01OI23"], // Never substitute similar-looking characters.
  ["Reference: ab123456", "ab123456"],
  ["Reference Number: FT26102AB9X7\nTransaction ID: FT26102AB9X7", "FT26102AB9X7"],
  ["Reference Number: FT26102AB9X7\nTransaction ID: FT26102AB9X8", ""],
  ["Reference Number:\nAmount: 275 ETB", ""],
  ["Transaction No.: pending", ""],
  ["Account Number: 1000123456789\nPhone: 0911234567", ""],
  ["Reference: 275.00", ""],
  ["Transaction ID: 2026-11-02", ""],
  ["Reference: FT26102AB9X7/89", ""], // Never truncate an unfamiliar code.
  ["Reference: FT26102AB9X7-", ""],
  ["Reference: FT26102AB9X7..", ""],
  ["FT" + "1".repeat(45), ""],
];

for (const [line, reference] of fixtures) {
  test(`reference parsing: ${line}`, () => {
    for (const parse of [parseReceiptText, parseBackend]) {
      const result = parse(`CBE\n${line}\nAmount: 275.00 ETB`);
      assert.equal(result.reference || "", reference);
      assert.equal(result.amount, 275);
    }
  });
}

for (const [line, reference] of fixtures.filter(([, value]) => value)) {
  test(`confident complete reference stays one pass: ${line}`, async () => {
    let scans = 0;
    const result = await recognizeReceipt({ scan: async () => {
      scans++;
      return { text: `CBE\n${line}\nAmount: 275 ETB`, confidence: 95, resized: true };
    } }, "file");
    assert.equal(scans, 1);
    assert.equal(result.reference, reference);
    assert.equal(result.amount, 275);
    assert.equal(result.needsReview, false);
  });
}

test("missing transaction number retains amount and explains the missing field", async () => {
  const result = await recognizeReceipt({ scan: async () => ({
    text: "CBE\nAccount Number: 1000123456789\nAmount: 275 ETB", confidence: 95, resized: false,
  }) }, "file");
  assert.equal(result.reference, "");
  assert.equal(result.amount, 275);
  assert.equal(result.rawText, "");
  assert.match(result.reviewWarning, /amount was read, but the transaction number/);
});

test("CBE narrative uses the transfer amount, not debit total including fees", () => {
  const receipt = "Commercial Bank of Ethiopia\nETB 450.00 has been debited with transaction ID:\nFT26102AB9X7. Reason: MB Transfer\nTotal Amount Debited: ETB450.61 with\nService Charge of ETB0.50, VAT (15%) of ETB0.08.";
  for (const parse of [parseReceiptText, parseBackend]) {
    assert.equal(parse(receipt).reference, "FT26102AB9X7");
    assert.equal(parse(receipt).amount, 450);
  }
});

const referenceRegion = { x0: 10, y0: 20, x1: 400, y1: 45 };
function measuredReference(reference, confidence, extra = {}) {
  return {
    text: `CBE\nTransaction ID: ${reference}.\nAmount: 275 ETB`,
    confidence: 95,
    resized: false,
    lines: [{ bbox: referenceRegion, words: [{ text: `${reference}.`, confidence, bbox: { x0: 10, y0: 20, x1: 160, y1: 45 } }] }],
    ...extra,
  };
}

test("low confidence on the reference triggers only a focused retry and preserves amount", async () => {
  const calls = [];
  const readings = [measuredReference("FT12345AB0", 43), measuredReference("FT12345AB8", 92, { text: "FT12345AB8. Reason: transfer Amount: 999 ETB" })];
  const stages = [];
  const result = await recognizeReceipt({ scan: async (file, options) => {
    calls.push({ file, options });
    return readings.shift();
  } }, "original-file", { onStage: (stage) => stages.push(stage) });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].file, "original-file");
  assert.deepEqual(calls[1].options.referenceRegion, referenceRegion);
  assert.deepEqual(stages, ["initial", "reference"]);
  assert.equal(result.reference, "FT12345AB8");
  assert.equal(result.referenceConfidence, 92);
  assert.equal(result.amount, 275);
  assert.equal(result.rawText, "");
  assert.equal(result.needsReview, false);
});

test("uncertain focused results leave the reference blank and keep the amount", async () => {
  let calls = 0;
  const result = await recognizeReceipt({ scan: async () => measuredReference("FT12345AB0", ++calls === 1 ? 43 : 65) }, "file");
  assert.equal(calls, 2);
  assert.equal(result.reference, "");
  assert.equal(result.amount, 275);
  assert.equal(result.needsReview, true);
  assert.equal(result.rawText, "");
});

test("confident reference words do not add a retry", async () => {
  let calls = 0;
  const result = await recognizeReceipt({ scan: async () => { calls++; return measuredReference("FT12345AB0", 93); } }, "file");
  assert.equal(calls, 1);
  assert.equal(result.reference, "FT12345AB0");
});

test("a low confidence reference with no region is not trusted from the page average", async () => {
  const result = await recognizeReceipt({ scan: async () => measuredReference("FT12345AB0", 43, {
    lines: [{ words: [{ text: "FT12345AB0.", confidence: 43 }] }],
  }) }, "file");
  assert.equal(result.reference, "");
  assert.equal(result.amount, 275);
  assert.equal(result.attempts, 1);
});

test("focused retry failure does not restore the unreliable initial reference", async () => {
  let calls = 0;
  const result = await recognizeReceipt({ scan: async () => {
    if (++calls === 2) throw new Error("Failed to prepare region");
    return measuredReference("FT12345AB0", 43);
  } }, "file");
  assert.equal(result.reference, "");
  assert.equal(result.amount, 275);
  assert.equal(result.attempts, 2);
  assert.equal(result.needsReview, true);
});

test("cancelling a focused retry publishes no late fields", async () => {
  const controller = new AbortController();
  const result = await recognizeReceipt({ scan: async (file, options) => {
    if (options.referenceRegion) controller.abort();
    return measuredReference("FT12345AB0", options.referenceRegion ? 95 : 43);
  } }, "file", { signal: controller.signal });
  assert.equal(result.success, false);
  assert.equal(result.cancelled, true);
  assert.equal(result.reference, "");
});
