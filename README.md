(# Fetan Delivery

Fetan Delivery is a food delivery web application built for AASTU students to order meals from on-campus vendors. The project includes a React + Vite frontend and a Node/Express backend with Prisma for database access and migrations.

**Local development**

From the project root, start the frontend:

```powershell
npm run dev
```

To use the local API, start the backend in a second terminal with its required environment configuration:

```powershell
npm run dev:backend
```

Open the local URL printed by Vite. Frontend and backend dependencies must be installed in their respective folders.

Development disables service workers and Firebase push registration so cached workers cannot intercept Vite modules. Existing app workers are automatically replaced and unregistered, followed by a reload. Production worker behavior is unchanged. If an older tab is still showing a network error, keep Vite running and hard-refresh the tab with Ctrl+Shift+R.

**Receipt OCR performance**

The payment section preloads a shared OCR worker and reuses it across scans. Oversized receipts are resized to a maximum 1,600px edge for recognition; the original file is uploaded unchanged. The worker is released after two idle minutes and restarted when needed. OCR is optional autofill: customers can edit fields, stop recognition, or submit the screenshot while it is reading. Manual edits and replacement receipts are protected from stale results. Payment proofs still require the existing server verification process.

Run the worker lifecycle, parsing, and accuracy-fallback checks with `npm --prefix frontend run test:ocr`. Browser checks in `frontend/tests/receipt-ocr.spec.js` cover immediate submission, manual edits, replacement receipts, resizing, fallback progress, and conflicting results. With the frontend running on port 5173, run `npm --prefix frontend run benchmark:ocr` to compare the previous worker-per-scan method with the optimized scanner using real Tesseract and a synthetic receipt. No receipt is uploaded by the benchmark.

On 2026-11-02, a desktop Chromium benchmark of a synthetic 2400×3200 receipt measured 4.8–8.8 seconds with the previous approach and 1.4–1.8 seconds per optimized scan after 1.2 seconds of preloading. Both extracted the expected reference and amount. A concurrent-build run measured 2.4–3.3 seconds for optimized scans. These are local synthetic measurements, not a guarantee for first-time downloads, low-end phones, or real receipt accuracy. The recognition model is unchanged. The parsers now accept ungrouped amounts above 999 without truncation and decline malformed numeric tokens.

**Accuracy fallback and evaluation**

Missing/malformed reference or amount, unknown provider, or low/missing OCR confidence triggers one original-resolution retry if the image was resized. An image already scanned at its original resolution is not scanned identically a second time. The initial mean-confidence threshold is 80/100; it is an uncalibrated retry heuristic, not an accuracy percentage or proof of payment. Clear readings retain one-pass behavior. Difficult receipts can take longer, and customers can stop reading or submit during either pass.

Conflicting references or amounts are left blank with a review warning. Uncertain fields are not automatically trusted. Raw OCR text is withheld when review is needed or fields were manually edited, so backend fallback cannot restore a discarded value. Other usable fields and date warnings are retained. Server payment verification remains unchanged.

Validation after adding the fallback: 59 unit checks and seven browser checks passed, and the production build passed. The clear synthetic receipt still used exactly one scan and extracted the expected reference and amount in all three benchmark runs (1.8–3.4 seconds after preloading). This variability means a strict three-second guarantee is not established.

No representative customer receipt dataset is included. The generated text fixtures are regression checks, not measured real-image accuracy. For validation, collect 30–50 authorized Telebirr/CBE/CBEBirr screenshots with independently checked references and amounts, including long, blurry, compressed, and small-text examples. Put a JSON manifest beside the images:

```json
[
  { "file": "receipt-01.png", "provider": "telebirr", "reference": "REPLACE_WITH_ACTUAL_REFERENCE", "amount": 275 }
]
```

With the frontend running, execute `npm --prefix frontend run evaluate:ocr -- C:\path\to\receipts.json`. The runner recognizes the local images without uploading payment proofs. It reports exact reference/amount matches, manual-review rate, per-sample timings, median, and p95 latency; it does not print receipt text or transaction references. Preloading time is reported separately. Use separate held-out receipts to assess any future confidence/resolution tuning.

**Project structure**

- `frontend/` — React + Vite app (client-side UI, push notifications, service worker)
- `backend/` — Node.js server (API routes, authentication, order management, SMS/push integrations)
- `prisma/` — Prisma schema and migrations (inside `backend/prisma`)

**Key features**

- User registration, login, and JWT-based authentication
- Place and track orders with real-time updates via WebSockets
- Admin dashboard for availability and order management
- Push notifications and SMS integration for order updates
- Configurable pricing and item availability


**Faster customer checkout**

The order page uses Choose ? Confirm ? Track. Add inserts standard options without opening customization; Customize creates a separately editable configuration. Saved delivery details can be changed, and Order again restores available previous choices at current prices before confirmation.

On tracking, customers select a receipt and use Submit receipt & track order without waiting for OCR. Reference/amount entry is optional; warnings remain visible. Upload success means payment verification is pending, not approved. Early submission stops local OCR and sends the original receipt to the existing staff review process. Upload failures keep the selected receipt and corrections for retry. Tracking highlights the next action and allows rejected proof to be resubmitted.
