import { parseReceiptText } from "./receiptText.js";

// A conservative retry heuristic, NOT a calibrated probability of correctness.
// Validate this cutoff against representative real receipts before tuning it.
export const MIN_OCR_CONFIDENCE = 80;

function plausibleReference(value) {
  // Broad shape check: unfamiliar bank formats remain editable, never rejected
  // as payments. Avoid silently repairing O/0, I/1, punctuation, or other digits.
  return (
    typeof value === "string" &&
    value.length >= 6 &&
    value.length <= 40 &&
    /^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/.test(value) &&
    ((/[A-Za-z]/.test(value) && /[0-9]/.test(value)) ||
      /^[0-9]{8,40}$/.test(value))
  );
}

function assess(reading) {
  const parsed = parseReceiptText(reading.text);
  const referenceValid = plausibleReference(parsed.reference);
  const amountValid = Number.isFinite(parsed.amount) && parsed.amount > 0;
  const confident =
    Number.isFinite(reading.confidence) &&
    reading.confidence >= MIN_OCR_CONFIDENCE;
  const matchesReference = (word) => word.text?.replace(/\.$/, "").toUpperCase() === parsed.reference.toUpperCase();
  const referenceLine = (reading.lines || []).find((line) => (line.words || []).some(matchesReference));
  const referenceWord = referenceLine?.words.find(matchesReference);
  const referenceConfident = confident && (!referenceWord ||
    (Number.isFinite(referenceWord.confidence) && referenceWord.confidence >= MIN_OCR_CONFIDENCE));
  return {
    ...reading,
    parsed,
    referenceValid,
    amountValid,
    confident,
    referenceConfident,
    referenceConfidence: referenceWord?.confidence ?? reading.confidence,
    referenceRegion: referenceLine?.bbox || referenceWord?.bbox,
    needsReview:
      !referenceValid ||
      !referenceConfident ||
      !amountValid ||
      !confident ||
      parsed.provider === "unknown",
  };
}

export async function recognizeReceipt(
  scanner,
  file,
  { signal, onProgress = () => {}, onStage = () => {} } = {},
) {
  const started = performance.now();
  try {
    onStage("initial");
    const first = assess(await scanner.scan(file, { signal, onProgress }));
    signal?.throwIfAborted();
    let second;
    let referenceRetry;
    let retryFailed = false;
    // Repeating an unchanged original image cannot recover detail. Limit to one
    // extra pass, reuse the same worker, and preserve cancellation throughout.
    const canFocusReference = first.referenceValid && !first.referenceConfident &&
      first.confident && first.amountValid && first.parsed.provider !== "unknown" && first.referenceRegion;
    if (canFocusReference) {
      onStage("reference");
      try {
        referenceRetry = assess(await scanner.scan(file, {
          signal, onProgress, referenceRegion: first.referenceRegion,
        }));
      } catch (error) {
        if (signal?.aborted || error?.name === "AbortError") throw error;
        retryFailed = true;
      }
    } else if (first.needsReview && first.resized) {
      onStage("original");
      try {
        second = assess(
          await scanner.scan(file, { signal, onProgress, original: true }),
        );
      } catch (error) {
        if (signal?.aborted || error?.name === "AbortError") throw error;
        retryFailed = true;
      }
    }
    signal?.throwIfAborted();
    const conflicts = [];
    if (second) {
      if (
        first.referenceValid &&
        second.referenceValid &&
        first.parsed.reference.toUpperCase() !==
          second.parsed.reference.toUpperCase()
      ) {
        conflicts.push("reference");
      }
      if (
        first.amountValid &&
        second.amountValid &&
        first.parsed.amount !== second.parsed.amount
      ) {
        conflicts.push("amount");
      }
      if (
        first.parsed.provider !== "unknown" &&
        second.parsed.provider !== "unknown" &&
        first.parsed.provider !== second.parsed.provider
      )
        conflicts.push("provider");
    }
    // Only use confidently read fields; conflicting values are left for the
    // customer to enter, even when the original pass has a higher mean score.
    const readings = [second, first].filter(Boolean);
    const referenceReading = [referenceRetry, ...readings].filter(Boolean).find(
      (value) => value.referenceConfident && value.referenceValid,
    );
    const amountReading = readings.find(
      (value) => value.confident && value.amountValid,
    );
    const preferred =
      readings.find((value) => !value.needsReview) || second || first;
    const reference = conflicts.includes("reference")
      ? ""
      : referenceReading?.parsed.reference || "";
    const amount = conflicts.includes("amount")
      ? null
      : (amountReading?.parsed.amount ?? null);
    const needsReview =
      conflicts.length > 0 ||
      !reference ||
      amount === null ||
      preferred.parsed.provider === "unknown" ||
      retryFailed;
    let reviewWarning = null;
    if (conflicts.length) {
      const labels = {
        reference: "transaction reference",
        amount: "amount",
        provider: "payment provider",
      };
      reviewWarning = `Readings disagreed on the ${conflicts.map((field) => labels[field]).join(" and ")}. Check the original receipt and enter the correct details, or submit the screenshot for review.`;
    } else if (!reference && amount !== null) {
      reviewWarning =
        "The amount was read, but the transaction number could not be read confidently. Enter it from the original receipt, or submit the screenshot for our team to check.";
    } else if (needsReview) {
      reviewWarning =
        "Some payment details could not be read confidently. Check the original receipt, enter the details, or submit the screenshot for review.";
    }
    return {
      success: true,
      ...preferred.parsed,
      reference,
      amount,
      date:
        preferred.parsed.date ||
        referenceReading?.parsed.date ||
        first.parsed.date,
      isOldDate: readings.some((value) => value.parsed.isOldDate),
      dateWarning:
        [
          ...new Set(
            readings.map((value) => value.parsed.dateWarning).filter(Boolean),
          ),
        ].join(" ") || null,
      // The server reparses rawText as a fallback. Do not let that resurrect a
      // rejected/conflicting value when a field is deliberately left empty.
      rawText: needsReview || referenceRetry ? "" : preferred.parsed.rawText,
      confidence: preferred.confidence,
      referenceConfidence: referenceReading?.referenceConfidence ?? null,
      needsReview,
      conflicts,
      reviewWarning,
      retryAttempted: Boolean(second || referenceRetry) || retryFailed,
      attempts: second || referenceRetry || retryFailed ? 2 : 1,
      timings: {
        queueMs: first.timings?.queueMs || 0,
        preparationMs:
          (first.timings?.preparationMs || 0) +
          ((second || referenceRetry)?.timings?.preparationMs || 0),
        recognitionMs:
          (first.timings?.recognitionMs || 0) +
          ((second || referenceRetry)?.timings?.recognitionMs || 0),
        totalMs: Math.round(performance.now() - started),
      },
    };
  } catch (error) {
    return {
      success: false,
      cancelled: signal?.aborted || error?.name === "AbortError",
      error: error?.message || "Could not read this receipt.",
      ...parseReceiptText(""),
    };
  }
}
