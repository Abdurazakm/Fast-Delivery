import { test, expect } from '@playwright/test';

// Monday. Ordering closes at 6:00 PM in Addis Ababa, which is 15:00 UTC.
const OPEN = '2026-11-02T14:00:00Z';
const CLOSED = '2026-11-02T15:01:00Z';
const ertib = { foodType: 'ertib', ertibType: 'special', quantity: 2, ketchup: true, spices: true, unitPrice: 170, lineTotal: 340 };
const base = {
  id: 1, trackingCode: 'FD-123456', status: 'pending', total: 430, amountPaid: 0, location: 'Block 12',
  paymentMethod: 'cod', paymentStatus: 'pending_cash', createdAt: '2026-11-02T13:00:00Z', statusHistory: [],
  customerName: 'Test', phone: '0911234567',
  items: [ertib, { foodType: 'sambusa', quantity: 3, unitPrice: 30, lineTotal: 90 }],
};
const online = { paymentMethod: 'online', paymentStatus: 'unpaid' };

async function setup(page, { order = {}, now = OPEN, user = null, latest = [], history = [], known } = {}) {
  const state = { order: order && { ...base, ...order }, writes: [] };
  let send;
  let startListening;
  const isListening = new Promise(resolve => { startListening = resolve; });
  // Like the server: the page hears it once it has joined, and the order is
  // already changed if the page asks for it again.
  state.push = async (name, payload) => {
    await isListening;
    if (name === 'order:updated') Object.assign(state.order, payload);
    send(`42${JSON.stringify([name, payload])}`);
  };
  await page.clock.setFixedTime(new Date(now));
  await page.routeWebSocket(/socket\.io/, ws => {
    ws.send('0{"sid":"a","upgrades":[],"pingInterval":25000,"pingTimeout":60000,"maxPayload":1000000}');
    send = message => ws.send(message);
    ws.onMessage(message => {
      if (message.startsWith('40')) ws.send('40{"sid":"b"}');
      if (message.includes('"join-order"')) startListening();
    });
  });
  await page.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    let json = {};
    if (path === '/auth/me') json = user;
    if (path === '/availability') json = { weeklyDays: ['Mon'], cutoffTime: '18:00', itemAvailability: {} };
    if (path === '/server-time') json = { serverTime: now };
    if (path === '/orders/pricing') json = { ertibNormalPrice: 145, ertibSpecialPrice: 170, wrapNormalPrice: 150, sambusaPrice: 30 };
    if (path === '/orders/latest') json = latest;
    if (path === '/orders/my-history') json = history;
    if (path.startsWith('/orders/track/')) {
      if (!state.order || !path.includes(state.order.trackingCode)) {
        return route.fulfill({ status: 404, json: { message: 'Order not found' } });
      }
      if (request.method() !== 'GET') state.writes.push([request.method(), request.postDataJSON()]);
      if (request.method() === 'DELETE') state.order.status = 'canceled';
      if (request.method() === 'PUT') Object.assign(state.order, request.postDataJSON());
      json = request.method() === 'GET' ? state.order : { order: state.order, ...state.order };
    }
    return route.fulfill({ json });
  });
  await page.route('**/src/utils/receiptOcr*', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'export const warmReceiptScanner = async () => {}; export const scanReceiptImage = async () => ({ success: false });',
  }));
  await page.addInitScript(({ signedIn, known }) => {
    localStorage.setItem('pwa_install_dismissed_until', '9999999999999');
    localStorage.setItem('ertib_order_guide_v1', 'seen');
    if (signedIn) localStorage.setItem('token', 'local-mocked-auth');
    localStorage.setItem('ertib_guest_delivery', JSON.stringify({ customerName: 'Test', phone: '0911234567', location: 'Block 12' }));
    if (known && !sessionStorage.getItem('visited')) localStorage.setItem('last_order_tracking', known);
    sessionStorage.setItem('visited', '1');
  }, { signedIn: Boolean(user), known });
  return state;
}
const title = page => page.locator('#order-status');
const customer = { id: 17, role: 'user', name: 'Test', phone: '+251911234567', block: 'Block 12' };

