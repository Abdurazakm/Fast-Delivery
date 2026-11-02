# Order Page UI/UX Implementation Plan

Date: 2026-11-02

Status: UI implementation delivered locally; see implementation notes below. Production deployment and customer usability measurement have not been performed.

## Implementation notes

Implemented compact initial cart rows, larger controls, progressive food/topping customization, clearer package and omitted-topping descriptions, a two-stage header, accessible delivery fields, targeted review editing, payment selection semantics, stage-specific submission labels, persistent mobile actions, a desktop build summary, quieter loading feedback, and order-page overlay/layout adjustments. Extracted controlled `AddItemPicker`, `ItemCustomizer`, `DeliveryDetails`, `OrderActionBar`, and `OrderReview` components. The page retains existing pricing, API, persistence, notification, and staff handlers. Corrected the next selected row index when finishing another row merges it away.

Added `npm --prefix frontend run test:orders` with mocked APIs and no real orders/messages. Coverage includes create payloads, differing/matching configurations, delivery edits and PUT/payment redirects, duplicate recovery, mixed-cart pricing, staff confirmation/reset, and layout at 320/375/430/768/1280px. Browser setup: run `npx playwright install chromium` inside `frontend` before the first test run.

All 11 browser tests pass. Production build passes with the existing large-bundle warning. A syntax-tree comparison also confirmed that 13 protected business handlers, including pricing, item matching, validation, and submission, match the original implementation. Repository lint has 65 errors and 4 warnings both before and after this implementation; those existing issues are outside this UI change. Customer timing targets, real-device keyboard/screen-reader checks, and live socket/SMS integration remain unmeasured. The separate reliability changes listed in Section 9 (pricing-failure gating, availability substitution, and hydration precedence) were not included.

## 1. Objective and scope

Polish the `/order` experience so customers can place simple and complex orders quickly, understand exactly what they are ordering, and correct mistakes easily **without changing the existing business logic**.

“Complex orders” means combinations already supported by the application: multiple food types, different configurations of the same food, quantities, paid extras, donut packages, repeat orders, and editing an existing order. It does not introduce new products, customization rules, group payments, or delivery destinations.

The main deliverable will be a mobile-first presentation update to `frontend/src/pages/Orders.jsx`. Preserve the existing two-stage flow: **Build order → Review and confirm → Tracking/payment**. Do not add a mandatory wizard, account registration, or additional confirmation screens.

This plan is based on source inspection, not a live usability study. Layout concerns below are grounded in the current markup; timing improvements and device behavior must be measured during implementation.

## 2. Current implementation and opportunities

| Area | What exists today | Planned improvement |
| --- | --- | --- |
| Page structure | A single, roughly 3,100-line `Orders.jsx` combines customer UI, staff UI, state, pricing, API calls, and success messaging. | Extract controlled presentation components while retaining the existing state and business handlers in the page. |
| Default order | `/order` starts with a default Ertib; `/order?food=...` selects the requested food. The first item opens expanded. | Preserve the initial item and selection. Present the default configuration compactly, with obvious customization and food-change actions. |
| Item editor | Food chips, presets, individual toggles, quantity controls, and two “Done” actions appear together. | Establish a clear hierarchy and reveal detailed customization only when needed. |
| Cart controls | Collapsed quantity buttons use `w-6 h-6`; edit/remove controls are also small. | Increase touch targets and reorganize rows so labels and totals remain readable on narrow screens. |
| Mixed configurations | `areItemsSameSpec`, `handleDoneCustomizing`, and `handleReview` merge identical specifications. | Make distinct configurations easy to identify and explain automatic merging in customer language. |
| Delivery | Guest/profile details can be restored and collapsed; name, phone, and location already exist. | Keep the shortcut, make saved details readable, and improve labels, focus, and field-level errors. |
| Reorder | “Load Usual” restores the last order and delivery/payment selection. | Keep it secondary, with a readable summary and clear copy that loading does not submit an order. |
| Checkout | The build-screen checkout bar sits above the mobile navigation; review actions are at the bottom of the review content. | Use a consistent action area in both stages and a sticky desktop summary. |
| Review | Items and delivery details are displayed, but editing requires returning to the general form. | Add targeted “Edit” links that return to the relevant item or delivery section. |
| Feedback | Review can display the same `message` twice. “Kitchen Active” is static text. | Show one relevant message and remove unsupported live-status claims. |
| Loading | A large animated waiting card is shown while fetching prices. A failed fetch clears loading without an explicit retry view. | Use a quieter loading presentation; track recovery/gating changes separately as described in Section 9. |

