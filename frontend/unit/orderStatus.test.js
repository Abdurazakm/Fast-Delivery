import { test } from "node:test";
import assert from "node:assert/strict";
import { getArrival } from "../src/utils/deliveryTime.js";
import {
  canStillChange,
  describeOrder,
  formatBirr,
  getOrderItems,
  getPayment,
  getStatusLabel,
  isOpenOrder,
  mustPayFirst,
} from "../src/utils/orderStatus.js";
import {
  describeClosed,
  formatTime,
  getClosedReason,
  getOpenStatus,
} from "../src/utils/serviceHours.js";
import { getItemName } from "../src/utils/orderItems.js";

// Monday, 4:00 PM in Addis Ababa.
const ORDERED = "2026-11-02T13:00:00Z";
const at = (time) => Date.parse(`2026-11-02T${time}Z`);
const order = (extra) => ({
  status: "pending",
  paymentMethod: "cod",
  paymentStatus: "pending_cash",
  total: 300,
  amountPaid: 0,
  location: "Block 12",
  createdAt: ORDERED,
  ...extra,
});
const plain = (text) => text.replaceAll("\u00a0", " ");
const describe = (extra, now = at("14:00:00")) => {
  const { title, text } = describeOrder(order(extra), "18:00", now);
  return [title, plain(text)];
};

test("every status says where the food is and what to do", () => {
  const arrives = "Arrives 7:00 – 8:00 PM at Block 12.";
  for (const [extra, title, text] of [
    [{}, "We got your order", arrives],
    [{ status: "in_progress" }, "We're cooking your food", arrives],
    [{ status: "arrived" }, "Your food is here!", "Meet the rider at Block 12."],
    [{ status: "delivered" }, "Enjoy your food!", ""],
    [{ status: "canceled" }, "This order was canceled", ""],
    [{ status: "cancelled" }, "This order was canceled", ""],
    [
      { status: "canceled", paymentStatus: "paid", amountPaid: 300 },
      "This order was canceled",
      "Call us about the money you sent.",
    ],
    [
      { status: "no_show" },
      "We can't reach you",
      "Go to Block 12 now, or call us.",
    ],
    [{ location: "" }, "We got your order", "Arrives 7:00 – 8:00 PM at your block."],
  ]) {
    assert.deepEqual(describe(extra), [title, text]);
  }
});

test("an order that is not cash asks for the money first", () => {
  const online = { paymentMethod: "online" };
  for (const [extra, title] of [
    [{ paymentStatus: "unpaid" }, "Now pay 300 Birr"],
    [{ paymentStatus: "rejected" }, "Check your payment"],
    [{ paymentStatus: "partially_paid", amountPaid: 124.8 }, "Now pay 175.20 Birr more"],
    [{ paymentStatus: "verifying", amountPaid: 300 }, "We got your order"],
    [{ paymentStatus: "paid", amountPaid: 300 }, "We got your order"],
    [{ paymentStatus: "unpaid", status: "in_progress" }, "We're cooking your food"],
  ]) {
    assert.equal(describe({ ...online, ...extra })[0], title);
  }
});

test("what is left to pay", () => {
  for (const [extra, expected] of [
    [{}, { kind: "cash", due: 300, refund: 0 }],
    [{ paymentStatus: "partially_paid", amountPaid: 200 }, { kind: "cash", due: 100, refund: 0 }],
    // Someone who sent a receipt and then chose cash must not pay twice.
    [{ paymentStatus: "verifying", amountPaid: 300 }, { kind: "checking", due: 300, refund: 0 }],
    [{ paymentStatus: "rejected", amountPaid: 300 }, { kind: "cash", due: 300, refund: 0 }],
    [{ paymentMethod: "online", paymentStatus: "unpaid", amountPaid: 50 }, { kind: "transfer", due: 300, refund: 0 }],
    [{ paymentMethod: "online", paymentStatus: "paid", amountPaid: 370 }, { kind: "paid", due: 0, refund: 70 }],
  ]) {
    const { kind, due, refund } = getPayment(order(extra));
    assert.deepEqual({ kind, due, refund }, expected);
  }
  assert.equal(mustPayFirst(order()), false);
  assert.equal(formatBirr(290), "290");
  assert.equal(formatBirr(175.2), "175.20");
});

test("only an order that is not at the block yet can be changed", () => {
  const list = ["pending", "in_progress", "arrived", "no_show", "delivered", "canceled"];
  assert.deepEqual(list.filter((status) => canStillChange({ status })), ["pending", "in_progress"]);
  assert.deepEqual(list.filter((status) => isOpenOrder({ status })), list.slice(0, 4));
  assert.deepEqual(list.map((status) => getStatusLabel({ status })), [
    "Received", "Cooking", "At your block", "Not delivered", "Delivered", "Canceled",
  ]);
});

