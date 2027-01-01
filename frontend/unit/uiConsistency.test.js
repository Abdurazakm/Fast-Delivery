import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

// One look for the whole app: colours come from src/index.css and shared parts
// (buttons, cards, fields) from src/ui.css.
const src = fileURLToPath(new URL("../src", import.meta.url));
const pages = readdirSync(src, { recursive: true })
  .filter((file) => file.endsWith(".jsx"))
  // Old files that no page uses.
  .filter((file) => !/OrderingInfoCards|OrderGuide/.test(file))
  .map((file) => ({ file, code: readFileSync(join(src, file), "utf8") }));

const findAll = (pattern) =>
  pages.flatMap(({ file, code }) =>
    [...code.matchAll(pattern)].map(([found]) => `${file}: ${found}`),
  );

test("pages use only the app's own colours", () => {
  const otherColors =
    /\b(?:bg|text|border|ring|from|via|to|fill|stroke|divide|accent|shadow|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b|\bbg-(?:linear|gradient)-to-\w+/g;
  assert.deepEqual(findAll(otherColors), []);
});

test("pages use one set of icons", () => {
  assert.deepEqual(findAll(/from "react-icons[^"]*"/g), []);
});