### Source files reviewed

- [Orders.jsx](../frontend/src/pages/Orders.jsx): order state, controls, validation, pricing, submission, and staff behavior.
- [Menu.jsx](../frontend/src/pages/Menu.jsx): entry through `/order?food=...`.
- [App.jsx](../frontend/src/App.jsx): route protection and service availability.
- [MobileBottomNav.jsx](../frontend/src/components/MobileBottomNav.jsx), [Navbar.jsx](../frontend/src/components/Navbar.jsx), and [InstallPwaBanner.jsx](../frontend/src/components/InstallPwaBanner.jsx): fixed/sticky layout interactions.
- [OrdersMenuWaitingCard.jsx](../frontend/src/components/OrdersMenuWaitingCard.jsx) and [index.css](../frontend/src/index.css): loading and shared styling.
- [orderRoutes.js](../backend/src/routes/orderRoutes.js): server-side validation, pricing, duplicate handling, creation, and editing contracts.

Use current code and API pricing as the implementation reference. `feature.md` contains historical product examples that do not fully match the current UI options; do not copy its example prices or package choices into the redesign.

## 3. Behavior that must remain unchanged

| Contract | Preservation requirement |
| --- | --- |
| Food defaults | Continue using `buildDefaultItem`. Preserve Ertib defaults, Fetira's three default eggs, one-pair default donut package, and default quantity of one. |
| Available options | Keep Normal/Special Ertib, the existing topping presets/toggles, Fetira extra-egg choices `0–3`, donut package choices `[1, 2]`, Sambusa, and Boiled Egg. Preserve stored item fields even when not exposed as current controls, including `Felafil` and legacy donut package values. |
| Price calculation | Keep `getUnitPrice`, `getDonutPackageUnitPrice`, line-total calculation, and order-total calculation equivalent. All displayed prices come from the existing pricing data. The backend remains authoritative. |
| Item matching | Preserve the exact `areItemsSameSpec` rules, including which fields are compared. Identical configurations merge at the existing completion/review boundaries; different configurations remain separate. |
| Adding food | Keep `addItem` semantics: simple items increment an existing line; configurable items create a default configuration to edit. Changing a line's food type still uses `buildDefaultItem` and resets that line. |
| Quantity/removal | Preserve quantity minimums and existing behavior: decrementing a collapsed line at one removes it; the expanded editor's decrement clamps at one. Make the difference explicit through button labels/icons. |
| Validation | Preserve customer/staff name requirements, current phone validation, required location, empty-cart checks, and backend error handling. Improve error presentation without introducing a new phone format or a block-only location restriction. |
| Availability | Preserve route-level service restrictions, selectable-food filtering, current automatic item replacement on availability updates, and confirmation checks. Do not silently redesign substitution rules. |
| Payments | Keep `cod` and `online`, default COD, existing restored selections, account details, copy actions, and `changeRequested: "exact"`. Receipt upload remains on the tracking page. |
| Submission | Preserve `POST /orders`, role-dependent `POST /orders/manual`, and edit `PUT /orders/track/:code`, including authorization headers and current payload fields. |
| Payload | Keep customer fields, item fields, numeric quantities, `unitPrice`, `lineTotal`, `total`, payment fields, optional FCM token, and permitted duplicate override. Presentation-only state must not enter the payload. |
| Duplicate orders | Preserve the `409 / EXISTING_PHONE_ORDER` flow, Edit/View actions, and existing role-gated override. Backend authorization remains authoritative. |
| Staff workflow | Preserve the current role branches, manual-order defaults, success modal, next-order reset, SMS choices/logging, and customer-device separation. Do not broaden staff permissions. |
| Persistence/notifications | Preserve existing storage keys and write timing, socket subscriptions/room joins, and notification-token registration. Do not introduce draft storage or analytics containing customer data. |
| Navigation | Preserve `?food=`, `?edit=`, tracking codes, `?justPlaced=1`, `#payment-card`, and edit redirects for unpaid/partially paid orders. |

