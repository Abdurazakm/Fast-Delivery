import { test, expect } from '@playwright/test';

const order = (id, status, extra = {}) => ({
  id, status, trackingCode: `FD-10000${id}`, customerName: `Customer ${id}`, phone: `091123456${id}`,
  location: 'Block 1', total: 290, paymentMethod: 'online', paymentStatus: 'unpaid', amountPaid: 0,
  createdAt: new Date().toISOString(), statusHistory: [],
  items: [{ foodType: 'ertib', ertibType: 'normal', quantity: 2, ketchup: true, spices: true, Felafil: true, unitPrice: 145, lineTotal: 290 }],
  ...extra,
});
const prices = Object.fromEntries([
  'sambusa', 'boiledEgg', 'ertibNormal', 'ertibSpecial', 'wrapNormal', 'wrapSpecial', 'fetiraBase',
  'fetiraExtraEgg', 'donut1PairPackage', 'donut2PairPackage', 'donut4PairPackage', 'donut6PairPackage',
  'extraKetchup', 'doubleFelafil',
].flatMap(name => [[`${name}Price`, 145], [`${name}Cost`, 125]]));

// `state` can be changed during a test: signIn is what /auth/me does. Without a
// role the visitor is a guest. The live connection acts like the server: it
// lets nobody into the staff room without a login.
async function setup(page, { role = 'user', orders = [], signIn = 'ok' } = {}) {
  const state = {
    orders, signIn, role, writes: [], push: () => {}, disconnect: () => {},
    inStaffRoom: false, live: [], orderRooms: new Set(), links: [],
  };
  await page.routeWebSocket(/socket\.io/, ws => {
    ws.send('0{"sid":"a","upgrades":[],"pingInterval":25000,"pingTimeout":60000,"maxPayload":1000000}');
    state.push = (...event) => ws.send(`42${JSON.stringify(event)}`);
    state.disconnect = () => { state.inStaffRoom = false; state.orderRooms.clear(); ws.close(); };
    ws.onMessage(message => {
      if (message.startsWith('40')) {
        state.device = JSON.parse(message.slice(2)).device;
        ws.send('40{"sid":"b"}');
      }
      if (!message.startsWith('42')) return;
      const [name, ...values] = JSON.parse(message.slice(2));
      state.live.push([name, ...values]);
      if (name === 'join-admin' && values[0]) state.inStaffRoom = true;
      if (name === 'leave-admin') state.inStaffRoom = false;
      if (name === 'join-order') state.orderRooms.add(values[0]);
      if (name === 'leave-order') state.orderRooms.delete(values[0]);
    });
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    if (request.method() !== 'GET') state.writes.push([request.method(), path, request.postDataJSON()]);
    if (path === '/notifications/register-token') {
      state.links.push([request.headers().authorization || null, request.postDataJSON()]);
    }
    let json = {};
    if (path === '/auth/me') {
      if (state.signIn === 'offline') return route.abort();
      if (state.signIn !== 'ok') return route.fulfill({ status: state.signIn, json: {} });
      json = { id: 17, role: state.role, name: 'Test Person', phone: '+251911234567' };
    }
    if (path === '/auth/login') json = {
      token: 'fresh-login', user: { id: 17, role: state.role, name: 'Test Person', phone: '+251911234567' },
    };
    if (path === '/availability') json = {
      weeklyDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], cutoffTime: '23:59', itemAvailability: {},
    };
    if (path === '/server-time') json = { serverTime: new Date().toISOString() };
    if (path === '/orders/pricing' || path === '/admin/pricing') json = prices;
    if (path === '/orders') json = { data: state.orders };
    if (['/orders/manual-orders', '/orders/my-history'].includes(path)) json = [];
    if (path === '/orders/latest') json = state.orders;
    if (path.startsWith('/orders/track/')) {
      json = request.method() === 'DELETE'
        ? { order: { ...state.orders[0], status: 'canceled' } } : state.orders[0];
    }
    await route.fulfill({ json });
  });
  await page.addInitScript(role => {
    localStorage.setItem('ertib_order_guide_v1', 'seen');
    localStorage.setItem('pwa_install_dismissed_until', '9999999999999');
    if (role && !sessionStorage.getItem('signed-in-once')) {
      sessionStorage.setItem('signed-in-once', '1');
      localStorage.setItem('token', 'local-mocked-auth');
      localStorage.setItem('role', role);
    }
  }, role);
  return state;
}
const token = page => page.evaluate(() => localStorage.getItem('token'));

