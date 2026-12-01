import { registerMayaWebhooks } from './register-webhooks.js';

// Registering our own webhook URL on the shared sandbox merchant (03 §2.4.1).
describe('registerMayaWebhooks', () => {
  const url = 'https://creavent-staging.example/api/webhooks/maya';
  const maya = (existing: { id: string; name: string; callbackUrl: string }[]) => ({
    listWebhooks: vi.fn().mockResolvedValue(existing),
    createWebhook: vi.fn(async (name: string, callbackUrl: string) => ({ id: name, name, callbackUrl })),
  });

  it('creates the four PAYMENT_* webhooks when none exist', async () => {
    const m = maya([]);
    expect(await registerMayaWebhooks(m, url)).toEqual({ created: ['PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED', 'PAYMENT_CANCELLED'], ours: [], taken: [] });
    expect(m.createWebhook).toHaveBeenCalledWith('PAYMENT_SUCCESS', url);
  });

  it("skips ours, and never deletes or replaces another user's webhook", async () => {
    const m = maya([
      { id: '1', name: 'PAYMENT_SUCCESS', callbackUrl: url },
      { id: '2', name: 'PAYMENT_FAILED', callbackUrl: 'https://someone-else.example/hook' },
      { id: '3', name: 'CHECKOUT_SUCCESS', callbackUrl: 'https://someone-else.example/hook' },
    ]);

    expect(await registerMayaWebhooks(m, url)).toEqual({ created: ['PAYMENT_EXPIRED', 'PAYMENT_CANCELLED'], ours: ['PAYMENT_SUCCESS'], taken: ['PAYMENT_FAILED'] });
    expect(m.createWebhook).toHaveBeenCalledTimes(2);
    expect(Object.keys(m)).not.toContain('deleteWebhook');
  });

  it.each(['http://creavent-staging.example/api/webhooks/maya', 'https://creavent-staging.example:8443/api/webhooks/maya', 'https://creavent-staging.example/other', 'https://localhost/api/webhooks/maya', 'nope'])(
    'refuses %j: Maya needs HTTPS on port 443, and it must be our endpoint on a public host',
    async (bad) => {
      const m = maya([]);
      await expect(registerMayaWebhooks(m, bad)).rejects.toThrow();
      expect(m.listWebhooks).not.toHaveBeenCalled();
    },
  );
});
