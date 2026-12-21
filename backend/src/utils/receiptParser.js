// Read reference labels before falling back to recognizable code shapes. Keep
// characters exactly as OCR read them; never guess O/0, I/1 or missing digits.
function extractTransactionReference(rawText) {
  const candidates = new Map();
  const add = (value) => {
    if (!value || value.length < 6 || value.length > 40) return;
    const mixed = /^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/.test(value) &&
      /[A-Za-z]/.test(value) && /[0-9]/.test(value);
    const numeric = /^[0-9]{8,40}$/.test(value);
    if (mixed || numeric) candidates.set(value.toUpperCase(), value);
  };

  // Payment SMS links carry the reference. A CBE link id is the reference
  // (FT and 10 characters) followed by the last 8 digits of the account.
  const source = rawText.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ")
    .replace(/\bhttps?:\/\/\S*cbe\.com\.et\S*?[?&]id=(FT[A-Za-z0-9]{10})(?:[0-9]{8})?(?![A-Za-z0-9])\S*/gi, (link, reference) => {
      add(reference);
      return " ";
    })
    .replace(/\bhttps?:\/\/\S*ethiotelecom\.et\/receipt\/([A-Za-z0-9]{6,40})(?![A-Za-z0-9])\S*/gi, (link, reference) => {
      add(reference);
      return " ";
    });

  const identifier = String.raw`(?:number|no\.?|id)`;
  const referenceLabel = String.raw`(?:reference|ref\.?)(?:\s*${identifier})?`;
  // "Your transaction number is ..." appears in Telebirr SMS; the Telebirr
  // receipt page labels the transaction number "Invoice No.".
  const labels = new RegExp(
    String.raw`\b(?:transaction\s*(?:${referenceLabel}|${identifier}|#)|txn\s*(?:${referenceLabel}|${identifier}|#)|voucher\s*${identifier}|invoice\s*${identifier}|${referenceLabel})(?:\s+is)?(?![A-Za-z])[\s.:#=\-]*`,
    "gi",
  );
  for (const label of source.matchAll(labels)) {
    const valueText = source.slice(label.index + label[0].length);
    // Spaces around the separators of a complete dotted reference are layout,
    // not inferred characters. Leave other split/ambiguous tokens for review.
    // A period followed by whitespace/end is sentence punctuation, not ID data.
    const dotted = valueText.match(/^T\d{6}\s*\.\s*\d{4}\s*\.\s*[A-Za-z0-9]+(?![A-Za-z0-9/-]|\.(?!\s|$))/i);
    const token = valueText.match(/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*(?![A-Za-z0-9/-]|\.(?!\s|$))/);
    add(dotted ? dotted[0].replace(/\s/g, "") : token?.[0]);
  }

  // Without an explicit transaction label, only use recognizable prefixes;
  // never select arbitrary numbers such as a phone, account or amount.
  for (const match of source.matchAll(/\bT\d{6}\s*\.\s*\d{4}\s*\.\s*[A-Za-z0-9]+(?![A-Za-z0-9/-]|\.(?!\s|$))/gi)) {
    add(match[0].replace(/\s/g, ""));
  }
  for (const match of source.matchAll(/\bFT[A-Za-z0-9]{6,38}(?![A-Za-z0-9/-]|\.(?!\s|$))/gi)) {
    add(match[0]);
  }
  // Multiple different references require review instead of picking the first.
  return candidates.size === 1 ? [...candidates.values()][0] : "";
}