for (const failure of ['offline', 500]) {
  test(`staff stay signed in after a failed start (${failure}) and can try again`, async ({ page }) => {
    const state = await setup(page, { role: 'employ', signIn: failure });
    await page.goto('/admin');
    await expect(page.getByText("Can't connect right now")).toBeVisible();
    await expect(page.getByText(/access denied/i)).toHaveCount(0);
    expect(await token(page)).toBeTruthy();
    state.signIn = 'ok';
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });
}
test('the profile page survives a weak signal and loads by itself', async ({ page }) => {
  const state = await setup(page, { signIn: 'offline' });
  await page.goto('/profile');
  await expect(page.getByText("Can't connect right now")).toBeVisible();
  state.signIn = 'ok';
  await expect(page.getByText('Test Person').first()).toBeVisible({ timeout: 10000 });
  await expect(page).toHaveURL(/\/profile$/);
  expect(await token(page)).toBeTruthy();
});
test('a refused login still signs the person out', async ({ page }) => {
  await setup(page, { signIn: 401 });
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login$/);
  expect(await token(page)).toBeNull();
});

for (const role of ['admin', 'employ', 'supleyer']) {
  test(`${role} gets live orders, also after leaving the dashboard`, async ({ page }) => {
    const state = await setup(page, { role, orders: [order(1, 'pending')] });
    await page.goto('/admin');
    await expect(page.getByRole('checkbox', { name: '2 × normal Both' })).toBeVisible();
    await expect.poll(() => state.inStaffRoom).toBe(true);
    state.orders = [order(1, 'pending'), order(2, 'pending')];
    state.push('admin:orders-changed', {});
    await expect(page.getByRole('checkbox', { name: '4 × normal Both' })).toBeVisible();
    await page.locator('a[href="/"]:visible').first().click();
    await expect(page).toHaveURL(/\/$/);
    await page.waitForTimeout(300);
    expect(state.inStaffRoom).toBe(true);
    // The server checks this login; asking without one is refused.
    expect(state.live).toContainEqual(['join-admin', 'local-mocked-auth']);
    state.disconnect();
    await expect.poll(() => state.inStaffRoom, { timeout: 15000 }).toBe(true);
  });
}
test('customers are not placed in the staff room', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/');
  await expect.poll(() => state.live).toContainEqual(['join-user', 17, 'local-mocked-auth']);
  await page.waitForTimeout(500);
  expect(state.inStaffRoom).toBe(false);
});
test('signing in and out starts and stops live orders for staff', async ({ page }) => {
  const state = await setup(page, { role: null });
  state.role = 'employ';
  await page.goto('/login');
  await page.getByPlaceholder('09... or 07...').fill('0911234567');
  await page.getByPlaceholder('Enter your password').fill('local-test-only');
  await page.locator('form button[type="submit"]').click();
  await expect.poll(() => state.inStaffRoom).toBe(true);
  expect(state.live).toContainEqual(['join-admin', 'fresh-login']);
  await expect.poll(() => state.live).toContainEqual(['join-user', 17, 'fresh-login']);
  await page.goto('/profile');
  await expect.poll(() => state.live.filter(([name]) => name === 'join-admin').length).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Password', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect.poll(() => state.inStaffRoom).toBe(false);
  await expect.poll(() => state.live).toContainEqual(['leave-user', 17]);
});
test('a guest keeps hearing about their order on other pages', async ({ page }) => {
  const state = await setup(page, { role: null, orders: [order(1, 'pending', { paymentMethod: 'cod' })] });
  await page.goto('/track/FD-100001');
  await expect(page.getByRole('heading', { name: 'We got your order' })).toBeVisible();
  await page.locator('header a[href="/"]').first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.waitForTimeout(300);
  expect([...state.orderRooms]).toEqual(['FD-100001']);
  state.push('order:notification', {
    type: 'status', status: 'arrived', orderId: 1, trackingCode: 'FD-100001',
    title: 'Rider Arrived!', message: 'Your rider has arrived at your block!',
  });
  await expect(page.getByText('Your rider has arrived at your block!').first()).toBeVisible();
  state.disconnect();
  await expect.poll(() => [...state.orderRooms], { timeout: 15000 }).toEqual(['FD-100001']);
  // A phone number proves nothing, so the site no longer asks with it.
  expect(state.live.filter(([name]) => name.endsWith('-phone'))).toEqual([]);
});

