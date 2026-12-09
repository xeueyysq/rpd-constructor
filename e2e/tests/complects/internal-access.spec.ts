import { expect, test } from '@playwright/test';
import { apiUrl, openComplect, signIn } from '../helpers';

test('обновление отключается при потере внутреннего доступа; серверный 403 объясняется пользователю', async ({ page }, testInfo) => {
  let capability: 'real' | 'external' | 'error' = 'real';
  await page.route(`${apiUrl}/api/capabilities`, async (route) => {
    if (route.request().method() !== 'GET' || capability === 'real') return route.continue();
    if (capability === 'error') return route.fulfill({ status: 503, json: { error: 'Ошибка определения сети' } });
    return route.fulfill({ json: { internalAccess: false }, headers: { 'cache-control': 'no-store' } });
  });
  const incoming = { discipline: 'Синтетическое изменение сети', department: 'Кафедра',
    semester: 1, record_type: 'discipline', teachers: [], zet: 3,
    study_load: { 'Всего': 108 }, control_load: {} };
  await page.route(`${apiUrl}/api/internal/complects/sync/preview`, (route) => route.fulfill({ json: {
    complect: { id: 1 }, diff: {
      new: [{ key: 'network-change', incoming, fields: [{ field: 'discipline', old: null, new: incoming.discipline }] }],
      updated: [], removed: [], unchanged: [],
    },
  } }));
  // Сеть может измениться между capabilities и POST; проверяем сообщение ответа.
  await page.route(`${apiUrl}/api/internal/complects/sync/apply`, (route) => route.fulfill({
    status: 403, json: { error: 'Операция доступна только из университетской сети' },
  }));

  await signIn(page, 'rop');
  await openComplect(page);
  const update = page.getByRole('button', { name: 'Обновить комплект', exact: true, includeHidden: true });
  await expect(update).toBeEnabled();
  await update.click();
  const dialog = page.getByRole('dialog', { name: 'Обновление комплекта из 1С', exact: true });
  const load = dialog.getByRole('button', { name: 'Загрузить из 1С', exact: true });
  const apply = dialog.getByRole('button', { name: 'Применить выбранное', exact: true });
  await load.click();
  await expect(apply).toBeEnabled();
  for (const mode of ['external', 'error', 'real'] as const) {
    capability = mode;
    const refreshed = page.waitForResponse(`${apiUrl}/api/capabilities`);
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await refreshed;
    if (mode === 'real') {
      await expect(load).toBeEnabled();
      await expect(apply).toBeEnabled();
    } else {
      await expect(load).toBeDisabled();
      await expect(apply).toBeDisabled();
      await expect(update).toBeDisabled();
      await expect(dialog.getByText('Доступно только из университетской сети')).toBeVisible();
    }
  }
  await apply.click();
  await page.getByRole('dialog', { name: 'Подтвердите обновление', exact: true })
    .getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page.getByText('Операция доступна только из университетской сети', { exact: true })).toBeVisible();
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('internal-access.png') });
});