Keep the exported helper names available if components move. Avoid a simultaneous rewrite of effects, state management, pricing utilities, or backend code.

## 4. Proposed customer experience

### A. Build order

1. Show a short title, “Your order,” and a lightweight stage indicator: “Order → Review.” Keep the menu back link.
2. Render the initial food as a compact card showing its configuration, quantity, unit price, and line total. Changing the expansion state must not change the item itself.
3. Keep “Customize” and “Change food” easy to find. “Change food” reveals the current food selector and retains its existing reset behavior; describe that changing food resets its options.
4. Provide a clearly visible “Add another item” action using the current available-food list. Five food types do not require search or a category navigation system.
5. Show delivery details below the cart, collapsed only under the existing prefill conditions. Keep “Change” visible and allow the full address to wrap.
6. Keep the quantity count, total, and “Review order” action visible in the action area. This action invokes the existing validation and merge flow.

The standard order path should not require opening customization or pressing “Done” before reviewing. Review already completes the merge step.

### B. Customize an item

- Use one inline expandable editor at a time, keeping the customer in the cart context. Avoid a new modal or bottom sheet for the first release.
- Show the food name and quantity prominently. For quantities above one, explain: “These options apply to all 3 items,” using the actual quantity.
- For Ertib, show Normal/Special and the existing Standard, No Spice, and Loaded presets first. Put individual existing controls in an expandable “Customize toppings and extras” group.
- Always show the selected configuration and paid extras in the summary, even when detailed controls are collapsed. Explain when a preset replaces the current topping/extra selection; preserve its exact mutations.
- For Fetira, show “Includes 3 eggs” and label extra eggs as additions per Fetira.
- For donuts, distinguish package size from quantity: “2 pairs / 4 donuts per package” and “3 packages.” Do not label package quantity as an individual donut count.
- For Sambusa and Boiled Egg, prioritize quantity; do not show irrelevant customization sections.
- Replace “Done Customizing • Put in Cart” with “Done.” Changes already update the cart immediately; do not imply a separate save or add operation.
- Preserve existing `describeItem` behavior where it is reused. Add a presentation formatter if clearer summaries are needed, explicitly showing omitted toppings and paid extras without mutating the item.

### C. Complex carts

- Each collapsed row shows food/variant, configuration summary, quantity, price, and labeled edit/remove controls. Allow multi-line summaries rather than truncating meaningful differences.
- Use “Increase quantity” for more of the same configuration. Use the existing add-food path for another configuration, with helper text such as “Want different toppings? Add another Ertib.”
- Example: two Normal Ertib with standard toppings and one Normal Ertib without spices must remain two separate lines. Editing both lines to identical specifications must merge their quantities under the existing rules.
- After a merge, show concise feedback such as “Combined matching Ertib items. Quantity: 3.” Restore focus to the remaining row.
- Distinguish configuration count from quantity: a cart may have three configurations and six ordered units. For donuts, ordered units are packages; show the donut count within the package description.
- Test editing/removing earlier rows while another editor is open. Index changes must never direct edits to the wrong configuration; see Section 9 for the existing index-handling risk.

### D. Delivery details

- Preserve one free-text location field and the existing Block 1–28 suggestions. Keep room information optional under the current validation rules.
- Add stable input IDs, associated labels, suitable autocomplete attributes, and telephone input hints. Keep mobile input text at least 16px.
- Place an explanatory error next to each invalid field using the existing validation results. Associate it with `aria-describedby` and `aria-invalid`.
- Retain first-invalid-field focus. Ensure native `required` validation and custom feedback cooperate instead of producing conflicting messages.
- Display saved name, phone, and location clearly. Keep guest checkout and the optional login link; do not add a login requirement.

### E. Review, payment, and completion

