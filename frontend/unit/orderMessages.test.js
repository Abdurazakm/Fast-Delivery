import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPaymentMessage,
  buildTrackingMessage,
} from "../src/utils/orderMessages.js";

const order = { trackingCode: "FD-123456", customerName: "Abebe", total: 290 };

test("every message about an open order links to the real website", () => {
  const texts = [
    ...["pending", "in_progress", "arrived", "other"].map((status) =>
      buildTrackingMessage({ ...order, status }),
    ),
    ...["unpaid", "partially_paid", "paid"].map((paymentStatus) =>
      buildPaymentMessage({ ...order, paymentStatus, amountPaid: 100 }),
    ),
  ];
  for (const text of texts) {
    assert.match(text, /https:\/\/fetan\.delivery\/track\/FD-123456(\s|$)/);
    assert.doesNotMatch(text, /netlify|localhost/);
  }
});
