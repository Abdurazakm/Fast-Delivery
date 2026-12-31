import { test } from "node:test";
import assert from "node:assert/strict";
import { getDeliveryWindow } from "../src/utils/deliveryTime.js";

test("food arrives 1 to 2 hours after ordering closes", () => {
  for (const [cutoffTime, expected] of [
    ["18:00", "7:00 – 8:00 PM"],
    ["17:30", "6:30 – 7:30 PM"],
    ["10:15", "11:15 AM – 12:15 PM"],
    ["11:00", "12:00 – 1:00 PM"],
    ["22:00", "11:00 PM – 12:00 AM"],
    ["23:59", "12:59 – 1:59 AM"],
    ["", null],
    [null, null],
    ["soon", null],
  ]) {
    assert.equal(getDeliveryWindow(cutoffTime), expected);
  }
});