- Display delivery details, itemized configurations, payment choice, and total in that order.
- Add “Edit” beside delivery and each item. Return through the existing build stage, expand/focus the requested section, and preserve payment and all other values. Reviewing again still uses `handleReview`.
- Keep COD/online selection in review. Use accessible selection controls and clear selected states.
- For online payment, use concise guidance: “Place your order, then complete your transfer and upload your receipt on the tracking page.” Preserve account information and copy actions without claiming that placing an order means payment is verified.
- Use “Place order · {total} Birr” for new customer orders and “Save changes · {total} Birr” when editing. Retain distinct staff submission actions.
- Reuse the existing loading state and disable submission controls during a request. Do not add automatic order-submission retries.
- Keep the existing success destinations. The page polish must not add a customer success screen before tracking or relocate payment upload.

## 5. Layout, visual design, and accessibility

| Concern | Implementation target |
| --- | --- |
| Visual style | Keep the existing amber brand and neutral surfaces; use one clear primary action, fewer decorative badges, consistent card spacing, and readable text. |
| Small screens | One column with wrapping cart rows. Validate at 320, 375, and 430 CSS pixels without horizontal overflow. |
| Tablet | Keep a single content column until there is room for a useful summary; validate at 768px. |
| Desktop | At approximately 1024px and above, use a wider container with cart/delivery on the left and a sticky summary/action panel on the right. |
| Persistent actions | On mobile, position the action bar above the existing bottom navigation. Reuse the 58px navigation height plus safe-area inset through a shared layout value where practical. |
| Overlays | Reserve sufficient content space for the measured action-bar height, bottom navigation, and safe area. Check the PWA banner, duplicate alert, toast, and staff modal for overlap. |
| Keyboard | Test the on-screen keyboard with delivery inputs. Use an in-flow action area while necessary if a fixed bar obscures the focused field. |
| Touch | Target at least 44×44px interactive hit areas for quantity, edit, remove, expansion, and payment controls. Keep remove sufficiently separated from increment. |
| Typography | Use approximately 16px primary/body text and at least 14px important supporting text. Avoid small uppercase labels for essential choices. |
| Contrast/focus | Verify readable text and visible focus; target at least 4.5:1 contrast for normal text and 3:1 for large text and essential control boundaries. |
| Semantics | Use native buttons, labeled input groups, radio semantics for exclusive choices, and `aria-expanded`/`aria-controls` for expandable content. |
| Announcements | Use one restrained live region for cart updates and status feedback. Do not announce every total twice through separate desktop/mobile summaries. |
| Motion | Honor reduced-motion preferences and avoid decorative loading animations that distract from ordering. |

Do not render duplicate editable forms or duplicate element IDs to support desktop and mobile. Prefer one responsive action region; any repeated summaries must remain read-only and non-duplicative for assistive technology.

## 6. Component and file plan

These paths are proposed; create only components that have a clear responsibility.

| File | Responsibility/change |
| --- | --- |
| `frontend/src/pages/Orders.jsx` | Retain order state, effects, pricing, validation, submission, routing, and role decisions; compose the presentation components. |
| `frontend/src/components/order/OrderItemCard.jsx` | Compact row, expanded state, configuration summary, quantity/edit/remove controls. |
| `frontend/src/components/order/ItemCustomizer.jsx` | Existing product-specific choices, presets, and extras using callbacks supplied by the page. |
| `frontend/src/components/order/AddItemPicker.jsx` | Available-food selection and the current add-item behavior. |
| `frontend/src/components/order/DeliveryDetails.jsx` | Saved details and the existing fields with accessible error presentation. |
| `frontend/src/components/order/OrderReview.jsx` | Item/delivery review, targeted edit actions, and payment presentation. |
| `frontend/src/components/order/OrderActionBar.jsx` | Responsive total, count, and stage-/role-aware primary actions. |
| `frontend/src/components/order/OrderFeedback.jsx` | One location for page status/errors and the existing duplicate-order actions. |
| `frontend/src/components/OrdersMenuWaitingCard.jsx` | Quieter, accessible loading presentation without changing fetching behavior. |
| `frontend/src/index.css` | Only necessary shared layout variables, focus treatment, and reduced-motion rules; scope order styles. |
| `frontend/src/components/MobileBottomNav.jsx` | Only if needed to share its height/layout contract with checkout. Keep its navigation behavior. |
| `frontend/src/components/InstallPwaBanner.jsx` | Only if overlap is reproduced; make its order-page positioning compatible without changing installation logic. |

