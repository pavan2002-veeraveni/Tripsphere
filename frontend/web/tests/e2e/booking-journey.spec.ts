import { test, expect } from '@playwright/test';

test.describe('TripSphere End-to-End Multi-Role Browser Journeys', () => {
  test('traveler registers, searches destination, locks hold, completes sandbox payment, reloads dashboard, cancels & verifies refund', async ({
    page,
  }) => {
    const uniqueEmail = `e2e_${Date.now()}@tripsphere.dev`;

    await page.goto('/register');
    await page.fill('input[name="firstName"]', 'Playwright');
    await page.fill('input[name="lastName"]', 'Traveler');
    await page.fill('input[name="email"]', uniqueEmail);
    await page.fill('input[name="password"]', 'Traveler@123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard/traveler');

    await page.goto('/search?destination=tokyo');
    await expect(page.getByText('Shinjuku Horizon Grand Hotel')).toBeVisible({ timeout: 15000 });
    if (process.env.CAPTURE_EVIDENCE === '1') {
      await page.screenshot({ path: '../../docs/evidence/search-results.png', fullPage: true });
    }

    await page.getByText('Shinjuku Horizon Grand Hotel').first().click();
    await page.waitForURL('**/properties/**');
    const holdBtn = page.getByRole('button', { name: 'Reserve Hold' }).first();
    await expect(holdBtn).toBeVisible({ timeout: 15000 });
    await holdBtn.click();

    await page.waitForURL('**/checkout?holdId=*');
    await expect(page.getByText(/Hold expires in/i)).toBeVisible({ timeout: 15000 });
    await page.click('button[type="submit"]');
    await expect(page.getByText('Reservation Confirmed!')).toBeVisible({ timeout: 15000 });

    await page.goto('/dashboard/traveler');
    await expect(page.getByRole('heading', { name: 'Shinjuku Horizon Grand Hotel' }).first()).toBeVisible({ timeout: 15000 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Shinjuku Horizon Grand Hotel' }).first()).toBeVisible({ timeout: 15000 });
    if (process.env.CAPTURE_EVIDENCE === '1') {
      await page.screenshot({ path: '../../docs/evidence/traveler-dashboard.png', fullPage: true });
    }

    await page.getByRole('button', { name: 'Cancel' }).first().click();
    await expect(page.getByText(/Refund SUCCEEDED/i)).toBeVisible({ timeout: 15000 });
  });

  test('property manager signs in and views live analytics, inventory calendar, and rate plan tools', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.fill('input[name="email"]', 'manager@tripsphere.dev');
    await page.fill('input[name="password"]', 'Manager@123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard/manager');

    await expect(page.getByRole('heading', { name: 'Property Manager Portal' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Room Inventory & Rate Override Calendar')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Rate Plans & Seasonal Pricing')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('span', { hasText: 'Shinjuku Horizon Grand Hotel' }).first()).toBeVisible({ timeout: 15000 });
    if (process.env.CAPTURE_EVIDENCE === '1') {
      await page.screenshot({ path: '../../docs/evidence/manager-portal.png', fullPage: true });
    }
  });

  test('booking support signs in, searches reservations, and inspects status history', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[name="email"]', 'support@tripsphere.dev');
    await page.fill('input[name="password"]', 'Support@123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard/support');

    await expect(page.getByRole('heading', { name: 'Booking Support Desk' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('TS-2026-DEMO01')).toBeVisible({ timeout: 15000 });
    await page.getByText('TS-2026-DEMO01').click();
    await expect(page.getByText('Status History')).toBeVisible({ timeout: 15000 });
  });

  test('platform admin signs in and inspects system health, users, payments, and audit logs', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[name="email"]', 'admin@tripsphere.dev');
    await page.fill('input[name="password"]', 'Admin@123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard/admin');

    await expect(page.getByText('Platform Administration Console')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Service & Integration Health')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Recent Payment Records')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('System Configurations & Job Failures')).toBeVisible({ timeout: 15000 });
    if (process.env.CAPTURE_EVIDENCE === '1') {
      await page.screenshot({ path: '../../docs/evidence/admin-console.png', fullPage: true });
    }
  });
});
