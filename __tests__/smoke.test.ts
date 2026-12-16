import { freshServices } from '@/test-utils/db';

test('database opens and settings load', async () => {
  const { finance } = await freshServices();
  const settings = await finance.getAppSettings();
  expect(settings.base_currency).toBeTruthy();
});