test('the page follows the food from received to delivered', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/track/FD-123456');
  await expect(title(page)).toHaveText('We got your order');
  await expect(page.locator('#order-next-step')).toContainText(/Arrives 7:00 – 8:00 PM at.Block.12\./);
  await expect(page.getByLabel('Payment')).toContainText('Pay 430 Birr in cash');
  const food = page.getByRole('region', { name: 'Your food' });
  await expect(food).toContainText('2 × Special Ertib');
  await expect(food).toContainText('430 Birr');
  for (const [status, heading, step] of [
    ['in_progress', "We're cooking your food", 'Cooking'], ['arrived', 'Your food is here!', 'At your block'],
  ]) {
    await state.push('order:updated', { id: 1, trackingCode: 'FD-123456', status });
    await expect(title(page)).toHaveText(heading);
    await expect(page.locator('[aria-current="step"]')).toHaveText(step);
  }
  await expect(page.getByLabel('Payment')).toHaveText('Pay 430 Birr in cash');
  await expect(page.getByRole('link', { name: 'Change order' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
  await state.push('order:updated', { id: 1, trackingCode: 'FD-123456', status: 'delivered' });
  await expect(title(page)).toHaveText('Enjoy your food!');
  await expect(page.getByLabel('Payment')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Order again' })).toBeVisible();
});

test('news about the order on the screen is not said twice', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/track/FD-123456');
  await expect(title(page)).toHaveText('We got your order');
  await state.push('order:notification', {
    type: 'status', status: 'arrived', orderId: 1, trackingCode: 'FD-123456',
    title: 'Your food is here!', message: 'Only in the pop-up',
  });
  await state.push('order:updated', { id: 1, trackingCode: 'FD-123456', status: 'arrived' });
  await expect(title(page)).toHaveText('Your food is here!');
  await expect(page.getByText('Only in the pop-up')).toHaveCount(0);
});

for (const [name, order, lines] of [
  ['too much money', { ...online, paymentStatus: 'paid', amountPaid: 500 }, ['Paid', 'The rider gives you 70 Birr back in cash']],
  ['a part of the money', { ...online, paymentStatus: 'partially_paid', amountPaid: 340 }, ['You paid 340 of 430 Birr', 'Send 90 Birr']],
  ['a receipt that was not accepted', { ...online, paymentStatus: 'rejected' }, ["We couldn't accept your receipt", 'Send 430 Birr']],
  ['a receipt we are checking', { ...online, paymentStatus: 'verifying' }, ["We're checking your receipt"]],
  ['a receipt, then changed to cash', { paymentStatus: 'verifying' }, ["We're checking your receipt"]],
]) {
  test(`the payment box is clear for ${name}`, async ({ page }) => {
    await setup(page, { order });
    await page.goto('/track/FD-123456');
    for (const line of lines) await expect(page.locator('#payment-card')).toContainText(line);
    await expect(page.getByText(/Pay .* in cash/)).toHaveCount(0);
  });
}

test('a wrong receipt can be replaced, or kept after all', async ({ page }) => {
  await setup(page, { order: { ...online, paymentStatus: 'verifying' } });
  await page.goto('/track/FD-123456');
  await page.getByRole('button', { name: 'Send another photo' }).click();
  await expect(page.getByText('Add a screenshot')).toBeVisible();
  await expect(page.getByText('0954724664')).toHaveCount(0); // They already paid.
  await page.getByRole('button', { name: 'Keep the photo I sent' }).click();
  await expect(page.getByText("We're checking your receipt")).toBeVisible();
});

test('an order is changed from its own page, which then says it is saved', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/track/FD-123456');
  await page.getByRole('link', { name: 'Change order' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Change your order');
  await page.getByRole('button', { name: /^Save changes/ }).click();
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
  await expect(page.getByText('Your changes are saved.')).toBeVisible();
  expect(state.writes.map(([method]) => method)).toEqual(['PUT']);
  await page.reload();
  await expect(title(page)).toHaveText('We got your order');
  await expect(page.getByText('Your changes are saved.')).toHaveCount(0);
});

test('Back from changing an order returns to that order', async ({ page }) => {
  await setup(page);
  await page.goto('/track/FD-123456');
  await page.getByRole('link', { name: 'Change order' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Change your order');
  await page.getByRole('button', { name: /^Change Ertib/ }).click();
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await back.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Change your order');
  await back.click();
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
  await expect(title(page)).toHaveText('We got your order');
});

test('a closed message goes back to the page before, not to the home page', async ({ page }) => {
  await setup(page, { now: CLOSED });
  await page.goto('/track/FD-123456');
  await page.getByRole('banner').getByRole('link', { name: /^Order/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
  // Opened from a link there is no page before, so it goes home.
  await page.goto('/order');
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('an order that is too late to change leads back to that order', async ({ page }) => {
  await setup(page);
  await page.route('**/api/orders/track/*/edit', route => route.fulfill({
    status: 409, json: { message: "Your food is already at your block, so this order can't be changed." },
  }));
  await page.goto('/order?edit=FD-123456');
  await expect(page.getByRole('alert')).toContainText('Your food is already at your block');
  await page.getByRole('link', { name: 'See this order' }).click();
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
});

test('canceling is easy to back out of, and says why it failed', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/track/FD-123456');
  await page.getByRole('button', { name: 'Cancel order' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel this order?' });
  await dialog.getByRole('button', { name: 'Keep my order' }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.writes).toEqual([]);
  await page.route('**/api/orders/track/FD-123456', route => route.request().method() === 'DELETE'
    ? route.fulfill({ status: 409, json: { message: 'Your food is already at your block.' } }) : route.fallback());
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await dialog.getByRole('button', { name: 'Cancel order' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Your food is already at your block.');
  await expect(dialog.getByRole('button', { name: 'Cancel order' })).toBeEnabled();
});

test('after closing the page says why nothing can be changed', async ({ page }) => {
  await setup(page, { now: CLOSED });
  await page.goto('/track/FD-123456');
  await expect(page.getByText('Changes closed at 6:00 PM.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change order' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Call us' })).toHaveAttribute('href', 'tel:+251954724664');
  await expect(page.getByRole('link', { name: 'Telegram' })).toHaveAttribute('href', /^https:\/\/t\.me\/ABDURAZACQ\?/);
});

test('Track opens the order of this phone, or asks for the code', async ({ page }) => {
  await setup(page, { known: 'FD-123456' });
  await page.goto('/track');
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
  await expect(title(page)).toHaveText('We got your order');
  await page.evaluate(() => { localStorage.removeItem('last_order_tracking'); localStorage.removeItem('order_codes'); });
  await page.goto('/track');
  await page.getByRole('button', { name: 'Find my order' }).click();
  await expect(page.getByRole('alert')).toHaveText('The code has 6 numbers.');
  await page.getByLabel('Order code').fill('123456');
  await page.getByRole('button', { name: 'Find my order' }).click();
  await expect(title(page)).toHaveText('We got your order');
});

test('Track opens the open order of an account on a new phone', async ({ page }) => {
  await setup(page, { user: customer, latest: [{ ...base, trackingCode: 'FD-999999', status: 'delivered' }, base] });
  await page.goto('/track');
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
});

test('an old code is explained and then forgotten', async ({ page }) => {
  await setup(page, { order: null, known: 'FD-111111' });
  await page.goto('/track');
  await expect(page.getByRole('alert')).toHaveText('We have no order FD-111111 for today.');
  await expect(page.getByRole('link', { name: 'Order food', exact: true })).toHaveAttribute('href', '/order');
  expect(await page.evaluate(() => localStorage.getItem('last_order_tracking'))).toBeNull();
});

test('without internet the order can be tried again', async ({ page }) => {
  await setup(page);
  let isDown = true;
  await page.route('**/api/orders/track/FD-123456', route => isDown ? route.abort() : route.fallback());
  await page.goto('/track/FD-123456');
  await expect(page.getByRole('alert')).toHaveText("We can't open your order. Check your internet.");
  isDown = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(title(page)).toHaveText('We got your order');
});

test('the home page leads a guest back to their order', async ({ page }) => {
  await setup(page, { known: 'FD-123456', order: { status: 'in_progress' } });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Your order' }).getByRole('link');
  await expect(card).toContainText("We're cooking your food");
  await card.click();
  await expect(page).toHaveURL(/\/track\/FD-123456$/);
});

for (const from of ['tracking', 'the profile']) {
  test(`order again from ${from} puts the same food in the basket`, async ({ page }) => {
    const done = { ...base, status: 'delivered' };
    await setup(page, { order: done, user: from === 'tracking' ? null : customer, history: [done], latest: [done] });
    if (from === 'tracking') {
      await page.goto('/track/FD-123456');
      await page.getByRole('link', { name: 'Order again' }).click();
    } else {
      await page.goto('/profile');
      await page.getByRole('button', { name: 'Order again' }).first().click();
    }
    await expect(page).toHaveURL(/\/order/);
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('ertib_basket')).map(item => [item.foodType, item.quantity])))
      .toEqual([['ertib', 2], ['sambusa', 3]]);
    // Straight to the end of the order, with today's prices.
    await expect(page.getByRole('button', { name: /^Order · 430 Birr/ })).toBeVisible();
  });
}

for (const width of [320, 390]) {
  test(`nothing is wider than a ${width}px phone`, async ({ page }) => {
    const state = await setup(page);
    await page.setViewportSize({ width, height: 640 });
    for (const order of [{}, { ...online }, { ...online, paymentStatus: 'partially_paid', amountPaid: 340 }, { status: 'no_show' }]) {
      Object.assign(state.order, base, order);
      await page.goto('/track/FD-123456');
      await expect(title(page)).toBeVisible();
      // Cards must also fit, not only the page, which hides what sticks out.
      const tooWide = await page.locator('.track, .track *').evaluateAll(list => list
        .filter(el => !el.closest('.sr-only, [aria-hidden]') && el.getBoundingClientRect().right > innerWidth + 0.5)
        .map(el => el.className || el.tagName));
      expect(tooWide).toEqual([]);
    }
  });
}