test('a phone follows an account only while signed in, and never a phone number', async ({ page }) => {
  const state = await setup(page, { role: null, orders: [order(1, 'pending', { paymentMethod: 'cod' })] });
  state.role = 'user';
  await page.addInitScript(() => localStorage.setItem('fcm_token', 'this-phone'));
  const lastLink = () => state.links.at(-1);
  await page.goto('/track/FD-100001');
  await expect.poll(lastLink).toEqual([null, { token: 'this-phone', trackingCode: 'FD-100001' }]);
  await page.goto('/login');
  await page.getByPlaceholder('09... or 07...').fill('0911234567');
  await page.getByPlaceholder('Enter your password').fill('local-test-only');
  await page.locator('form button[type="submit"]').click();
  await expect.poll(lastLink).toEqual(['Bearer fresh-login', { token: 'this-phone', trackingCode: 'FD-100001' }]);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Password', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect.poll(() => lastLink()[0]).toBeNull();
  expect(JSON.stringify(state.links)).not.toContain('"phone"');
});
test('the server can recognise the phone that opened an order', async ({ page }) => {
  const state = await setup(page, { role: null, orders: [order(1, 'pending', { paymentMethod: 'cod' })] });
  const sent = {};
  page.on('request', request => {
    if (request.url().includes('/api/')) sent[new URL(request.url()).pathname] = request.headers()['x-device-id'];
  });
  await page.goto('/track/FD-100001');
  await expect(page.getByRole('heading', { name: 'We got your order' })).toBeVisible();
  const device = sent['/api/orders/track/FD-100001'];
  expect(device).toMatch(/^[0-9a-f]{32}$/);
  await expect.poll(() => state.device).toBe(device);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'We got your order' })).toBeVisible();
  expect(sent['/api/orders/track/FD-100001']).toBe(device);
  // Not on simple requests, where it would only cost time.
  await expect.poll(() => Object.keys(sent)).toContain('/api/availability');
  expect(sent['/api/availability']).toBeUndefined();
});
test('a typed code works in small letters, and too many wrong codes are explained', async ({ page }) => {
  await setup(page, { role: null, orders: [order(1, 'pending', { paymentMethod: 'cod' })] });
  const asked = [];
  let refuse = false;
  await page.route('**/api/orders/track/*', route => {
    asked.push(route.request().url().split('/').at(-1));
    return refuse
      ? route.fulfill({ status: 429, json: { message: 'Too many wrong codes were tried on this Wi-Fi.' } })
      : route.fallback();
  });
  await page.route('**/api/orders/latest', route => route.fulfill({ json: [] }));
  await page.goto('/track');
  await page.getByLabel('Order code').fill(' fd-100001 ');
  await page.getByRole('button', { name: 'Find my order' }).click();
  await expect(page.getByRole('heading', { name: 'We got your order' })).toBeVisible();
  expect(new Set(asked)).toEqual(new Set(['FD-100001']));
  refuse = true;
  await page.goto('/track/FD-100001');
  await expect(page.getByText('Too many wrong codes were tried on this Wi-Fi.')).toBeVisible();
});
test('the sign-in page promises no minutes', async ({ page }) => {
  await setup(page, { role: null });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByText(/minute/i)).toHaveCount(0);
});

test('a staff page whose file was replaced by a new version reloads once and opens', async ({ page }) => {
  await setup(page, { role: 'admin', orders: [order(1, 'pending')] });
  let tries = 0;
  await page.route('**/pages/admin/AdminDashboard.jsx*', route => (++tries === 1 ? route.abort() : route.continue()));
  await page.goto('/admin');
  await expect(page.getByRole('checkbox', { name: '2 × normal Both' })).toBeVisible({ timeout: 15000 });
  expect(tries).toBe(2);

  // Customers never download it.
  tries = 0;
  await page.goto('/order');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(tries).toBe(0);
});

