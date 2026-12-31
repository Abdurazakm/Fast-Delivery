import { test, expect } from "@playwright/test";
import { Buffer } from "node:buffer";

const receipt = {
  name: "receipt.png",
  mimeType: "image/png",
  buffer: Buffer.from([1, 2, 3, 4]),
};

for (const label of ["Transaction No.:", "Reference Number:", "", "transaction ID:"]) {
  test(`parsed transaction number reaches payment proof: ${label || "unlabelled FT code"}`, async ({ page }) => {
    await page.route("**/src/utils/receiptOcr*", (route) => route.fulfill({
      contentType: "application/javascript",
      body: `
        import { recognizeReceipt } from "/src/utils/receiptRecognition.js";
        export function warmReceiptScanner() { return Promise.resolve(); }
        export function scanReceiptImage(file, onProgress, options) {
          const scanner = { scan: async () => ({ text: ${JSON.stringify(`CBE\n${label} FT26102AB9X7. Reason: MB Transfer\nAmount: 275.00 ETB`)}, confidence: 95, resized: true }) };
          return recognizeReceipt(scanner, file, { ...options, onProgress });
        }
      `,
    }));
    await page.reload();
    await page.locator('input[type="file"]').setInputFiles(receipt);
    await expect(page.getByLabel("Transaction number")).toHaveValue("FT26102AB9X7");
    await expect(page.getByLabel("Amount on the receipt (Birr)")).toHaveValue("275");
    let payload;
    await page.route("**/payment-proof", async (route) => {
      payload = route.request().postDataBuffer().toString();
      await route.fulfill({ json: { order: { paymentStatus: "verifying" } } });
    });
    await page.getByRole("button", { name: "Send receipt" }).click();
    await expect(page.locator("#payment-card")).toContainText("We're checking your receipt");
    expect(payload).toContain('name="transactionRef"\r\n\r\nFT26102AB9X7');
    expect(payload).toContain('filename="receipt.png"');
  });
}

test("focused reference retry keeps manual entry and early submission available", async ({ page }) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.evaluate(() => window.ocrOptions[0].onStage("reference"));
  await expect(page.getByText(/Reading the transaction number/)).toBeVisible();
  await page.getByLabel("Transaction number").fill("MANUAL123");
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  await expect(page.getByRole("button", { name: "Send receipt" })).toBeEnabled();
  await page.evaluate(() => window.ocrRequests[0]({ success: true, reference: "LATE123", amount: 275 }));
  await expect(page.getByLabel("Transaction number")).toHaveValue("MANUAL123");
});

for (const width of [320, 375, 430, 768]) {
  test(`receipt action follows details and clears navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('input[type="file"]').setInputFiles(receipt);
    await page.evaluate(() => window.ocrRequests[0]({
      success: true, reference: "FT123456ABC", amount: 275,
      reviewWarning: "Check the original receipt before submitting.",
    }));
    const form = page.locator(".receipt-upload-form");
    const button = form.getByRole("button", { name: "Send receipt", exact: true });
    await expect(button).toHaveCount(1);
    await expect(form.getByLabel("Transaction number")).toHaveValue("FT123456ABC");
    await expect(form.getByLabel("Amount on the receipt (Birr)")).toHaveValue("275");
    await expect(form.getByText("Check that these are the same as on your receipt.")).toBeVisible();
    expect(await button.evaluate((element) => {
      const fields = [...element.closest("form").querySelectorAll("label input")];
      return fields.length === 2 && fields.every((field) =>
        field.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);

    await form.evaluate((element) => window.scrollTo({ top: scrollY + element.getBoundingClientRect().top - 100, behavior: "instant" }));
    if (width >= 640) await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();
    const nav = page.getByRole("navigation", { name: "Mobile Navigation" });
    const rect = await button.boundingBox();
    if (await nav.isVisible()) {
      const navRect = await nav.boundingBox();
      expect(rect.y + rect.height).toBeLessThanOrEqual(navRect.y - 8);
    }
    expect(await button.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/receipt-action-${width}.png` });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    // It stays inside the form, so it never covers the account numbers.
    expect((await button.boundingBox()).y).toBeGreaterThan((await form.boundingBox()).y);
  });
}

