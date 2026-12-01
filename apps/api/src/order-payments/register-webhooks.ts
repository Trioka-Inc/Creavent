import type { Maya } from './maya-client.js';

// The events the payment handler applies (03 §2.4.1). The legacy CHECKOUT_* ones are left alone.
export const MAYA_WEBHOOK_EVENTS = ['PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED', 'PAYMENT_CANCELLED'] as const;

// Registers our webhook URL for each event on the shared sandbox merchant (Sandbox Party 2). Maya keeps one
// URL per event name per merchant (inferred, 03 §2.4.1), and other users share these keys: an event already
// registered to another URL is reported as taken and never deleted or replaced. With shared keys the
// on-demand check is the main path, so a taken event only means that webhook is missed.
export async function registerMayaWebhooks(maya: Pick<Maya, 'listWebhooks' | 'createWebhook'>, callbackUrl: string) {
  const url = URL.parse(callbackUrl);
  // "Must use SSL (https) on port 443" (https://developers.maya.ph/reference/configuring-your-webhook-for-maya-checkout).
  if (url?.protocol !== 'https:' || url.port !== '' || url.pathname !== '/api/webhooks/maya' || ['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('The webhook URL must be https://<public host>/api/webhooks/maya, on port 443');
  }
  const existing = await maya.listWebhooks();
  const result = { created: [] as string[], ours: [] as string[], taken: [] as string[] };
  for (const name of MAYA_WEBHOOK_EVENTS) {
    const hook = existing.find((h) => h.name === name);
    if (hook?.callbackUrl === callbackUrl) result.ours.push(name);
    else if (hook) result.taken.push(name);
    else {
      await maya.createWebhook(name, callbackUrl);
      result.created.push(name);
    }
  }
  return result;
}
