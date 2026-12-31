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

**Wrap menu pricing**

Wrap uses ቂጣ instead of ዳቦ and shares Ertib's customization options. Its normal/special selling prices and food costs are configured separately under Admin Availability > Dynamic Pricing & Margins. Extra ketchup and double felafil retain the shared add-on rates.

Before starting the updated backend against the intended database, apply the migration and regenerate Prisma Client:

```powershell
cd backend
npm run migrate:deploy
npx prisma generate
```

The Wrap pricing migration copies existing Ertib prices and costs once to preserve current behavior. Set the actual Wrap amounts in admin afterward; future Ertib pricing changes do not change Wrap pricing.

**Whose order is it**

Nobody checks that a phone number belongs to the person who types it in: SMS codes need a business licence. So a phone number alone never opens an order or brings its notifications. These do:

- the account that made the order
- its tracking code, which the phone that made or opened the order remembers

There are only 900,000 tracking codes, so `backend/src/utils/trackingCodeGuard.js` lets each network try 50 wrong ones per hour, counted over all routes and the live updates. After that, a code works only on a phone that made or opened that order before, for the account that made it, and for staff. Each phone sends a random name (`frontend/src/utils/deviceId.js`) for this. The counts are kept in memory and start again when the server restarts. Guests can open or change an order for one day.

An order that staff enter joins the account with the same number only after that account has received an online order on it. Going live needs the `20261231000100_add_device_tracking_code` migration first, then the website, then the server.

**When the installed app cannot start**

- `frontend/index.html` holds a small ES5 script that watches startup. If the app code fails to download, it reloads once and then shows a message with a Reload button. Browsers too old to run the app are told to update.
- `AppErrorBoundary` shows a message with Reload and Home page buttons when a page fails to render, instead of a blank screen.
- `storageFallback.js` keeps storage in memory when the browser blocks it. The app works, but sign-in is forgotten when it closes.
- The service worker only handles page loads, and shows an offline page that reopens by itself when the connection returns.

These are covered by `frontend/tests/pwa-resilience.spec.js`. Apps installed from the old `fetandelivery.netlify.app` address should be removed and installed again from `fetan.delivery`: phones treat the two addresses as different apps, so sign-in and notifications do not carry over.

**Receipt OCR performance**

The payment section preloads a shared OCR worker and reuses it across scans. Oversized receipts are resized to a maximum 1,600px edge for recognition; the original file is uploaded unchanged. The worker is released after two idle minutes and restarted when needed. Phones that report 2 GB of memory or less skip preloading and load the worker when a receipt is chosen. Images are shrunk through an `<img>` element rather than `createImageBitmap`, which would unpack a full-size camera photo into memory. OCR is optional autofill: customers can edit fields, stop recognition, or enter the receipt amount manually and submit while recognition continues. Submission requires the detected/entered amount to exactly match the amount due. Manual edits and replacement receipts are protected from stale results. Payment proofs still require the existing server verification process.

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

On tracking, customers select a receipt and check its amount before using Submit receipt. The preview, detected transaction number/amount, corrections, and warnings appear before the submit action. On mobile, this action stays above bottom navigation while the receipt form is in view. Change receipt replaces the selected image without losing it if the picker is canceled. Reference entry is optional; the receipt amount is required, positive, and limited to two decimal places. Both the form and API reject amounts that differ from the order total (or remaining balance for partially paid orders), showing the expected amount and shortfall/overpayment. Missing or uncertain OCR amounts require manual entry from the receipt. Comparisons use integer cents; rejected uploads are cleaned up without updating the order. Matching amounts still go to staff verification; this comparison does not authenticate a receipt or prove payment. Upload failures keep the selected receipt and corrections for retry. Tracking highlights the next action and allows rejected proof to be resubmitted.

Only staff approve payments. Editing an order whose receipt is still being checked keeps it in `verifying`, whatever the new total is; staff are told when the total no longer matches the receipt, and can then approve it, record a partial payment, or reject it. Edits settle automatically only against an amount staff already approved.

A receipt may show up to 50 Birr more than is due: a tip, or a transfer fee included in the amount shown. Less than is due, or more than 50 Birr over, is refused by the payment form and the server. Staff see the extra when they review the receipt. Approving credits only the order total and records the extra in the order's history, and the dashboard shows it on the paid order as "+ N ETB extra on receipt".

Screenshots of payment SMS are read too, for customers who pay with `*127#` (Telebirr) or `*889#` (CBE), and CBE Birr messages. The reader skips service charges, VAT and balances, and prefers the transferred or settled amount to a total that includes fees. It reads "Your transaction number is ...", the Telebirr receipt's "Invoice No.", and the link in the SMS. A CBE link's id is the 12-character reference followed by the account's last 8 digits, so only the reference is kept. These formats are covered by written examples in `frontend/unit/receiptSms.test.js`, not by real customer messages yet.

Canceling from the tracking page keeps the order with status `canceled`, including its payment details, and alerts admins when money or an unchecked receipt is attached. Delivered, canceled and no-show orders cannot be canceled. Canceled orders are left out of the dashboard's kitchen quantities, sales and profit. The admin Delete button still removes an order permanently.

The app signs people out only when the server refuses their login (401). After a weak signal or a server error it keeps the login and retries. Browser coverage for this, live staff orders, bulk status changes and price validation is in `frontend/tests/session-and-dashboard.spec.js`.

Public registration always creates a normal customer account. Admins create employee (`employ`) and supplier (`supleyer`) accounts under Operations & Availability → Staff Accounts, which calls the admin-only `POST /api/admin/create-staff`.

Employees (`employ` and `employee`) can use Add order from the dashboard and create manual orders after the daily cutoff. The order page still respects temporary closures and non-working days. Employees cannot open the edit form or edit/delete orders through authenticated tracking requests; admin deletion remains admin-only. Their existing status-management and other permissions are unchanged. Check API authorization without a database or outbound notifications using `node --test backend/tests/order-permissions.test.js`; browser coverage is in `frontend/tests/employee-orders.spec.js`.


**Local CBE receipt validation (2026-11-02)**

Nine locally supplied CBE mobile receipt images reproduced a failure where the amounts were correct but all transaction references were blank. These receipts put a sentence-ending period after the reference before `Reason`. The parser now accepts that punctuation without truncating internal separators or changing ID characters. Frontend and backend parsing remain aligned.

The punctuation correction alone produced eight exact references. The remaining image had an OCR-inserted character despite a high page-average confidence; its reference word had low confidence. Recognition now checks the reference word itself and can perform one focused, higher-contrast read of its line using the same worker. A result below the existing confidence threshold stays blank for manual review. Other fields remain from the full receipt, and raw OCR fallback cannot restore the rejected reference. Customers can stop or submit during this retry.

After this change, all nine supplied images matched both the independently read reference and the transfer amount (excluding bank fees). Eight used one pass and one used the focused retry. In the measured desktop run, median recognition was 3.243 seconds and the slowest was 5.080 seconds, after 5.353 seconds of engine preloading. This is a small development set in one receipt format, not a held-out accuracy measurement or a three-second guarantee. New providers, layouts and lower-quality images still need separate validation.

The customer images, labels, and diagnostic files are ignored under `frontend/ocri-images/`. From `frontend`, rerun the local evaluation with `node benchmarks/evaluate-receipts.mjs ocri-images/receipts.json`. Receipt processing stays local and the evaluator does not submit payment proofs.