test("Change photo replaces the image and ignores the previous reading", async ({ page }) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Change photo", exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ ...receipt, name: "replacement.png" });
  await page.evaluate(() => window.ocrRequests[0]({ success: true, reference: "OLD123", amount: 100 }));
  await expect(page.getByRole("img", { name: "Your receipt" })).toHaveCount(1);
  await expect(page.getByLabel("Transaction number")).toHaveValue("");
  await expect(page.getByLabel("Amount on the receipt (Birr)")).toHaveValue("");
  await page.evaluate(() => window.ocrRequests[1]({ success: true, reference: "NEW123", amount: 275 }));
  await expect(page.getByLabel("Transaction number")).toHaveValue("NEW123");
  await expect(page.getByRole("button", { name: "Send receipt", exact: true })).toBeEnabled();
});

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

test("preloads OCR and allows submission during recognition after manual amount confirmation", async ({
  page,
}) => {
  await expect
    .poll(() => page.evaluate(() => window.ocrWarmups))
    .toBeGreaterThan(0);
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await expect(page.getByRole("button", { name: "Send receipt", exact: true })).toBeDisabled();
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  await expect(
    page.getByRole("button", { name: "Send receipt", exact: true }),
  ).toBeEnabled();
  let submitted;
  await page.route("**/payment-proof", async (route) => {
    submitted = route.request().postDataBuffer();
    await route.fulfill({ json: {} });
  });
  await page
    .getByRole("button", { name: "Send receipt", exact: true })
    .click();
  await expect(
    page.getByText("We're checking your receipt"),
  ).toBeVisible();
  expect(submitted.toString()).toContain('filename="receipt.png"');
  expect(submitted.includes(receipt.buffer)).toBe(true);
  await page.evaluate(() =>
    window.ocrRequests[0]({ success: true, reference: "OLD", amount: 1 }),
  );
  await expect(
    page.getByText("We're checking your receipt"),
  ).toBeVisible();
});

test("late OCR results do not overwrite manual corrections", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByLabel("Transaction number").fill("MANUAL123");
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  await page.evaluate(() =>
    window.ocrRequests[0]({
      success: true,
      reference: "DETECTED",
      amount: 100,
      rawText: "receipt",
    }),
  );
  await expect(page.getByLabel("Transaction number")).toHaveValue(
    "MANUAL123",
  );
  await expect(page.getByLabel("Amount on the receipt (Birr)")).toHaveValue("275");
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

test("a camera photo is shrunk correctly without a full-size decode", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { prepareReceiptImage } = await import("/src/utils/receiptScanner.js");
    const canvas = document.createElement("canvas");
    canvas.width = 4000;
    canvas.height = 3000;
    const context = canvas.getContext("2d");
    context.fillStyle = "rgb(200, 0, 0)";
    context.fillRect(0, 0, 2000, 3000);
    context.fillStyle = "rgb(0, 0, 200)";
    context.fillRect(2000, 0, 2000, 3000);
    const photo = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));

    // Both unpack the whole photo into memory, which can crash low-end phones.
    const decode = createImageBitmap;
    const fullDecodes = [];
    window.createImageBitmap = (...args) => { fullDecodes.push("bitmap"); return decode(...args); };
    const imageDecode = Image.prototype.decode;
    Image.prototype.decode = function () { fullDecodes.push("decode"); return imageDecode.call(this); };
    const resized = await prepareReceiptImage(photo);

    const bitmap = await decode(resized);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    context.drawImage(bitmap, 0, 0);
    const isColor = (x, channel) => context.getImageData(x, 600, 1, 1).data[channel] > 150;
    const broken = await prepareReceiptImage(new Blob(["not an image"])).then(() => "accepted", () => "rejected");
    return { size: [bitmap.width, bitmap.height], left: isColor(100, 0), right: isColor(1500, 2), fullDecodes, broken };
  });
  expect(result).toEqual({ size: [1600, 1200], left: true, right: true, fullDecodes: [], broken: "rejected" });
});

