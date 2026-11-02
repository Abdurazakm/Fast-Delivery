import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";

const receipt = {
  name: "receipt.png",
  mimeType: "image/png",
  buffer: Buffer.from([1, 2, 3, 4]),
};

test.beforeEach(async ({ page }) => {
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: {
        trackingCode: "FD-123456",
        paymentMethod: "online",
        paymentStatus: "unpaid",
        total: 275,
        amountPaid: 0,
        status: "pending",
        items: [],
        customerName: "Test",
        phone: "0911234567",
        location: "Block 1",
      },
    }),
  );
  await page.route("**/src/utils/receiptOcr*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
    window.ocrRequests = [];
    window.ocrOptions = [];
    window.ocrWarmups = 0;
    export function warmReceiptScanner() { window.ocrWarmups++; return Promise.resolve(); }
    export function scanReceiptImage(file, progress, options) {
      window.ocrOptions.push(options);
      return new Promise(resolve => window.ocrRequests.push(resolve));
    }
  `,
    }),
  );
  await page.goto("/track/FD-123456");
});

test("preloads OCR and allows original receipt submission while recognition is pending", async ({
  page,
}) => {
  await expect
    .poll(() => page.evaluate(() => window.ocrWarmups))
    .toBeGreaterThan(0);
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await expect(page.getByLabel("Transaction Reference / ID")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Submit receipt & track order", exact: true }),
  ).toBeEnabled();
  let submitted;
  await page.route("**/payment-proof", async (route) => {
    submitted = route.request().postDataBuffer();
    await route.fulfill({ json: {} });
  });
  await page
    .getByRole("button", { name: "Submit receipt & track order", exact: true })
    .click();
  await expect(
    page.getByText("Receipt submitted! Verification is in progress."),
  ).toBeVisible();
  expect(submitted.toString()).toContain('filename="receipt.png"');
  expect(submitted.includes(receipt.buffer)).toBe(true);
  await page.evaluate(() =>
    window.ocrRequests[0]({ success: true, reference: "OLD", amount: 1 }),
  );
  await expect(
    page.getByText("Receipt submitted! Verification is in progress."),
  ).toBeVisible();
});

test("late OCR results do not overwrite manual corrections", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByText("Payment details (optional)", { exact: true }).click();
  await page.getByLabel("Transaction Reference / ID").fill("MANUAL123");
  await page.getByLabel("Amount Paid (Birr)").fill("275");
  await page.evaluate(() =>
    window.ocrRequests[0]({
      success: true,
      reference: "DETECTED",
      amount: 100,
      rawText: "receipt",
    }),
  );
  await expect(page.getByRole("button", { name: "Stop reading" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue(
    "MANUAL123",
  );
  await expect(page.getByLabel("Amount Paid (Birr)")).toHaveValue("275");
});

test("removing a receipt ignores its result while a replacement is reading", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByText("Payment details (optional)", { exact: true }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ ...receipt, name: "new.png" });
  await page.evaluate(() =>
    window.ocrRequests[0]({ success: true, reference: "OLD", amount: 1 }),
  );
  await expect(
    page.getByRole("button", { name: "Stop reading" }),
  ).toBeVisible();
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue("");
  await page.evaluate(() =>
    window.ocrRequests[1]({ success: true, reference: "NEW", amount: 275 }),
  );
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue(
    "NEW",
  );
});

test("scan copy is resized without changing the original receipt", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { prepareReceiptImage } =
      await import("/src/utils/receiptScanner.js");
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 3200;
    const original = await new Promise((resolve) => canvas.toBlob(resolve));
    const size = original.size;
    const resized = await prepareReceiptImage(original);
    const bitmap = await createImageBitmap(resized);
    const dimensions = [bitmap.width, bitmap.height];
    bitmap.close();
    canvas.width = 300;
    canvas.height = 400;
    const small = await new Promise((resolve) => canvas.toBlob(resolve));
    return {
      dimensions,
      unchanged: original.size === size,
      smallUnchanged: (await prepareReceiptImage(small)) === small,
    };
  });
  expect(result).toEqual({
    dimensions: [1200, 1600],
    unchanged: true,
    smallUnchanged: true,
  });
});

test("original-image retry remains editable and does not overwrite manual input", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByText("Payment details (optional)", { exact: true }).click();
  await page.evaluate(() => window.ocrOptions[0].onStage("original"));
  await expect(page.getByText(/Checking original receipt/)).toBeVisible();
  await page.getByLabel("Transaction Reference / ID").fill("MANUAL123");
  await page.getByLabel("Amount Paid (Birr)").fill("1250");
  await expect(
    page.getByRole("button", { name: "Submit receipt & track order", exact: true }),
  ).toBeEnabled();
  await page.evaluate(() =>
    window.ocrRequests[0]({
      success: true,
      reference: "FT12345678",
      amount: 275,
      rawText: "Amount: 275",
    }),
  );
  await expect(page.getByRole("button", { name: "Stop reading" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue(
    "MANUAL123",
  );
  await expect(page.getByLabel("Amount Paid (Birr)")).toHaveValue("1250");
  let payload;
  await page.route("**/payment-proof", async (route) => {
    payload = route.request().postDataBuffer().toString();
    await route.fulfill({ json: {} });
  });
  await page
    .getByRole("button", { name: "Submit receipt & track order", exact: true })
    .click();
  await expect(
    page.getByText("Receipt submitted! Verification is in progress."),
  ).toBeVisible();
  expect(payload).toContain("MANUAL123");
  expect(payload).toContain("1250");
  expect(payload).not.toContain('name="ocrRawText"');
});

test("conflicting readings show a warning and submit only the original proof", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByText("Payment details (optional)", { exact: true }).click();
  await page.evaluate(() =>
    window.ocrRequests[0]({
      success: true,
      reference: "",
      amount: null,
      rawText: "",
      needsReview: true,
      reviewWarning:
        "Readings disagreed on the amount and transaction reference. Check the original receipt.",
      dateWarning: "Receipt date appears to be from a previous day.",
    }),
  );
  await expect(
    page.getByText(/Readings disagreed on the amount/),
  ).toBeVisible();
  await expect(
    page.getByText(/Receipt date appears to be from a previous day/),
  ).toBeVisible();
  await expect(page.getByLabel("Amount Paid (Birr)")).toHaveValue("");
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue("");
  let payload;
  await page.route("**/payment-proof", async (route) => {
    payload = route.request().postDataBuffer().toString();
    await route.fulfill({ json: {} });
  });
  await page
    .getByRole("button", { name: "Submit receipt & track order", exact: true })
    .click();
  await expect(
    page.getByText("Receipt submitted! Verification is in progress."),
  ).toBeVisible();
  expect(payload).toContain('name="receiptImage"');
  for (const field of ["ocrRawText", "transactionRef", "amountPaid"]) {
    expect(payload).not.toContain(`name="${field}"`);
  }
});

test("stopping the original-image retry discards its late result", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByText("Payment details (optional)", { exact: true }).click();
  await page.evaluate(() => window.ocrOptions[0].onStage("original"));
  await page.getByRole("button", { name: "Stop reading" }).click();
  await page.evaluate(() =>
    window.ocrRequests[0]({ success: true, reference: "LATE123", amount: 99 }),
  );
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue("");
  await expect(page.getByLabel("Amount Paid (Birr)")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Submit receipt & track order", exact: true }),
  ).toBeEnabled();
});


test("receipt-only upload moves to pending verification without waiting for OCR", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await expect(page.getByLabel("Transaction Reference / ID")).toBeHidden();
  await page.screenshot({ path: "test-results/receipt-submit-375.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  let payload;
  await page.route("**/payment-proof", async route => {
    payload = route.request().postDataBuffer().toString();
    await route.fulfill({ json: { order: { paymentStatus: "verifying", paymentProofUrl: "/uploads/receipt.png" } } });
  });
  await page.getByRole("button", { name: "Submit receipt & track order" }).click();
  await expect(page.locator("#order-next-step")).toContainText("Payment verification pending");
  await expect(page.locator("#order-next-step")).toBeFocused();
  await expect(page.getByRole("button", { name: "Submit receipt & track order" })).toHaveCount(0);
  expect(payload).toContain('filename="receipt.png"');
  expect(payload).not.toContain('name="amountPaid"');
  expect(payload).not.toContain('name="transactionRef"');
  await page.evaluate(() => window.ocrRequests[0]({ success: true, reference: "LATE123", amount: 275 }));
  await expect(page.locator("#order-next-step")).toContainText("Payment verification pending");
});

test("upload failure retains receipt and corrections for retry", async ({ page }) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByText("Payment details (optional)", { exact: true }).click();
  await page.getByLabel("Transaction Reference / ID").fill("MANUAL123");
  await page.getByLabel("Amount Paid (Birr)").fill("275");
  let calls = 0;
  await page.route("**/payment-proof", async route => {
    calls++;
    if (calls === 1) await route.fulfill({ status: 503, json: { message: "Please retry upload" } });
    else await route.fulfill({ json: { order: { paymentStatus: "verifying" } } });
  });
  await page.getByRole("button", { name: "Submit receipt & track order" }).click();
  await expect(page.getByRole("alert")).toHaveText("Please retry upload");
  await expect(page.getByLabel("Transaction Reference / ID")).toHaveValue("MANUAL123");
  await expect(page.getByLabel("Amount Paid (Birr)")).toHaveValue("275");
  await expect(page.getByText("receipt.png", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Submit receipt & track order" }).click();
  await expect(page.locator("#order-next-step")).toContainText("Payment verification pending");
});

for (const [status, paymentMethod, paymentStatus, heading] of [
  ["pending", "online", "unpaid", "Upload your payment receipt"],
  ["pending", "online", "rejected", "Your payment needs attention"],
  ["in_progress", "online", "paid", "We're preparing your food"],
  ["arrived", "cod", "unpaid", "Your order is on the way"],
  ["delivered", "online", "paid", "Your order has been delivered"],
  ["canceled", "online", "unpaid", "Your order was canceled"],
]) {
  test(`tracking next action: ${status}, ${paymentStatus}`, async ({ page }) => {
    await page.route("**/api/orders/track/FD-123456", route => route.fulfill({ json: {
      trackingCode: "FD-123456", status, paymentMethod, paymentStatus, total: 275, items: [], location: "Block 1",
    } }));
    await page.reload();
    await expect(page.locator("#order-next-step").getByRole("heading")).toHaveText(heading);
    if (paymentStatus === "rejected") await expect(page.locator('input[type="file"]')).toHaveCount(1);
    if (status === "canceled") await expect(page.getByRole("link", { name: "Go to payment" })).toHaveCount(0);
  });
}
