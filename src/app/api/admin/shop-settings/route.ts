import { pool, rows, transaction } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { saveSettings, settingsChanges, shopSettings } from '@/server/shop-settings.ts';

/** The secret Razorpay keys are never shown here. They are typed into the server's own settings. */
export const GET = route({ who: 'payment_settings:view' }, async () => ({ settings: await shopSettings(pool), states: await rows(pool, 'SELECT code, name FROM states ORDER BY name') }));

export const PUT = route({ who: 'payment_settings:edit', body: settingsChanges }, async ({ body, audit }) => transaction(async db => {
  const old = await shopSettings(db);
  await saveSettings(db, body);
  const settings = await shopSettings(db), parts = Object.keys(body) as (keyof typeof body)[];
  const only = (s: typeof settings) => Object.fromEntries(parts.map(k => [k, s[k]]));
  await audit(db, { action: 'shop_settings_changed', entity: 'settings', old: only(old), new: only(settings) });
  return { settings };
}));
