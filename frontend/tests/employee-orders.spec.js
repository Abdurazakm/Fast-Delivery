import { test, expect } from '@playwright/test';

const order = {
  id: 1, trackingCode: 'FD-123456', customerName: 'Test', phone: '0911234567',
  location: 'Block 1', items: [], total: 145, status: 'pending',
  paymentMethod: 'cod', paymentStatus: 'pending_cash', createdAt: new Date().toISOString(),
};
async function setup(page, role, availabilityOverrides = {}) {
  await page.route('**/socket.io/**', route => route.abort());
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body = {};
    if (path.endsWith('/auth/me')) body = { id: 17, role, name: 'Staff' };
    if (path.endsWith('/availability')) body = {
      weeklyDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      cutoffTime: '10:00', itemAvailability: {}, ...availabilityOverrides,
    };
    if (path.endsWith('/server-time')) body = { serverTime: '2026-11-02T12:00:00Z' };
    if (path.endsWith('/orders/pricing')) body = { ertibNormalPrice: 145 };
    if (path.endsWith('/orders') || path.endsWith('/orders/manual-orders')) body = [];
    if (path.endsWith('/track/FD-123456')) body = order;
    await route.fulfill({ json: body });
  });
  await page.addInitScript(role => {
    localStorage.setItem('ertib_order_guide_v1', 'seen');
    localStorage.setItem('pwa_install_dismissed_until', '9999999999999');
    if (role) {
      localStorage.setItem('token', 'local-mocked-auth');
      localStorage.setItem('role', role);
    }
  }, role);
}

for (const role of ['employ', 'employee']) {
  test(`${role} adds an order from the dashboard after cutoff`, async ({ page }) => {
    await setup(page, role);
    await page.goto('/admin');
    await page.getByRole('link', { name: 'Add order', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Review order/ })).toBeVisible();
    await page.getByLabel('Customer Phone Number').fill('0911234567');
    await page.getByLabel('Customer Dorm Block & Room').fill('Block 1');
    await page.getByRole('button', { name: /^Review order/ }).click();
    let payload;
    await page.route('**/api/orders/manual', async route => {
      payload = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: { order } });
    });
    await page.getByRole('button', { name: 'Confirm Order Only', exact: true }).click();
    await expect.poll(() => payload).toBeTruthy();
    expect(payload).toMatchObject({ phone: '0911234567', location: 'Block 1', items: [{ foodType: 'ertib' }] });
  });

  test(`${role} cannot open an edit link or edit/delete from tracking`, async ({ page }) => {
    await setup(page, role, { cutoffTime: '23:59' });
    let editLoads = 0;
    await page.route('**/api/orders/track/*/edit', route => { editLoads++; return route.fulfill({ json: order }); });
    await page.goto('/order?edit=FD-123456');
    await expect(page.getByText('Employees can add orders, but cannot edit or delete existing orders.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Review order/ })).toHaveCount(0);
    expect(editLoads).toBe(0);
    await page.getByRole('button', { name: 'Add a new order' }).click();
    await expect(page).toHaveURL(/\/order$/);
    await expect(page.getByRole('button', { name: /^Review order/ })).toBeVisible();
    await page.goto('/track/FD-123456');
    await expect(page.getByText('Employees can add orders, but cannot edit or delete existing orders.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit Order', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancel Order', exact: true })).toHaveCount(0);
  });
}

test('customers remain blocked after cutoff', async ({ page }) => {
  await setup(page, null);
  await page.goto('/order');
  await expect(page.getByRole('heading', { name: /Ordering Time is Over/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Review order/ })).toHaveCount(0);
});

test('employee duplicate recovery offers viewing or adding, without editing', async ({ page }) => {
  await setup(page, 'employ');
  await page.goto('/order');
  await page.getByLabel('Customer Phone Number').fill('0911234567');
  await page.getByLabel('Customer Dorm Block & Room').fill('Block 1');
  await page.getByRole('button', { name: /^Review order/ }).click();
  await page.route('**/api/orders/manual', route => route.fulfill({
    status: 409, json: { code: 'EXISTING_PHONE_ORDER', existingOrder: order },
  }));
  await page.getByRole('button', { name: 'Confirm Order Only', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View Order', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create Another Order', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Previous Order', exact: true })).toHaveCount(0);
});

for (const closure of [{ isTemporarilyClosed: true }, { weeklyDays: [] }]) {
  test(`employee cutoff exception preserves closure: ${JSON.stringify(closure)}`, async ({ page }) => {
    await setup(page, 'employ', closure);
    await page.goto('/order');
    await expect(page.getByRole('heading', { name: /Service (Temporarily Closed|Unavailable)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Review order/ })).toHaveCount(0);
  });
}