test('changing all orders asks first and leaves finished orders alone', async ({ page }) => {
  const state = await setup(page, { role: 'employ', orders: [
    order(1, 'pending'), order(2, 'in_progress'), order(3, 'delivered'), order(4, 'canceled'), order(5, 'no_show'),
  ] });
  await page.goto('/admin');
  // Canceled food is not cooked: 4 of the 5 orders count.
  await expect(page.getByRole('checkbox', { name: '8 × normal Both' })).toBeVisible();
  const changeAll = page.getByLabel('Change status of all listed orders');
  const dialog = page.getByRole('dialog', { name: 'Change 2 orders to Delivered?' });

  await changeAll.selectOption('delivered');
  await expect(dialog).toContainText("3 listed orders won't change");
  await dialog.getByRole('button', { name: 'Go back' }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.writes).toEqual([]);

  await changeAll.selectOption('delivered');
  await dialog.getByRole('button', { name: 'Yes, change' }).click();
  await expect(page.getByText('2 orders changed to Delivered')).toBeVisible();
  expect(state.writes.map(([, path, body]) => [path, body.status]).sort()).toEqual([
    ['/orders/1/status', 'delivered'], ['/orders/2/status', 'delivered'],
  ]);
});

test('staff see a receipt over the total as a tip or fee, and the extra stays on the paid order', async ({ page }) => {
  await setup(page, { role: 'employ', orders: [
    order(1, 'pending', { paymentStatus: 'verifying', amountPaid: 300, transactionRef: 'FT26356ABCDE' }),
    order(2, 'pending', { paymentStatus: 'paid', amountPaid: 290, statusHistory: [{
      type: 'payment_extra', amount: 10, receiptAmount: 300, at: new Date().toISOString(),
      note: 'Receipt showed 300.00 ETB, 10.00 ETB more than the 290.00 ETB credited (tip or transfer fee).',
    }] }),
  ] });
  await page.goto('/admin');
  await expect(page.getByText('+ 10 Birr extra on receipt').filter({ visible: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'See receipt' }).filter({ visible: true }).click();
  await expect(page.getByText('Receipt is 10.00 Birr over the total', { exact: true })).toBeVisible();
  await expect(page.getByText(/Probably a tip, or a transfer fee/)).toBeVisible();
  await expect(page.getByText(/Exact Match/)).toHaveCount(0);
});

for (const [role, shown] of [['supleyer', false], ['employ', true], ['admin', true]]) {
  test(`search and location filter ${shown ? 'show' : 'are hidden'} for ${role}`, async ({ page }) => {
    await setup(page, { role, orders: [order(1, 'pending'), order(2, 'pending', { location: 'Block 9' })] });
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Order Summary (All)', exact: true })).toBeVisible();
    await expect(page.getByPlaceholder('Name, phone or code')).toHaveCount(shown ? 1 : 0);
    await expect(page.getByRole('option', { name: 'Block 9' })).toHaveCount(shown ? 1 : 0);
  });
}

test('suppliers can filter the summary and the report by food', async ({ page }) => {
  const sambusa = { foodType: 'sambusa', quantity: 5, unitPrice: 145, lineTotal: 725 };
  const state = await setup(page, { role: 'supleyer', orders: [
    order(1, 'pending', { items: [...order(1).items, sambusa] }),
    order(2, 'pending', { items: [{ foodType: 'wrap', ertibType: 'special', quantity: 3, ketchup: true, spices: true, Felafil: true, unitPrice: 145, lineTotal: 435 }] }),
    order(3, 'canceled', { items: [{ foodType: 'fetira', quantity: 4, unitPrice: 145, lineTotal: 580 }] }),
  ] });
  await page.goto('/admin');
  const food = page.getByLabel('Filter by food');
  const report = page.locator('#hiddenSummaryCard');
  // Only food that will be cooked is listed: the fetira order was canceled.
  await expect(food.getByRole('option')).toHaveText(['All food', 'Ertib', 'Wrap', 'Sambusa']);
  await expect(page.getByRole('checkbox')).toHaveCount(3);
  await expect(report.locator('tbody tr')).toHaveCount(11);
  await expect(report).toContainText('Total Price : 1250 Birr'); // 10 items at a cost of 125

  await food.selectOption('Sambusa');
  await expect(page.getByRole('heading', { name: 'Order Summary (Sambusa)', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: '5 × Sambusa' })).toBeVisible();
  await expect(report.locator('tbody tr')).toHaveText(['Sambusa5']);
  await expect(report.getByText('Sambusa only', { exact: true })).toHaveCount(1);
  await expect(report).toContainText('Total Price : 625 Birr');

  // On a day without it, the choice stays and says so instead of showing all food.
  state.orders = [order(4, 'pending')];
  await page.getByRole('button', { name: 'Day before' }).click();
  await expect(page.getByText('No Sambusa ordered on this day.')).toBeVisible();
  await expect(food).toHaveValue('sambusa');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
});

test('admins filter the list, summary, totals and bulk changes by food', async ({ page }) => {
  const sambusa = quantity => ({ foodType: 'sambusa', quantity, unitPrice: 145, lineTotal: 145 * quantity });
  const state = await setup(page, { role: 'admin', orders: [
    order(1, 'pending', { items: [...order(1).items, sambusa(5)] }),
    order(2, 'pending'),
    order(3, 'pending', { items: [sambusa(3)], location: 'Block 9' }),
    order(4, 'delivered', { items: [sambusa(1)] }),
  ] });
  await page.goto('/admin');
  const food = page.getByLabel('Filter by food');
  const code = id => page.getByText(`FD-10000${id}`).filter({ visible: true });
  await expect(food.getByRole('option')).toHaveText(['All food', 'Ertib', 'Sambusa']);
  await expect(code(2)).not.toHaveCount(0);

  await food.selectOption('Sambusa');
  await expect(page.getByRole('heading', { name: 'Order Summary (Sambusa)', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '9 × Sambusa' })).toBeVisible();
  // The ertib in order 1 is not counted: 9 sambusa at 145, costing 125 each.
  for (const text of ['Total costs price: 1125 Birr', 'Total Delivered Price: 1305 Birr', 'Estimated Profit: 180 Birr']) {
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  }
  for (const id of [1, 3, 4]) await expect(code(id)).not.toHaveCount(0);
  await expect(code(2)).toHaveCount(0);

  // "Change all" touches only the listed orders.
  await page.getByLabel('Change status of all listed orders').selectOption('in_progress');
  await page.getByRole('dialog', { name: 'Change 2 orders to Cooking?' }).getByRole('button', { name: 'Yes, change' }).click();
  await expect(page.getByText('2 orders changed to Cooking')).toBeVisible();
  expect(state.writes.map(([, path]) => path).sort()).toEqual(['/orders/1/status', '/orders/3/status']);

  // Both filters together, including when nothing matches.
  const location = page.locator('select').filter({ has: page.getByRole('option', { name: 'Block 9' }) });
  await location.selectOption('Block 9');
  await expect(page.getByRole('heading', { name: 'Order Summary (Block 9 · Sambusa)', exact: true })).toBeVisible();
  await expect(page.locator('#hiddenSummaryCard').getByText('Block 9 · Sambusa only', { exact: true })).toHaveCount(1);
  await food.selectOption('Ertib');
  await expect(page.getByText('No Ertib ordered on this day for Block 9.')).toBeVisible();
});

test('orders are one table that slides sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await setup(page, { role: 'admin', orders: [
    order(1, 'pending', { items: [
      { ...order(1).items[0], foodType: 'wrap', spices: false, Felafil: false, extraKetchup: true },
      { foodType: 'donut', quantity: 2, donutPairsPerPackage: 2 },
      { foodType: 'fetira', quantity: 1, extraEggs: 1 },
    ] }),
    order(2, 'pending'),
  ] });
  await page.goto('/admin');
  await expect(page.locator('.orders-table').getByRole('columnheader')).toHaveText([
    'Customer', 'Items', 'Status', 'Payment', 'More',
  ]);
  const rows = page.locator('.orders-table tbody').getByRole('row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByRole('listitem')).toHaveText([
    '2 × normal Wrap (ቂጣ) Ketchup, No Felafil, Extra Ketchup',
    '2 × Donut package (2 pairs, 8 donuts total)',
    '1 × Fetira (+1 extra egg)',
  ]);
  // Every cell of an order is on the same line, and only the table slides.
  const tops = await rows.first().getByRole('cell').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  expect(tops).toHaveLength(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // The customer, with the number to call, stays in view while the table slides.
  const call = rows.first().getByRole('link', { name: 'Call 0911 234 561' });
  const box = page.locator('.orders-scroll');
  await rows.first().evaluate(row => row.scrollIntoView({ block: 'center' }));
  await box.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await expect(rows.first().getByRole('button', { name: 'More for FD-100001' })).toBeInViewport({ ratio: 1 });
  await expect(call).toBeInViewport({ ratio: 1 });
  await expect(call).toHaveAttribute('href', 'tel:0911234561');
  await expect(rows.first().getByText('290 Birr', { exact: true })).toBeInViewport({ ratio: 1 });
  // A swipe stops with a whole column beside the customer.
  await box.evaluate(el => { el.scrollLeft = 0; });
  await box.hover();
  await page.mouse.wheel(230, 0);
  await expect.poll(() => box.evaluate(el => {
    const edge = el.querySelector('th').getBoundingClientRect().right;
    return [...el.querySelectorAll('th')].slice(1).some(cell => Math.abs(cell.getBoundingClientRect().left - edge) < 2)
      && el.scrollLeft > 100;
  })).toBe(true);
  // The number turns orange when the food is at the block and staff have to call.
  const color = () => call.evaluate(link => getComputedStyle(link).backgroundColor);
  expect(await color()).not.toBe('rgb(225, 113, 0)');
  await rows.first().getByLabel('Status of FD-100001').selectOption('arrived');
  await expect.poll(color).toBe('rgb(225, 113, 0)');
});