Keep new components controlled: receive values, calculated totals, errors, and callbacks through props. Do not duplicate cart/customer/payment state or API calls in them. Reuse React, Tailwind, and the installed icons; no new production UI library is required.

## 7. Implementation sequence

### Phase 1 — Establish the baseline

- [ ] Capture the current build/review screens for guest, returning customer, edit mode, and staff mode using local or mocked data.
- [ ] Record expected requests, totals, redirects, and storage effects for the scenarios in Section 8.
- [ ] Record existing lint/build failures separately from failures introduced by this work.
- [ ] Measure taps and completion time for one standard order and one mixed/customized cart.
- [ ] Classify the risks in Section 9 before making behavior changes.

**Exit condition:** Current behavior is reproducible, with a clear list of protected contracts and pre-existing issues.

### Phase 2 — Extract presentation components

- [ ] Extract cart row/customizer, delivery, review, and action-area markup in small commits.
- [ ] Pass the existing handlers and state through props; keep effects and request construction in `Orders.jsx`.
- [ ] Keep exported helpers and staff success messaging compatible.
- [ ] Check the baseline customer, edit, and staff flows after extraction.

**Exit condition:** Component extraction alone causes no intentional visual or behavioral change.

### Phase 3 — Improve cart and customization

- [ ] Implement compact initial presentation, clear product-change/add actions, and progressive customization.
- [ ] Make quantities, package units, variant differences, paid extras, and omitted toppings easy to scan.
- [ ] Enlarge controls and preserve the current quantity/removal and merge behaviors.
- [ ] Provide merge feedback and reliable focus restoration.

**Exit condition:** Simple orders need no mandatory customization step; mixed configurations remain distinguishable and produce equivalent totals/items.

### Phase 4 — Improve delivery and review

- [ ] Add accessible labels, field errors, and readable saved-delivery summaries.
- [ ] Add targeted review edit links and stage-appropriate action labels.
- [ ] Simplify payment instructions while preserving payment choices and destinations.
- [ ] Consolidate duplicate status rendering and retain duplicate-order recovery actions.

**Exit condition:** Customers can correct any item or delivery field without losing their cart or payment selection.

### Phase 5 — Responsive and accessibility polish

- [ ] Implement desktop summary and mobile persistent actions for both stages.
- [ ] Verify safe areas, keyboard behavior, navigation/banner overlap, wrapping, zoom, and reduced motion.
- [ ] Verify keyboard-only completion, focus after expand/edit/remove/merge, and screen-reader labels.
- [ ] Compare request counts and loading behavior with the baseline; avoid new API calls on ordinary UI interactions.

**Exit condition:** All supported viewports remain usable, with no covered controls or inaccessible essential actions.

### Phase 6 — Regression verification and release

- [ ] Complete the scenario matrix and compare payloads, totals, permissions, storage effects, and redirects with the baseline.
- [ ] Run frontend lint and production build; document any unchanged pre-existing failures.
- [ ] Repeat the timed usability tasks and record observed results.
- [ ] Review the final diff for accidental backend, pricing, notification, or storage-contract changes.
- [ ] Release through the existing deployment process with a reversible frontend change set.

**Exit condition:** Protected behaviors match, usability targets are assessed, and no new blocking defect remains.

## 8. Validation and acceptance criteria

### Functional regression matrix

