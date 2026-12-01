import {
  getAppSettings,
  getCurrencies,
  updateAppSetting,
  updateCurrencyRate,
  updateGoldAndMarketPrices,
} from '@/src/services/financeService';

/**
 * Automatic market prices.
 *
 * - Currency rates: open.er-api.com (ExchangeRate-API open access, no key,
 *   refreshed daily by the provider).
 * - Gold: api.gold-api.com world spot price in USD per troy ounce, converted
 *   to the main currency per gram. Local shop prices include a premium, so the
 *   app labels this "world price".
 *
 * Requests carry no personal data. Failures are silent: the app keeps the
 * last saved prices and works offline.
 */

const FX_URL = 'https://open.er-api.com/v6/latest/USD';
const GOLD_URL = 'https://api.gold-api.com/price/XAU';
const GRAMS_PER_TROY_OUNCE = 31.1034768;
const REFRESH_EVERY_MS = 6 * 60 * 60 * 1000; // at most every 6 hours

export type RatesRefreshResult =
  | { status: 'skipped' }
  | { status: 'updated'; currencies: number; gold: boolean }
  | { status: 'failed'; message: string };

async function fetchJson<T>(url: string, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshMarketRates(force = false): Promise<RatesRefreshResult> {
  const settings = await getAppSettings();
  if (!force) {
    if (!settings.auto_rates_enabled) return { status: 'skipped' };
    const last = settings.rates_updated_at ? Date.parse(settings.rates_updated_at) : 0;
    if (last && Date.now() - last < REFRESH_EVERY_MS) return { status: 'skipped' };
  }

  const base = settings.base_currency;
  let fx: Record<string, number>;
  try {
    const data = await fetchJson<{ result: string; rates: Record<string, number> }>(FX_URL);
    if (data.result !== 'success' || !data.rates?.[base]) throw new Error('No rates for main currency');
    fx = data.rates;
  } catch (e: any) {
    return { status: 'failed', message: e?.message || 'Could not reach the rates service' };
  }

  // 1 unit of `code` expressed in the main currency.
  const toBase = (code: string) => fx[base] / fx[code];

  let updatedCurrencies = 0;
  const currencies = await getCurrencies();
  for (const cur of currencies) {
    if (cur.is_base || !fx[cur.code]) continue;
    const rate = Number(toBase(cur.code).toFixed(4));
    if (Number.isFinite(rate) && rate > 0) {
      await updateCurrencyRate(cur.code, rate);
      updatedCurrencies += 1;
    }
  }

  let goldUpdated = false;
  try {
    const gold = await fetchJson<{ price: number; currency: string }>(GOLD_URL);
    if (gold?.price > 0 && fx[gold.currency || 'USD']) {
      const perOunceBase = gold.price * (fx[base] / fx[gold.currency || 'USD']);
      const gram24 = Math.round(perOunceBase / GRAMS_PER_TROY_OUNCE);
      const gram21 = Math.round((gram24 * 21) / 24);
      await updateGoldAndMarketPrices({ gold_24k_price_base: gram24, gold_21k_price_base: gram21 });
      await updateAppSetting('gold_source', 'world');
      goldUpdated = true;
    }
  } catch {
    // Keep the last gold price.
  }

  await updateAppSetting('rates_updated_at', new Date().toISOString());
  return { status: 'updated', currencies: updatedCurrencies, gold: goldUpdated };
}
