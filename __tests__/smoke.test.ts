import { freshServices } from '@/test-utils/db';

test('database opens and settings load', async () => {
  const { finance } = await freshServices();
  const settings = await finance.getAppSettings();
  expect(settings.base_currency).toBeTruthy();
  expect(settings.onboarding_completed).toBe(false);
});

test('onboarding_completed persists via updateAppSetting', async () => {
  const { finance } = await freshServices();
  await finance.updateAppSetting('onboarding_completed', 'true');
  const updated = await finance.getAppSettings();
  expect(updated.onboarding_completed).toBe(true);
});