test('the three dots open what else staff can do with an order', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const state = await setup(page, { role: 'admin', orders: [order(1, 'pending')] });
  await page.goto('/admin');
  const menu = page.getByRole('dialog', { name: 'Customer 1 · FD-100001' });
  const more = page.getByRole('button', { name: 'More for FD-100001' });
  await more.click();
  await expect(menu.locator('.order-menu > *')).toHaveText([
    'Edit order', 'Open tracking page', 'Send tracking SMS', 'Send payment SMS',
    'Copy tracking message', 'Copy payment message', 'Delete order',
  ]);
  await menu.getByRole('button', { name: 'Copy payment message' }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByText('Payment message copied.')).toBeVisible();
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  expect(await copied()).toContain('Amount to pay: 290.00 Birr');
  // Customers get the real website, wherever this page is open.
  expect(await copied()).toMatch(/https:\/\/fetan\.delivery\/track\/FD-100001\s/);
  await more.click();
  await menu.getByRole('button', { name: 'Copy tracking message' }).click();
  await expect.poll(copied).toMatch(/Track your order here: https:\/\/fetan\.delivery\/track\/FD-100001$/);

  await more.click();
  await menu.getByRole('button', { name: 'Delete order' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete this order?' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep the order' }).click();
  expect(state.writes).toEqual([]);

  await more.click();
  await menu.getByRole('button', { name: 'Edit order' }).click();
  await expect(page).toHaveURL(/\/order\?edit=FD-100001$/);

  // Employees cannot edit or delete.
  state.role = 'employ';
  await page.goto('/admin');
  await more.click();
  await expect(menu.getByRole('link', { name: 'Open tracking page' })).toBeVisible();
  await expect(menu.getByRole('button', { name: /Edit|Delete/ })).toHaveCount(0);
});