// An amount is a number with ETB/Birr/Br beside it, or one straight after a
// label such as "Amount:". Fees, VAT and balances are never the payment. A
// transfer amount ("Settled Amount", "transferred", "debited with", "sent")
// beats an unlabeled one, which beats a total that may include fees. Bank SMS
// often end an amount with a full stop ("ETB290.00.").
const AMOUNT_NUMBER = /(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?(?=\s|$|[;)\]]|[.,](?:\s|$)|(?:ETB|Birr|Br)\b)/gi;
const CURRENCY_BEFORE = /(?:^|[^A-Za-z])(?:ETB|Birr|Br)\.?\s*:?\s*$/i;
const CURRENCY_AFTER = /^\s*\(?\s*(?:ETB|Birr|Br)\b/i;
const AMOUNT_LABEL_BEFORE = /\b(?:amount|total|paid|transferred|debited(?:\s+with)?|sent|fees?|charges?|vat|balance|commission|tax)\s*(?:\(\s*(?:ETB|Birr|Br)\s*\))?\s*(?:(?:is|of)\s*)?[:=-]?\s*$/i;
const AMOUNT_CONTEXT = /\b(?:(total(?:\s+paid)?(?:\s+amount)?(?:\s+debited)?)|(settled\s+amount|transferred(?:\s+amount)?|debited(?:\s+with)?|sent|paid(?:\s+amount)?|amount)|(service\s+(?:charge|fee)|fees?|charges?|vat|tax|commission)|(balance))\b/gi;

function extractAmount(text) {
  const found = { transfer: [], plain: [], total: [] };
  let previousEnd = 0;
  for (const match of text.matchAll(AMOUNT_NUMBER)) {
    const start = match.index;
    const end = start + match[0].length;
    const currencyBefore = CURRENCY_BEFORE.test(text.slice(0, start));
    if (!currencyBefore) {
      // Digits inside a reference, date, time, phone or masked account.
      const previous = text[start - 1] || "";
      if (/[A-Za-z0-9.,:/*#_]/.test(previous)) continue;
      if (previous === "-" && /[A-Za-z0-9]/.test(text[start - 2] || "")) continue;
    }
    const context = text.slice(Math.max(previousEnd, start - 50), start);
    if (!currencyBefore && !CURRENCY_AFTER.test(text.slice(end, end + 16)) &&
        !AMOUNT_LABEL_BEFORE.test(context)) continue;
    previousEnd = end;
    let kind = "plain";
    for (const word of context.matchAll(AMOUNT_CONTEXT)) {
      kind = word[1] ? "total" : word[2] ? "transfer" : word[3] ? "fee" : "balance";
    }
    const value = Number(match[0].replace(/,/g, ""));
    if (found[kind] && Number.isFinite(value) && value > 0) found[kind].push(value);
  }
  return found.transfer[0] ?? found.plain[0] ?? found.total[0] ?? null;
}


/**
 * Ethiopian Mobile Banking & Telebirr Receipt Text Parser
 * Extracts Transaction Reference, Amount, Date, and Provider from raw text.
 */

function parseReceiptText(rawText = "") {
  if (!rawText || typeof rawText !== "string") {
    return {
      provider: "unknown",
      reference: null,
      amount: null,
      date: null,
      isOldDate: false,
      dateWarning: null,
      rawText: "",
    };
  }

  const text = rawText.replace(/\r\n/g, " ").replace(/\n/g, " ");

  // 1. Detect Provider
  let provider = "unknown";
  if (/telebirr/i.test(text)) {
    provider = "telebirr";
  } else if (/commercial\s*bank\s*of\s*ethiopia|cbe\s*birr|cbebirr|\bcbe\b/i.test(text)) {
    provider = "cbe";
  }

  // 2. Extract Transaction Reference
  const reference = extractTransactionReference(rawText);

  // 3. Extract Amount
  const amount = extractAmount(text);

  // 4. Extract Date
  let date = null;
  let isOldDate = false;
  let dateWarning = null;

  // Pattern: YYYY-MM-DD or DD/MM/YYYY or DD-MMM-YYYY (e.g. 08-Oct-2026)
  const dateMatch = text.match(
    /(?:payment\s*date|value\s*date|transaction\s*date|date(?:\s*&\s*time)?)[\s:]*(\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/][A-Za-z]{3}[-/]\d{4}|\d{2}[-/]\d{2}[-/]\d{4})/i
  ) || text.match(/\b(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}|\d{2}-[A-Za-z]{3}-\d{4})\b/);

  if (dateMatch) {
    date = dateMatch[1];
  }

  // 5. Telebirr ID embedded date decode (e.g. T261008 -> 2026-10-08)
  const todayEAT = new Date().toLocaleDateString("en-CA", {
    timeZone: "Africa/Addis_Ababa",
  }); // YYYY-MM-DD in Ethiopian time

  if (reference && /^T\d{6}/i.test(reference)) {
    const teleMatch = reference.match(/^T(\d{2})(\d{2})(\d{2})/i);
    if (teleMatch) {
      const year = `20${teleMatch[1]}`;
      const month = teleMatch[2];
      const day = teleMatch[3];
      const decodedDate = `${year}-${month}-${day}`;
      if (!date) date = decodedDate;

      if (decodedDate !== todayEAT) {
        isOldDate = true;
        dateWarning = `Transaction ID date (${decodedDate}) is from a previous day (Today is ${todayEAT}).`;
      }
    }
  }

  return {
    provider,
    reference: reference ? reference.trim() : null,
    amount,
    date,
    isOldDate,
    dateWarning,
    rawText: text.slice(0, 1000),
  };
}

module.exports = {
  parseReceiptText,
};
