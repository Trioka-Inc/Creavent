import { NotFoundException } from '@nestjs/common';
import { createStorage, S3Storage, SupabaseStorage } from './storage.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('S3Storage', () => {
  it('builds public addresses even when the setting has stray spaces or a trailing slash', () => {
    vi.stubEnv('R2_PUBLIC_URL', ' https://pub-abc.r2.dev/   ');

    expect(new S3Storage().publicUrl('avatar/1.webp')).toBe('https://pub-abc.r2.dev/avatar/1.webp');
  });

  it('points at the API when no public address is set', () => {
    vi.stubEnv('R2_PUBLIC_URL', '');

    expect(new S3Storage().publicUrl('avatar/1.webp')).toBe('/api/files/public/avatar/1.webp');
  });

  it('needs only the bucket it uses, as the seed has only the public one', async () => {
    r2Env();
    vi.stubEnv('R2_PRIVATE_BUCKET', '');

    await expect(new S3Storage().presignPut('public', 'avatar/1.webp', 'image/webp', 10)).resolves.toMatchObject({ url: expect.stringContaining('creavent-public') });
  });

  it('signs uploads for R2 by default', async () => {
    vi.stubEnv('S3_ENDPOINT', '');
    r2Env();

    const { url } = await new S3Storage().presignPut('private', 'incoming/1', 'image/png', 10);

    expect(url).toMatch(/^https:\/\/creavent-private\.acct\.r2\.cloudflarestorage\.com\/incoming\/1\?/);
  });

  it('signs uploads for another S3 endpoint, with path-style addresses and its own settings', async () => {
    s3Env();

    const { url } = await new S3Storage().presignPut('private', 'incoming/1', 'image/png', 10);

    expect(url).toMatch(/^https:\/\/ref\.storage\.supabase\.co\/storage\/v1\/s3\/s3-private\/incoming\/1\?/);
    expect(url).toContain('ap-southeast-1');
  });
});

describe('SupabaseStorage', () => {
  beforeEach(() => {
    s3Env();
    vi.stubEnv('SUPABASE_URL', 'https://ref.supabase.co/');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'eyJlegacy.service.role');
  });

  function answer(status: number, body: unknown) {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  // POST /object/upload/sign/{bucket}/{path} answers { url, token }, url
  // relative to /storage/v1 (supabase/storage src/http/routes/object/getSignedUploadURL.ts).
  it('asks Supabase for a signed upload address, server side with the secret key', async () => {
    const fetch = answer(200, { url: '/object/upload/sign/s3-private/incoming/1?token=abc', token: 'abc' });

    const signed = await new SupabaseStorage().presignPut('private', 'incoming/1', 'image/png');

    expect(signed).toEqual({ url: 'https://ref.supabase.co/storage/v1/object/upload/sign/s3-private/incoming/1?token=abc', headers: { 'Content-Type': 'image/png' } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://ref.supabase.co/storage/v1/object/upload/sign/s3-private/incoming/1');
    expect(init).toMatchObject({ method: 'POST', headers: { apikey: 'eyJlegacy.service.role', authorization: 'Bearer eyJlegacy.service.role' } });
  });

  it('sends a new secret key (sb_secret_...) on the apikey header only', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_abc');
    const fetch = answer(200, { url: '/object/upload/sign/s3-private/incoming/1?token=abc' });

    await new SupabaseStorage().presignPut('private', 'incoming/1', 'image/png');

    expect(fetch.mock.calls[0]![1].headers).toEqual({ apikey: 'sb_secret_abc', 'content-type': 'application/json' });
  });

  // POST /object/sign/{bucket}/{path} with { expiresIn } answers { signedURL }
  // (getSignedURL.ts); ?download=<name> saves it (https://supabase.com/docs/guides/storage/serving/downloads).
  it('signs a private download for 5 minutes, saved under a name when one is given', async () => {
    const fetch = answer(200, { signedURL: '/object/sign/s3-private/payment_proof/1.pdf?token=t' });

    const url = await new SupabaseStorage().presignGet('payment_proof/1.pdf', 'payment-proof-2026-11-29.pdf');

    expect(url).toBe('https://ref.supabase.co/storage/v1/object/sign/s3-private/payment_proof/1.pdf?token=t&download=payment-proof-2026-11-29.pdf');
    const [called, init] = fetch.mock.calls[0]!;
    expect(called).toBe('https://ref.supabase.co/storage/v1/object/sign/s3-private/payment_proof/1.pdf');
    expect(JSON.parse(init.body)).toEqual({ expiresIn: 300 });
  });

  // Supabase Storage answers a missing object either way, depending on its version.
  it.each([
    [400, { statusCode: '404', error: 'not_found', message: 'Object not found' }],
    [404, { statusCode: '404', error: 'not_found', message: 'Object not found' }],
  ])('answers Not found for a private file that is gone (%i)', async (status, body) => {
    answer(status, body);

    await expect(new SupabaseStorage().presignGet('payment_proof/gone.webp')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('fails when Supabase refuses', async () => {
    answer(400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });

    await expect(new SupabaseStorage().presignGet('avatar/1.webp')).rejects.toThrow('Supabase Storage answered 400');
  });

  it('builds public addresses from the project URL', () => {
    expect(new SupabaseStorage().publicUrl('avatar/1.webp')).toBe('https://ref.supabase.co/storage/v1/object/public/s3-public/avatar/1.webp');
  });
});

describe('createStorage', () => {
  it('is Supabase Storage with STORAGE_DRIVER=supabase, and R2 otherwise', () => {
    vi.stubEnv('STORAGE_DRIVER', 'supabase');
    vi.stubEnv('S3_ENDPOINT', 'https://ref.storage.supabase.co/storage/v1/s3');
    expect(createStorage()).toBeInstanceOf(SupabaseStorage);
    vi.stubEnv('STORAGE_DRIVER', '');
    expect(createStorage()).not.toBeInstanceOf(SupabaseStorage);
  });

  it('refuses STORAGE_DRIVER=supabase without S3_ENDPOINT, which would send objects to R2', () => {
    vi.stubEnv('STORAGE_DRIVER', 'supabase');
    vi.stubEnv('S3_ENDPOINT', '');

    expect(() => createStorage()).toThrow('S3_ENDPOINT is not set');
  });
});

function r2Env() {
  vi.stubEnv('R2_ACCOUNT_ID', 'acct');
  vi.stubEnv('R2_ACCESS_KEY_ID', 'r2-key');
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'r2-secret');
  vi.stubEnv('R2_PUBLIC_BUCKET', 'creavent-public');
  vi.stubEnv('R2_PRIVATE_BUCKET', 'creavent-private');
}

function s3Env() {
  vi.stubEnv('S3_ENDPOINT', 'https://ref.storage.supabase.co/storage/v1/s3');
  vi.stubEnv('S3_REGION', 'ap-southeast-1');
  vi.stubEnv('S3_ACCESS_KEY_ID', 's3-key');
  vi.stubEnv('S3_SECRET_ACCESS_KEY', 's3-secret');
  vi.stubEnv('S3_PUBLIC_BUCKET', 's3-public');
  vi.stubEnv('S3_PRIVATE_BUCKET', 's3-private');
}