test('the food filter is not shown to employees', async ({ page }) => {
  await setup(page, { role: 'employ', orders: [order(1, 'pending')] });
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Order Summary (All)', exact: true })).toBeVisible();
  await expect(page.getByLabel('Filter by food')).toHaveCount(0);
});

test('an emptied price box is not saved as 0', async ({ page }) => {
  const state = await setup(page, { role: 'admin' });
  await page.goto('/availability');
  await page.getByRole('button', { name: 'Prices' }).click();
  const price = page.getByLabel('Normal Ertib price');
  await expect(price).toHaveValue('145');
  await price.fill('');
  await page.getByRole('button', { name: 'Save prices' }).click();
  await expect(page.getByText('Type the price of "Normal Ertib". Nothing was saved.')).toBeVisible();
  await expect(price).toBeFocused();
  expect(state.writes).toEqual([]);
  await price.fill('150');
  await page.getByRole('button', { name: 'Save prices' }).click();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0][2].ertibNormalPrice).toBe(150);
});

test('an order is canceled in two taps and stays visible as canceled', async ({ page }) => {
  await setup(page, { orders: [order(1, 'pending', {
    statusHistory: [{ status: 'pending', at: new Date().toISOString() }, { type: 'order_edited', at: new Date().toISOString(), note: 'x' }],
  })] });
  await page.goto('/track/FD-100001');
  await expect(page.getByText(/History/)).toHaveCount(0); // Only staff need it.
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByRole('heading', { name: 'This order was canceled' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
});
test('the home page hides only orders the customer canceled themselves', async ({ page }) => {
  await setup(page, { orders: [
    order(1, 'canceled', { statusHistory: [{ status: 'canceled', at: new Date().toISOString(), by: 'customer' }] }),
    order(2, 'canceled', { statusHistory: [{ status: 'canceled', at: new Date().toISOString() }] }),
  ] });
  await page.goto('/');
  const card = page.getByRole('link', { name: /This order was canceled/ });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute('href', '/track/FD-100002');
});
