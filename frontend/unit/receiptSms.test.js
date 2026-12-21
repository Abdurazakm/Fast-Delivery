import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { parseReceiptText } from "../src/utils/receiptText.js";

const require = createRequire(import.meta.url);
const { parseReceiptText: parseBackend } = require("../../backend/src/utils/receiptParser.js");

// Typical layouts of payment SMS (sent after *127# or *889#) and receipt
// screens, written for these tests; names and numbers are made up. The app and
// the server must read them the same way.
const cases = [
  ["CBE SMS: fee, VAT and balance are skipped; link id drops the account digits",
    "Dear Abebe your Account 1*****5678 has been debited with ETB290.00. Service charge of ETB0.50 and VAT(15%) of ETB0.08 with a total of ETB290.58. Your Current Balance is ETB 3,456.78. Thank you for Banking with CBE! https://apps.cbe.com.et:100/?id=FT26356ABCDE12345678",
    290, "FT26356ABCDE", "cbe"],
  ["CBE SMS with a space before the full stop",
    "Dear Abebe your Account 1*****5678 has been debited with ETB 290.00 . Service charge of ETB 0.50. Your Current Balance is ETB 3,456.78. Thank you for Banking with CBE! https://apps.cbe.com.et:100/?id=FT26356ABCDE12345678",
    290, "FT26356ABCDE", "cbe"],
  ["Telebirr SMS: \"transaction number is\"",
    "Dear Abebe You have transferred ETB 290.00 to Fetan Delivery (2519****4664) on 22/12/2026 10:15:30. Your transaction number is DLM4ABC123. The service fee is ETB 1.74 and 15% VAT on the service fee is ETB 0.26. Your current E-Money Account balance is ETB 1,234.56. To download your payment information please click this link: https://transactioninfo.ethiotelecom.et/receipt/DLM4ABC123. Thank you for using telebirr Ethio telecom",
    290, "DLM4ABC123", "telebirr"],
  ["CBE Birr SMS: amount written before Br",
    "You have sent 290.00Br. to Fetan Delivery 0954724664 on 22/12/26 10:15, Txn ID BLA1B2C3D4. Your CBE Birr account balance is 1,500.00Br. Thank you for using CBE Birr",
    290, "BLA1B2C3D4", "cbe"],
  ["Telebirr receipt page: settled amount, not the total with fees",
    "telebirr\nCredited Party name Fetan Delivery\nTransaction status Completed\nInvoice No. DLM4ABC123\nPayment date 22-12-2026 10:15:30\nSettled Amount 290.00 Birr\nService fee 1.74 Birr\nService fee VAT 0.26 Birr\nTotal Paid Amount 292.00 Birr",
    290, "DLM4ABC123", "telebirr"],
  ["Telebirr receipt page read out of order",
    "telebirr\nInvoice No. DLM4ABC123\nTotal Paid Amount 292.00 Birr\nService fee 1.74 Birr\nSettled Amount 290.00 Birr",
    290, "DLM4ABC123", "telebirr"],
  ["Telebirr app screen: amount with the currency after it",
    "telebirr\nSuccessful\n-292.00 (ETB)\nTransaction Time 2026/12/22 10:15:30\nTransaction Number DLM4ABC123\nService Charge 2.00 ETB",
    292, "DLM4ABC123", "telebirr"],
  ["only a fee and a balance: no amount",
    "telebirr\nTransaction Number DLM4ABC123\nService fee 1.74 Birr\nYour balance is ETB 1,234.56",
    null, "DLM4ABC123", "telebirr"],
  ["dates, times, phones and masked accounts are not amounts",
    "CBE\nTransaction ID: FT26356ABCDE\nOn 22/12/2026 10:15 from 1*****5678 to 0954724664",
    null, "FT26356ABCDE", "cbe"],
];

for (const [name, text, amount, reference, provider] of cases) {
  test(`payment message: ${name}`, () => {
    for (const parse of [parseReceiptText, parseBackend]) {
      const result = parse(text);
      assert.equal(result.amount, amount);
      assert.equal(result.reference, reference);
      assert.equal(result.provider, provider);
    }
  });
}

test("a CBE link id that is not reference plus account digits is kept whole", () => {
  for (const parse of [parseReceiptText, parseBackend]) {
    assert.equal(parse("CBE ETB 290.00 https://apps.cbe.com.et:100/?id=FT26356ABCDE").reference, "FT26356ABCDE");
    assert.equal(parse("CBE ETB 290.00 https://apps.cbe.com.et:100/?id=FT26356ABCDE123").reference, "FT26356ABCDE123");
  }
});

test("a link and a label naming different references need review", () => {
  const text = "telebirr Your transaction number is DLM4ABC123. https://transactioninfo.ethiotelecom.et/receipt/DLM4XYZ999 ETB 290.00";
  // The app returns "" and the server null when there is no reference.
  for (const parse of [parseReceiptText, parseBackend]) assert.ok(!parse(text).reference);
});
