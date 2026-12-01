const { test } = require("node:test");
const assert = require("node:assert/strict");
const { calcUnitPrice, calcUnitEstimatedCost, normalizePricing, DEFAULT_PRICING } = require("../src/config/pricing");
const {
  normalizeItemAvailability, serializeAvailabilityMetadata,
  parseAvailabilityMetadata, getUnavailableFoodTypes, formatFoodTypeLabel,
} = require("../src/config/itemAvailability");

test("Wrap uses independent prices and costs for both types and shared extras", () => {
  const pricing = { ertibNormalPrice: 80, ertibSpecialPrice: 100,
    wrapNormalPrice: 110, wrapSpecialPrice: 140, wrapNormalCost: 80, wrapSpecialCost: 90,
    ertibNormalCost: 60, ertibSpecialCost: 70, extraKetchupPrice: 7,
    doubleFelafilPrice: 12, extraKetchupCost: 3, doubleFelafilCost: 5 };
  for (const ertibType of ["normal", "special"]) {
    for (const extraKetchup of [false, true]) {
      for (const doubleFelafil of [false, true]) {
        const item = { foodType: "wrap", ertibType, extraKetchup, doubleFelafil };
        assert.equal(calcUnitPrice(item, pricing),
          (ertibType === "special" ? 140 : 110) + (extraKetchup ? 7 : 0) + (doubleFelafil ? 12 : 0));
        assert.equal(calcUnitEstimatedCost(item, pricing),
          (ertibType === "special" ? 90 : 80) + (extraKetchup ? 3 : 0) + (doubleFelafil ? 5 : 0));
        assert.equal(calcUnitPrice({ ...item, foodType: "ertib" }, pricing),
          (ertibType === "special" ? 100 : 80) + (extraKetchup ? 7 : 0) + (doubleFelafil ? 12 : 0));
        assert.equal(calcUnitEstimatedCost({ ...item, foodType: "ertib" }, pricing),
          (ertibType === "special" ? 70 : 60) + (extraKetchup ? 3 : 0) + (doubleFelafil ? 5 : 0));
      }
    }
  }
});

test("Wrap normalization preserves zero and uses independent defaults for invalid fields", () => {
  const pricing = normalizePricing({ wrapNormalPrice: 0, wrapNormalCost: 0,
    wrapSpecialPrice: -10, wrapSpecialCost: "invalid", ertibSpecialPrice: 999 });
  assert.equal(pricing.wrapNormalPrice, 0);
  assert.equal(pricing.wrapNormalCost, 0);
  assert.equal(pricing.wrapSpecialPrice, DEFAULT_PRICING.wrapSpecialPrice);
  assert.equal(pricing.wrapSpecialCost, DEFAULT_PRICING.wrapSpecialCost);
});

test("Wrap availability persists independently from Ertib with legacy defaults", () => {
  assert.equal(normalizeItemAvailability({ ertib: false }).wrap, true);
  const saved = serializeAvailabilityMetadata("", { wrap: false, ertib: true });
  const { itemAvailability } = parseAvailabilityMetadata(saved);
  assert.equal(itemAvailability.wrap, false);
  assert.equal(itemAvailability.ertib, true);
  assert.deepEqual(getUnavailableFoodTypes([
    { foodType: "wrap" }, { foodType: "ertib" }, { foodType: "wrap" },
  ], itemAvailability), ["wrap"]);
  assert.equal(formatFoodTypeLabel("wrap"), "Wrap");
});
