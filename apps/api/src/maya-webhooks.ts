// Registers our webhook URL with Maya's sandbox for the order payment events (03 §2.4.1), with the keys in
// MAYA_PUBLIC_KEY and MAYA_SECRET_KEY. Run it once per deploy, with the deployed web host:
//   pnpm --filter @creavent/api maya:webhooks list
//   pnpm --filter @creavent/api maya:webhooks register https://<web host>/api/webhooks/maya
// It never deletes or replaces a webhook, ours or anyone else's.
import { mayaClient } from './order-payments/maya-client.js';
import { registerMayaWebhooks } from './order-payments/register-webhooks.js';

const [command, url] = process.argv.slice(2);
const maya = mayaClient();
if (command === 'list') {
  // Other users' URLs on the shared keys are not printed, only whether an event is ours.
  for (const hook of await maya.listWebhooks()) console.log(`${hook.name}: ${url && hook.callbackUrl === url ? 'ours' : 'registered'}`);
} else if (command === 'register' && url) {
  const result = await registerMayaWebhooks(maya, url);
  console.log(`Created: ${result.created.join(', ') || 'none'}. Already ours: ${result.ours.join(', ') || 'none'}. Taken by another user (left alone): ${result.taken.join(', ') || 'none'}.`);
} else {
  console.error('Usage: maya:webhooks list [our url] | register https://<web host>/api/webhooks/maya');
  process.exitCode = 1;
}