| Scenario | Required result |
| --- | --- |
| First-time guest, default Ertib, COD | Existing defaults; required delivery fields; correct request and customer tracking redirect. |
| Entry from each menu food link | Correct initial food and defaults for all five types. |
| Returning guest / signed-in customer | Existing delivery restoration and review behavior; no extra login requirement. |
| Load usual | Same stored items/details/payment restored; no automatic submission; current pricing/availability behavior retained. |
| Ertib presets and individual extras | Same fields and prices before/after; presets still reset exactly the same fields. |
| Same food, different configurations | Remain separate until their specifications actually match. |
| Matching configurations | Quantities merge on Done/review without losing units or misdirecting the next edit. |
| Fetira | Three default eggs; extra choices `0–3`; unit price and line total correct for multiple quantities. |
| Donut | Package sizes `[1, 2]`; quantity means packages; supported stored legacy values are preserved when loaded. |
| Sambusa / Boiled Egg | Repeated add increments the existing simple line. |
| Remove/decrement | Existing behavior at quantity one; deleting the last line exposes the add menu and prevents empty review. |
| Large mixed cart | At least ten lines with several same-food variants; all rows reachable, distinguishable, and editable. |
| Delivery errors | Same validation rules; clear inline feedback; first relevant field focused. |
| Back and targeted edit | Cart, delivery, and payment selection preserved when moving between stages. |
| Online payment | Existing `online` payload and tracking payment anchor; copy controls retain exact values. |
| Existing order edit | Load existing order; submit PUT; preserve paid/unpaid/partially-paid redirect behavior. |
| Duplicate phone order | Existing alert, Edit/View actions, and role-dependent override; server rejects unauthorized attempts as before. |
| Staff roles | Existing manual-order routing, success modal, reset, and SMS choices preserved; test server permission differences explicitly. |
| Availability/service changes | Existing route gating, substitution, and confirmation checks preserved; changed visible values update correctly. |
| Live pricing update | All displayed totals update from the same pricing data; do not cache stale totals in child components. |
| Request failure / repeated click | Useful existing error shown once; cart retained; submitting state disables controls; no automatic retry. |
| Notification/persistence | Same customer storage writes, socket joins, and token registration; staff behavior remains separate. |

### Verification approach

There is no frontend test script configured in `frontend/package.json`. For implementation, add a small browser interaction suite with mocked API/socket boundaries to cover the high-risk flows: configuration merging, targeted editing, create/edit request selection, duplicate responses, and payment redirects. Assert user outcomes and request contracts rather than CSS classes or component internals.

Use fixtures to compare pre/post request bodies, allowing only expected dynamic values such as tokens. Exercise real server integration only against an isolated development/test service; `backend/test-api-suite.js` uses configured credentials and service data and is not a replacement for frontend interaction coverage. Stub SMS, payment, and notification side effects during UI verification.

Run existing frontend checks from the repository root:

```powershell
npm --prefix frontend run lint
npm --prefix frontend run build
```

These are implementation-phase checks. This planning-only change does not require running the app or submitting orders.

### Usability targets

Treat these as proposed acceptance targets, not measured improvements or guarantees:

- At least a 25% reduction in median completion time for the standard-order task compared with the recorded baseline, without increasing wrong-item or wrong-quantity errors.
- At least 90% unassisted completion across 20 representative task attempts; report participant count and raw outcomes rather than treating a small study as conclusive.
- A returning customer can load the usual order, review, and confirm in three primary actions when no correction is needed.
- A standard order can reach review without opening detailed customization.
- Every review item and the delivery section has a direct edit action.
- No horizontal overflow at the listed widths; no essential content hidden by navigation, action bars, keyboard, or banners.
- Protected totals, item specifications, API contracts, and role permissions match the baseline across the functional matrix.

Measure from an interactive order page to the confirmation action. Record initial network loading and subsequent payment/receipt time separately. Use the same devices, data, and task scripts before and after; include a mixed cart with different Ertib configurations, Fetira extras, and multiple donut packages.

## 9. Risks and boundaries

| Risk found during inspection | Handling |
| --- | --- |
| Active item uses an array index; completing one edit can merge/remove a row before another row is selected. | Reproduce the sequence before extraction. Do not assume stable selection. If a fix is needed, isolate it as a tested behavior-preserving correction; any UI identity stays outside submitted items. |
| Availability updates automatically replace unavailable lines, potentially resetting their options/quantity. | Preserve this current behavior in the UI-only work. A non-mutating notice can explain it, but replacing it with a customer-choice flow is a separate logic change. |
| Failed pricing fetch can leave an order form with no pricing and zero computed prices. | Record a separate reliability task for explicit retry/error state and price-readiness gating. Do not claim that new submission blocking is merely styling; implement it as a distinct, tested behavioral change if included later. |
| Reorder is currently visible during edit mode; async profile, availability, and edit loading can interact. | Include edit-entry and restored-data scenarios in baseline verification. New hydration precedence or restrictions on reorder are separate corrections, not silent consequences of component extraction. |
| Staff-like role detection in the frontend is broader than some server permissions. | Preserve the current boundaries; test each role against server responses. Do not “fix” UI errors by widening backend access. |
| Global styles and persistent overlays affect other pages. | Scope styling and recheck menu, tracking, and staff screens if shared layout files change. |
| Simplification could hide important choices. | Keep every existing option reachable, selected extras visible, and configuration differences readable in cart and review. |

