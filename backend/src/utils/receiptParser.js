// Read reference labels before falling back to recognizable code shapes. Keep
// characters exactly as OCR read them; never guess O/0, I/1 or missing digits.
function extractTransactionReference(rawText) {
  const source = rawText.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const candidates = new Map();
  const add = (value) => {
    if (!value || value.length < 6 || value.length > 40) return;
    const mixed = /^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/.test(value) &&
      /[A-Za-z]/.test(value) && /[0-9]/.test(value);
    const numeric = /^[0-9]{8,40}$/.test(value);
    if (mixed || numeric) candidates.set(value.toUpperCase(), value);
  };

  const identifier = String.raw`(?:number|no\.?|id)`;
  const referenceLabel = String.raw`(?:reference|ref\.?)(?:\s*${identifier})?`;
  const labels = new RegExp(
    String.raw`\b(?:transaction\s*(?:${referenceLabel}|${identifier}|#)|txn\s*(?:${referenceLabel}|${identifier}|#)|voucher\s*${identifier}|${referenceLabel})(?![A-Za-z])[\s.:#=\-]*`,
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
  let amount = null;
  // Match "Amount: 500.00 ETB", "ETB 500.00", "Transferred Amount: 400"
  const amountMatch = text.match(
    /(?:transferred\s*amount|amount|total|paid\s*amount)[\s:]*(?:etb|br)?[\s:]*((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?)(?=\s|$|(?:ETB|BR)\b|[;)\]])/i
  ) || text.match(/(?:etb|br)[\s:]*((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?)(?=\s|$|(?:ETB|BR)\b|[;)\]])/i);

  if (amountMatch) {
    const cleaned = amountMatch[1].replace(/,/g, "");
    const parsedNum = parseFloat(cleaned);
    if (!isNaN(parsedNum) && parsedNum > 0) {
      amount = parsedNum;
    }
  }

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
