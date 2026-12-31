import assert from "node:assert/strict";
import test from "node:test";
import { getBlock, toBlockAddress } from "../src/utils/customerDetails.js";

test("a room after the block is left out", () => {
  for (const address of ["Block 14", "block 14", "14", "Block 14, Room 204", "Block 14 room B2",
    "Block 14, 204", "Block 14/204", "14, Room 204", " Block 14, Room 12-A "]) {
    assert.equal(toBlockAddress(address), "Block 14", address);
    assert.equal(getBlock(address), 14, address);
  }
});

test("any other place stays as it was written", () => {
  for (const place of ["Main library", "Block 14 cafe", "Behind block 14", "Block 99", "Block 0", "Gate 2", "2nd gate"]) {
    assert.equal(toBlockAddress(place), place);
    assert.equal(getBlock(place), null, place);
  }
  assert.equal(toBlockAddress(undefined), "");
  assert.equal(toBlockAddress(null), "");
});
