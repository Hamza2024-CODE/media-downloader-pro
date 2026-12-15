import { expect, test } from '@playwright/test';

test.describe('Media Downloader Pro E2E', () => {
  test('renders login, switches to Arabic RTL, and signs in with demo user', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Welcome back')).toBeVisible();

    await page.getByLabel('Language').selectOption('ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('مرحباً بعودتك')).toBeVisible();

    await page.getByLabel('Language').selectOption('en');
    await page.getByPlaceholder('you@example.com').fill('user@mediadownloader.local');
    await page.locator('input[type="password"]').fill('User@12345!');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Overview')).toBeVisible();
    await page.getByRole('link', { name: 'Universal Downloader' }).click();
    await expect(page.getByText('Compliance Notice')).toBeVisible();
  });
});