Out of scope: backend/schema changes, product/pricing changes, new toppings or package sizes, coupons, new payment methods, changing phone normalization, automatic retries/idempotency redesign, draft-cart persistence, a global state-library migration, and a full tracking/admin redesign.

## 10. Definition of done

- [ ] The revised build/review screens satisfy the interaction and responsive design in this plan.
- [ ] Existing supported simple and complex orders produce equivalent item specifications and totals.
- [ ] Submission, editing, payment handoff, permissions, notifications, and staff workflows retain their existing contracts.
- [ ] Functional, accessibility, and device checks pass, with any pre-existing issues explicitly recorded.
- [ ] Before/after usability observations and screenshots are available for review.
- [ ] The implementation contains only scoped UI changes plus any separately identified and tested corrections.

Recommended delivery order: baseline → presentation extraction → cart/customization → delivery/review → responsive/accessibility polish → regression and usability verification.


## Faster customer journey follow-up (2026-11-02)

Implemented after approval of the Choose ? Confirm ? Track proposal:

- Quick Add adds standard food options immediately and combines identical specifications. Customize remains a separate action for Ertib, Fetira and donut packages. The picker stays open for adding several foods.
- Checkout displays Review order and the live total. Confirmation still shows items, delivery and payment choice with the existing submit contract.
- Saved delivery remains compact with Change. First-time entry no longer collapses while typing; Done closes valid details explicitly. Existing validation is retained.
- Order again restores previous choices using current prices, excludes unavailable foods with a visible notice, and requires review before submission. It is hidden while editing an existing order and disabled until pricing is loaded.
- Receipt submission is the primary action as soon as an image is selected. Reference and amount are optional under a disclosure; uncertainty warnings remain visible. Customers can submit during either OCR pass. Successful upload focuses tracking guidance and shows payment verification pending. Failed upload retains the image and corrections for retry.
- Tracking presents the next action for unpaid/rejected/partial payments, pending verification, preparation, delivery and cancellation. Rejected proof can be resubmitted through the same existing payment-proof endpoint.

No backend/schema changes were required for this follow-up. OCR remains a client-side convenience: submitting early cancels that scan and sends the original receipt to the existing staff review process. This does not introduce a server OCR queue or automatic payment approval. Actual upload time still depends on the customer's connection. Existing pricing, customization, duplicate-order handling, payment verification and delivery status transitions are retained.

Validation: 31 browser checks passed across ordering, receipt processing and development service-worker recovery; 59 OCR unit checks passed. Added checks cover standard-versus-custom item merging, uninterrupted first-time delivery entry, current-price reordering with unavailable items, receipt-only submission, failed-upload retry, and next-step messages. Mobile visual checks include quick Add at 320px and receipt submission at 375px. Production build passes with the existing large-chunk warning. Real-receipt accuracy and actual customer completion-time improvement remain unmeasured.

Optional notification setup now follows the tracking card so it does not push the next action off the initial screen. Component/test lint passes; pre-existing lint errors remain in Orders.jsx and TrackingInfoCard.jsx.


## First-time ordering guide (2026-11-02)

Added a five-step arrow walkthrough pointing to quantity, adding food, customization, delivery details and Review order. It starts automatically when this browser has no saved delivery/previous order or guide-dismissal record. Returning customers can open Show ordering guide manually. Finishing, skipping or pressing Escape remembers dismissal under ertib_order_guide_v1. The guide is excluded from staff ordering and existing-order edit screens.

The guide scrolls each real control into view, highlights it, and positions its explanation and arrow around it. Next, Back and Skip are available; a native modal with keyboard wrapping keeps interaction in the guide. Closing restores focus and the original scroll position. It does not click controls, change cart data or send an order request. Short viewports allow scrolling within the explanation card.

Browser checks cover 320px, 375px and 1280px walkthrough geometry, completion/dismissal persistence, keyboard navigation, replay with existing customizations, and exclusion from order editing. Existing checkout regression checks cover create/edit payloads, totals, duplicate recovery, staff flow and responsive layouts.