test("original-image retry remains editable and does not overwrite manual input", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.evaluate(() => window.ocrOptions[0].onStage("original"));
  await expect(page.getByText(/Checking the receipt again/)).toBeVisible();
  await page.getByLabel("Transaction number").fill("MANUAL123");
  await page.getByLabel("Amount on the receipt (Birr)").fill("1250");
  await expect(
    page.getByRole("button", { name: "Send receipt", exact: true }),
  ).toBeDisabled();
  await page.evaluate(() =>
    window.ocrRequests[0]({
      success: true,
      reference: "FT12345678",
      amount: 275,
      rawText: "Amount: 275",
    }),
  );
  await expect(page.getByLabel("Transaction number")).toHaveValue(
    "MANUAL123",
  );
  await expect(page.getByLabel("Amount on the receipt (Birr)")).toHaveValue("1250");
  await expect(page.getByRole("button", { name: "Send receipt", exact: true })).toBeDisabled();
  await expect(page.getByText(/This is 975 Birr more than the 275 Birr to pay/)).toBeVisible();
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  let payload;
  await page.route("**/payment-proof", async (route) => {
    payload = route.request().postDataBuffer().toString();
    await route.fulfill({ json: {} });
  });
  await page
    .getByRole("button", { name: "Send receipt", exact: true })
    .click();
  await expect(
    page.getByText("We're checking your receipt"),
  ).toBeVisible();
  expect(payload).toContain("MANUAL123");
  expect(payload).toContain("275");
  expect(payload).not.toContain('name="ocrRawText"');
});

test("conflicting readings require a confirmed amount before submitting the original proof", async ({
  page,
}) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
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
    page.getByText(/We couldn't read the amount/),
  ).toBeVisible();
  await expect(
    page.getByText(/This receipt looks older than today/),
  ).toBeVisible();
  await expect(page.getByLabel("Amount on the receipt (Birr)")).toHaveValue("");
  await expect(page.getByLabel("Transaction number")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send receipt", exact: true })).toBeDisabled();
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  let payload;
  await page.route("**/payment-proof", async (route) => {
    payload = route.request().postDataBuffer().toString();
    await route.fulfill({ json: {} });
  });
  await page
    .getByRole("button", { name: "Send receipt", exact: true })
    .click();
  await expect(
    page.getByText("We're checking your receipt"),
  ).toBeVisible();
  expect(payload).toContain('name="receiptImage"');
  expect(payload).toContain('name="amountPaid"');
  for (const field of ["ocrRawText", "transactionRef"]) {
    expect(payload).not.toContain(`name="${field}"`);
  }
});

test("receipt with manually confirmed amount moves to pending verification without waiting for OCR", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  await page.screenshot({ path: "test-results/receipt-submit-375.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  let payload;
  await page.route("**/payment-proof", async route => {
    payload = route.request().postDataBuffer().toString();
    await route.fulfill({ json: { order: { paymentStatus: "verifying", paymentProofUrl: "/uploads/receipt.png" } } });
  });
  await page.getByRole("button", { name: "Send receipt" }).click();
  await expect(page.locator("#payment-card")).toContainText("We're checking your receipt");
  await expect(page.locator("#order-next-step")).toBeFocused();
  await expect(page.getByRole("button", { name: "Send receipt" })).toHaveCount(0);
  expect(payload).toContain('filename="receipt.png"');
  expect(payload).toContain('name="amountPaid"');
  expect(payload).not.toContain('name="transactionRef"');
  await page.evaluate(() => window.ocrRequests[0]({ success: true, reference: "LATE123", amount: 275 }));
  await expect(page.locator("#payment-card")).toContainText("We're checking your receipt");
});

test("upload failure retains receipt and corrections for retry", async ({ page }) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.getByLabel("Transaction number").fill("MANUAL123");
  await page.getByLabel("Amount on the receipt (Birr)").fill("275");
  let calls = 0;
  await page.route("**/payment-proof", async route => {
    calls++;
    if (calls === 1) await route.fulfill({ status: 503, json: { message: "Please retry upload" } });
    else await route.fulfill({ json: { order: { paymentStatus: "verifying" } } });
  });
  await page.getByRole("button", { name: "Send receipt" }).click();
  await expect(page.getByRole("alert")).toHaveText("Please retry upload");
  await expect(page.getByLabel("Transaction number")).toHaveValue("MANUAL123");
  await expect(page.getByLabel("Amount on the receipt (Birr)")).toHaveValue("275");
  await expect(page.getByRole("img", { name: "Your receipt" })).toHaveCount(1);
  await page.getByRole("button", { name: "Send receipt" }).click();
  await expect(page.locator("#payment-card")).toContainText("We're checking your receipt");
});