test("late food is not promised again", () => {
  const window = "7:00 – 8:00 PM";
  assert.equal(getArrival("18:00", ORDERED, at("17:00:00")), window);
  assert.equal(getArrival("18:00", ORDERED, at("17:00:01")), "late");
  // The whole closing minute is open, and staff can order after it.
  assert.equal(getArrival("18:00", "2026-11-02T15:00:59Z", at("15:01:00")), window);
  assert.equal(getArrival("18:00", "2026-11-02T15:01:00Z", at("15:02:00")), null);
  assert.equal(getArrival("", ORDERED), null);
  assert.equal(
    describe({}, at("18:00:00"))[1],
    "Not at Block 12 yet? Call us.",
  );
  assert.equal(describe({ createdAt: "2026-11-02T16:00:00Z" })[1], "We bring it to Block 12.");
});

test("ordering closes in Addis Ababa time, after the closing minute", () => {
  const open = { weeklyDays: ["Mon"], cutoffTime: "18:00" };
  const reason = (extra, time = "2026-11-02T14:00:00Z") =>
    getClosedReason({ ...open, ...extra }, new Date(time));
  assert.equal(reason(), null);
  assert.equal(reason({}, "2026-11-02T15:00:59Z"), null);
  assert.equal(reason({}, "2026-11-02T15:01:00Z"), "time");
  assert.equal(reason({}, "2026-11-01T21:30:00Z"), null); // Already Monday there.
  assert.equal(reason({}, "2026-11-01T20:30:00Z"), "day");
  assert.equal(reason({ isTemporarilyClosed: true }), "paused");
  assert.equal(getClosedReason(null), null);
  for (const [time, expected] of [
    ["18:00", "6:00 PM"], ["00:05", "12:05 AM"], ["12:00", "12:00 PM"], ["", ""],
  ]) {
    assert.equal(formatTime(time), expected);
  }
});

test("people see until when they can order, and the minutes in the last hour", () => {
  const hours = { cutoffTime: "18:25", weeklyDays: ["Mon"] };
  const at = (time, more) => getOpenStatus({ ...hours, ...more }, new Date(`2026-11-02T${time}Z`));
  const open = { isKnown: true, isOpen: true, until: "6:25 PM" };
  assert.deepEqual(at("14:25:00"), { ...open, minutesLeft: null }); // 5:25 PM, an hour before.
  assert.deepEqual(at("14:26:00"), { ...open, minutesLeft: 59 });
  assert.deepEqual(at("15:25:59"), { ...open, minutesLeft: 1 }); // The closing minute is open.
  assert.deepEqual(at("15:26:00"), {
    isKnown: true, isOpen: false, title: "Closed for today", text: "Ordering closes at 6:25 PM",
  });
  assert.equal(at("14:00:00", { isTemporarilyClosed: true }).title, "Closed for now");
  // Before we know, nothing is promised.
  assert.deepEqual(getOpenStatus(null), { isKnown: false, isOpen: true, until: "", minutesLeft: null });
});

test("the food of older orders is kept as text", () => {
  assert.deepEqual(getOrderItems({ items: '[{"foodType":"donut"}]' }), [{ foodType: "donut" }]);
  for (const items of [null, "", "broken", "{}"]) assert.deepEqual(getOrderItems({ items }), []);
});

test("a closed kitchen is explained in a few words", () => {
  const hours = { cutoffTime: "18:00", weeklyDays: ["Fri", "Mon"] };
  assert.deepEqual(describeClosed("time", hours), {
    title: "Closed for today",
    text: "Ordering closes at 6:00 PM",
  });
  assert.deepEqual(describeClosed("day", hours), {
    title: "Closed today",
    text: "Open Mon, Fri",
  });
  assert.equal(describeClosed("day", { weeklyDays: [] }).text, "");
  assert.deepEqual(describeClosed("paused", { tempCloseReason: "Holiday" }), {
    title: "Closed for now",
    text: "Holiday",
  });
});

test("a sandwich is called by its size, other food by its name", () => {
  assert.equal(getItemName({ foodType: "ertib", ertibType: "special" }), "Special Ertib");
  assert.equal(getItemName({ foodType: "wrap", ertibType: "normal" }), "Normal Wrap");
  assert.equal(getItemName({ foodType: "ertib" }), "Normal Ertib");
  assert.equal(getItemName({ foodType: "donut" }), "Donut");
});
