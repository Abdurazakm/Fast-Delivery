import { test, expect } from '@playwright/test';

async function setup(page, role) {
  await page.route('**/socket.io/**', route => route.abort());
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body = {};
    if (path.endsWith('/auth/me')) body = { id: 2, role, name: 'Owner' };
    if (path.endsWith('/availability')) body = {
      weeklyDays: ['Mon'], cutoffTime: '10:00', itemAvailability: {},
    };
    if (path.endsWith('/server-time')) body = { serverTime: '2026-11-02T06:00:00Z' };
    await route.fulfill({ json: body });
  });
  await page.addInitScript(role => {
    localStorage.setItem('ertib_order_guide_v1', 'seen');
    localStorage.setItem('pwa_install_dismissed_until', '9999999999999');
    localStorage.setItem('token', 'local-mocked-auth');
    localStorage.setItem('role', role);
  }, role);
}

test('admin creates a staff account and can correct a refused one', async ({ page }) => {
  await setup(page, 'admin');
  const requests = [];
  await page.route('**/api/admin/create-staff', async route => {
    const payload = route.request().postDataJSON();
    requests.push(payload);
    if (payload.phone === '0911111111') {
      return route.fulfill({ status: 400, json: { message: 'This phone number already has an account.' } });
    }
    return route.fulfill({ status: 201, json: { user: { id: 9, name: payload.name, phone: payload.phone, role: payload.role } } });
  });

  await page.goto('/availability');
  await page.getByRole('button', { name: 'Staff', exact: true }).click();
  await expect(page.getByRole('radio', { name: /^Employee/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Supplier/ }).check();
  await page.getByLabel('Full name').fill('Abebe');
  await page.getByLabel('Phone number').fill('0911111111');
  await page.getByLabel('Password').fill('local-test-only');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toHaveText('This phone number already has an account.');
  await expect(page.getByLabel('Full name')).toHaveValue('Abebe');

  await page.getByLabel('Phone number').fill('0922222222');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Supplier account created for Abebe.')).toBeVisible();
  await expect(page.getByLabel('Password')).toHaveValue('');
  expect(requests.at(-1)).toEqual({
    name: 'Abebe', phone: '0922222222', password: 'local-test-only', role: 'supleyer',
  });
});

test('employees cannot open the staff accounts page', async ({ page }) => {
  await setup(page, 'employ');
  await page.goto('/availability');
  await expect(page.getByText('Only administrators can access this page.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Staff', exact: true })).toHaveCount(0);
});