for (const [amount, difference] of [[250, '25 Birr less than the 275 Birr'], [325.01, '50.01 Birr more than the 275 Birr']]) {
  test(`mismatched receipt ${amount} blocks submission and explains the difference`, async ({ page }) => {
    let uploads = 0;
    await page.route('**/payment-proof', route => { uploads++; return route.fulfill({ json: {} }); });
    await page.locator('input[type="file"]').setInputFiles(receipt);
    await page.evaluate(amount => window.ocrRequests[0]({ success: true, amount }), amount);
    await expect(page.getByText(new RegExp(difference))).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send receipt', exact: true })).toBeDisabled();
    // A programmatic form submission must also be blocked by the handler.
    await page.locator('.receipt-upload-form').evaluate(form => form.requestSubmit());
    expect(uploads).toBe(0);
    await page.getByLabel('Amount on the receipt (Birr)').fill('275');
    await expect(page.getByRole('button', { name: 'Send receipt', exact: true })).toBeEnabled();
    await expect(page.getByText(/Is it the right receipt/)).toHaveCount(0);
  });
}

// A tip, or a transfer fee included in the amount shown, may put a receipt up to 50 Birr over.
for (const amount of [300, 325]) {
  test(`a receipt ${amount - 275} Birr over the total can be submitted`, async ({ page }) => {
    let payload = '';
    await page.route('**/payment-proof', route => {
      payload = route.request().postDataBuffer().toString();
      return route.fulfill({ json: { order: { paymentStatus: 'verifying' } } });
    });
    await page.locator('input[type="file"]').setInputFiles(receipt);
    await page.evaluate(amount => window.ocrRequests[0]({ success: true, amount }), amount);
    await expect(page.getByText(`${amount - 275} Birr more than 275 Birr. That's fine.`)).toBeVisible();
    await expect(page.getByText(/Is it the right receipt/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Send receipt', exact: true }).click();
    await expect(page.locator("#payment-card")).toContainText("We're checking your receipt");
    expect(payload).toContain(`name="amountPaid"\r\n\r\n${amount}\r\n`);
  });
}

test('partial order compares the receipt against the remaining balance', async ({ page }) => {
  await page.route('**/api/orders/track/FD-123456', route => route.fulfill({ json: {
    trackingCode: 'FD-123456', status: 'pending', paymentMethod: 'online',
    paymentStatus: 'partially_paid', total: 275.3, amountPaid: 100.1, items: [],
  } }));
  await page.reload();
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.evaluate(() => window.ocrRequests[0]({ success: true, amount: 275.3 }));
  await expect(page.getByText(/100.10 Birr more than the 175.20 Birr to pay/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send receipt', exact: true })).toBeDisabled();
  await page.getByLabel('Amount on the receipt (Birr)').fill('175.20');
  await expect(page.getByRole('button', { name: 'Send receipt', exact: true })).toBeEnabled();
});

test('server mismatch rejection retains the receipt and displays the updated amount due', async ({ page }) => {
  await page.locator('input[type="file"]').setInputFiles(receipt);
  await page.evaluate(() => window.ocrRequests[0]({ success: true, amount: 275 }));
  await page.route('**/payment-proof', route => route.fulfill({ status: 400, json: {
    code: 'RECEIPT_AMOUNT_MISMATCH', message: 'Receipt amount 275.00 Birr does not match the order total of 300.00 Birr. It is 25.00 Birr short.',
  } }));
  await page.getByRole('button', { name: 'Send receipt', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('25.00 Birr short');
  await expect(page.getByRole('img', { name: 'Your receipt' })).toHaveCount(1);
});

for (const [status, paymentMethod, paymentStatus, heading] of [
  ["pending", "online", "unpaid", "Now pay 275 Birr"],
  ["pending", "online", "rejected", "Check your payment"],
  ["in_progress", "online", "paid", "We're cooking your food"],
  ["arrived", "cod", "unpaid", "Your food is here!"],
  ["delivered", "online", "paid", "Enjoy your food!"],
  ["canceled", "online", "unpaid", "This order was canceled"],
]) {
  test(`tracking next action: ${status}, ${paymentStatus}`, async ({ page }) => {
    await page.route("**/api/orders/track/FD-123456", route => route.fulfill({ json: {
      trackingCode: "FD-123456", status, paymentMethod, paymentStatus, total: 275, items: [], location: "Block 1",
    } }));
    await page.reload();
    await expect(page.locator("#order-next-step").getByRole("heading")).toHaveText(heading);
    if (paymentStatus === "rejected") await expect(page.locator('input[type="file"]')).toHaveCount(1);
    const mustPay = ["unpaid", "rejected"].includes(paymentStatus) && status === "pending";
    await expect(page.getByText("Add a screenshot")).toHaveCount(mustPay ? 1 : 0);
  });
}
