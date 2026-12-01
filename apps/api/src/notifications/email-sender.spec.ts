import { createEmailSender } from './email-sender.js';

const message = { to: 'maria@example.com', subject: 'Confirm your email', html: '<p>Hi</p>', text: 'Hi' };

// EMAIL_DRIVER=vercel: the web app's /internal/email route sends it, because
// Render's free plan blocks outbound SMTP (docs/deploy-free.md).
describe('the Vercel email driver', () => {
  beforeEach(() => {
    vi.stubEnv('EMAIL_DRIVER', 'vercel');
    vi.stubEnv('WEB_URL', 'https://creavent.vercel.app');
    vi.stubEnv('EMAIL_ROUTE_SECRET', 's3cret');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('posts the rendered email to the route with the shared secret', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ messageId: '<id>' }));
    vi.stubGlobal('fetch', fetch);

    await createEmailSender().send(message);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://creavent.vercel.app/internal/email');
    expect(init).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json', 'x-email-secret': 's3cret' } });
    expect(JSON.parse(init.body)).toEqual(message);
  });

  it('fails on any answer but 2xx, with the reason, so pg-boss tries again', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message: 'Invalid login' }, { status: 502 })));

    await expect(createEmailSender().send(message)).rejects.toThrow('The email route answered 502: Invalid login');
  });

  it('refuses to start without the shared secret', () => {
    vi.stubEnv('EMAIL_ROUTE_SECRET', '');

    expect(() => createEmailSender()).toThrow('Set EMAIL_ROUTE_SECRET');
  });
});
