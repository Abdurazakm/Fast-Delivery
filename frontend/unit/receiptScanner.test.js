import { test } from "node:test";
import assert from "node:assert/strict";
import { createReceiptScanner } from "../src/utils/receiptScanner.js";

test("focused scan uses the prepared image coordinates, word confidence, and the shared worker", async () => {
  const calls = [];
  const region = { x0: 10, y0: 20, x1: 200, y1: 40 };
  const scanner = createReceiptScanner({
    createWorker: async () => ({
      recognize: async (image, options, output) => {
        calls.push({ image, output });
        return { data: { text: "FT12345AB0.", confidence: 95, blocks: [{ paragraphs: [{ lines: [{ bbox: region, words: [{ text: "FT12345AB0.", confidence: 43, bbox: region }] }] }] }] } };
      },
      terminate: async () => {},
    }),
    prepareImage: async () => "prepared-image",
    prepareRegion: async (image, bbox) => {
      assert.equal(image, "prepared-image");
      assert.deepEqual(bbox, region);
      return "focused-image";
    },
  });
  try {
    const first = await scanner.scan("original-file");
    assert.equal(first.lines[0].words[0].confidence, 43);
    await scanner.scan("original-file", { referenceRegion: first.lines[0].bbox });
    assert.deepEqual(calls.map((call) => call.image), ["prepared-image", "focused-image"]);
    assert.equal(calls[0].output.blocks, true);
  } finally {
    await scanner.dispose();
  }
});

function fixture(
  recognize = async (image) => ({ data: { text: image } }),
  idleMs,
) {
  const state = { created: 0, terminated: 0 };
  const scanner = createReceiptScanner({
    createWorker: async () => {
      state.created += 1;
      return {
        recognize,
        terminate: async () => {
          state.terminated += 1;
        },
      };
    },
    prepareImage: async (file) => file,
    idleMs,
  });
  return { scanner, state };
}

test("prewarming and repeated scans share one initialized worker", async () => {
  const { scanner, state } = fixture();
  try {
    await Promise.all([scanner.warmup(), scanner.warmup()]);
    assert.equal((await scanner.scan("first")).text, "first");
    assert.equal((await scanner.scan("second")).text, "second");
    assert.equal(state.created, 1);
    assert.equal(state.terminated, 0);
  } finally {
    await scanner.dispose();
  }
  assert.equal(state.terminated, 1);
});

test("overlapping requests are serialized on the same worker", async () => {
  let release;
  const started = [];
  const { scanner, state } = fixture(async (image) => {
    started.push(image);
    if (image === "first")
      await new Promise((resolve) => {
        release = resolve;
      });
    return { data: { text: image } };
  });
  try {
    const first = scanner.scan("first");
    const second = scanner.scan("second");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(started, ["first"]);
    release();
    await Promise.all([first, second]);
    assert.deepEqual(started, ["first", "second"]);
    assert.equal(state.created, 1);
  } finally {
    await scanner.dispose();
  }
});

test("cancelled recognition releases the busy engine and does not block the next file", async () => {
  const { scanner, state } = fixture((image) =>
    image === "cancel"
      ? new Promise(() => {})
      : Promise.resolve({ data: { text: image } }),
  );
  try {
    const controller = new AbortController();
    const pending = scanner.scan("cancel", { signal: controller.signal });
    const rejected = assert.rejects(pending, { name: "AbortError" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    await rejected;
    assert.equal((await scanner.scan("replacement")).text, "replacement");
    assert.equal(state.created, 2);
    assert.equal(state.terminated, 1);
  } finally {
    await scanner.dispose();
  }
});

test("recognition failure permits a clean retry", async () => {
  const { scanner, state } = fixture(async (image) => {
    if (image === "broken") throw new Error("decode failed");
    return { data: { text: image } };
  });
  try {
    await assert.rejects(scanner.scan("broken"), /decode failed/);
    assert.equal((await scanner.scan("valid")).text, "valid");
    assert.equal(state.created, 2);
  } finally {
    await scanner.dispose();
  }
});

test("idle worker releases memory and is recreated when needed", async () => {
  const { scanner, state } = fixture(undefined, 5);
  try {
    await scanner.warmup();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(state.terminated, 1);
    await scanner.scan("again");
    assert.equal(state.created, 2);
  } finally {
    await scanner.dispose();
  }
});

test("original-image pass bypasses resizing and returns OCR confidence", async () => {
  const images = [];
  const scanner = createReceiptScanner({
    createWorker: async () => ({
      recognize: async (image) => {
        images.push(image);
        return { data: { text: "receipt", confidence: 92 } };
      },
      terminate: async () => {},
    }),
    prepareImage: async () => "scan-copy",
  });
  try {
    const first = await scanner.scan("original-file");
    const second = await scanner.scan("original-file", { original: true });
    assert.deepEqual(images, ["scan-copy", "original-file"]);
    assert.equal(first.resized, true);
    assert.equal(second.resized, false);
    assert.equal(second.confidence, 92);
  } finally {
    await scanner.dispose();
  }
});
