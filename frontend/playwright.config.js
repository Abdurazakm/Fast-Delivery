import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  // The first opening of a page builds it, which takes a while on a busy computer.
  expect: { timeout: 10_000 },
  use: { baseURL: "http://127.0.0.1:5178", headless: true },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5178",
    url: "http://127.0.0.1:5178",
    reuseExistingServer: false,
    env: { VITE_API_URL: "http://127.0.0.1:4000/api" },
  },
});
