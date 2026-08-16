import { expect, test } from '@playwright/test';

test('smoke: register → create room → join → send event', async ({ page }) => {
  const suffix = Date.now().toString().slice(-6);
  const username = `ui${suffix}`;
  const password = 'secret1';
  const roomId = `uirm${suffix}`;

  await page.goto('/');

  await page.locator('#tabRegister').click();
  await page.getByTestId('username').fill(username);
  await page.getByTestId('password').fill(password);
  await page.getByTestId('auth-submit').click();

  await expect(page.getByTestId('status')).toContainText(username, { timeout: 15000 });
  await expect(page.locator('#appPanel')).toBeVisible();

  await page.getByTestId('new-room-id').fill(roomId);
  await page.getByTestId('create-room').click();

  await expect(page.getByTestId('room-select')).toContainText(roomId, { timeout: 10000 });
  await page.getByTestId('room-select').selectOption(roomId);
  await expect(page.locator('#roomUsersBox')).toBeVisible({ timeout: 10000 });

  await page.getByTestId('join-room').click();
  await expect(page.getByTestId('current-room')).toHaveText(roomId, { timeout: 10000 });

  await page.getByTestId('message').fill('hello from playwright');
  await page.getByTestId('send').click();
  await expect(page.getByTestId('events')).toContainText('hello from playwright', {
    timeout: 10000,
  });
});
