import { NotFoundException } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// The two buckets of spec §11.2. Uploads land in private/incoming/ first. The
// backups bucket isn't here: only the worker reaches it, with its own key
// (src/jobs/backup.ts).
export type Bucket = 'public' | 'private';

export interface ObjectStorage {
  presignPut(bucket: Bucket, key: string, contentType: string, sizeBytes: number): Promise<{ url: string; headers: Record<string, string> }>;
  get(bucket: Bucket, key: string): Promise<Buffer | null>;
  put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void>;
  delete(bucket: Bucket, key: string): Promise<void>;
  // Every object under a prefix, for the cleanup job.
  list(bucket: Bucket, prefix: string): Promise<{ key: string; modifiedAt: Date }[]>;
  publicUrl(key: string): string;
  // A signed address that reads one private object for 5 minutes (spec §11.6).
  // With a download name, the browser saves it instead of opening it.
  presignGet(key: string, downloadName?: string): Promise<string>;
}

export const STORAGE = Symbol('STORAGE');

// Values are trimmed: a stray space pasted into .env would otherwise end up
// inside every image address.
function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set (docs/deployment.md and docs/deploy-free.md list the storage settings)`);
  return value;
}

// Cloudflare R2 by default. S3_ENDPOINT points the client at another
// S3-compatible store, with that store's region, keys and buckets in the S3_*
// settings: Supabase Storage on the free setup (docs/deploy-free.md).
const prefix = () => (process.env.S3_ENDPOINT?.trim() ? 'S3' : 'R2');

function s3Client() {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  return new S3Client({
    region: endpoint ? required('S3_REGION') : 'auto',
    endpoint: endpoint || `https://${required('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    // Supabase's S3 endpoint takes the bucket in the path (https://supabase.com/docs/guides/storage/s3/authentication).
    forcePathStyle: Boolean(endpoint),
    credentials: {
      accessKeyId: required(`${prefix()}_ACCESS_KEY_ID`),
      secretAccessKey: required(`${prefix()}_SECRET_ACCESS_KEY`),
    },
  });
}

// Object storage through the S3 SDK (docs/architecture.md §7). Only the API and
// worker hold these keys; browsers get signed addresses.
export class S3Storage implements ObjectStorage {
  private client?: S3Client;

  private s3() {
    this.client ??= s3Client();
    return this.client;
  }

  // Each bucket's setting is read when it is used: the seed has only the public one.
  protected name(bucket: Bucket) {
    return required(`${prefix()}_${bucket === 'public' ? 'PUBLIC' : 'PRIVATE'}_BUCKET`);
  }

  async presignPut(bucket: Bucket, key: string, contentType: string, sizeBytes: number) {
    const command = new PutObjectCommand({
      Bucket: this.name(bucket),
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
    });
    // Signed for the declared type and size, valid for 5 minutes (spec §11.3).
    const url = await getSignedUrl(this.s3(), command, {
      expiresIn: 5 * 60,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
    return { url, headers: { 'Content-Type': contentType } };
  }

  async get(bucket: Bucket, key: string) {
    try {
      const res = await this.s3().send(new GetObjectCommand({ Bucket: this.name(bucket), Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    } catch (error) {
      if ((error as { name?: string }).name === 'NoSuchKey') return null;
      throw error;
    }
  }

  async put(bucket: Bucket, key: string, body: Buffer, contentType: string) {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.name(bucket),
        Key: key,
        Body: body,
        ContentType: contentType,
        // Each address is unique to one upload, so it can be cached for a long time (spec §11.6).
        CacheControl: bucket === 'public' ? 'public, max-age=31536000, immutable' : undefined,
      }),
    );
  }

  async delete(bucket: Bucket, key: string) {
    await this.s3().send(new DeleteObjectCommand({ Bucket: this.name(bucket), Key: key }));
  }

  async list(bucket: Bucket, prefix: string) {
    const found: { key: string; modifiedAt: Date }[] = [];
    let token: string | undefined;
    do {
      const page = await this.s3().send(new ListObjectsV2Command({ Bucket: this.name(bucket), Prefix: prefix, ContinuationToken: token }));
      for (const o of page.Contents ?? []) if (o.Key && o.LastModified) found.push({ key: o.Key, modifiedAt: o.LastModified });
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return found;
  }

  async presignGet(key: string, downloadName?: string) {
    const command = new GetObjectCommand({
      Bucket: this.name('private'),
      Key: key,
      ...(downloadName ? { ResponseContentDisposition: `attachment; filename="${downloadName}"` } : {}),
    });
    return getSignedUrl(this.s3(), command, { expiresIn: 5 * 60 });
  }

  // The bucket's own address when R2_PUBLIC_URL is set (a custom domain),
  // otherwise the API's picture route.
  publicUrl(key: string) {
    const base = process.env.R2_PUBLIC_URL?.trim();
    return base ? `${base.replace(/\/$/, '')}/${key}` : `/api/files/public/${key}`;
  }
}

// Supabase Storage (docs/deploy-free.md): objects through its S3 endpoint, as
// above, and the addresses browsers use through its own REST API. Its S3
// endpoint has no PutBucketCors (https://supabase.com/docs/guides/storage/s3/compatibility),
// so a browser PUT to an S3 signed address may be refused.
export class SupabaseStorage extends S3Storage {
  private readonly base = () => `${required('SUPABASE_URL').replace(/\/$/, '')}/storage/v1`;

  // Server side only, with the secret key. A new key (sb_secret_...) goes on
  // the apikey header alone; a legacy service_role key, a JWT, also as the bearer
  // token Storage reads (https://supabase.com/docs/guides/api/api-keys).
  private async post<T>(path: string, body: object = {}): Promise<T> {
    const key = required('SUPABASE_SECRET_KEY');
    const res = await fetch(`${this.base()}/${path}`, {
      method: 'POST',
      headers: { apikey: key, ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // A missing object is a 404, or a 400 with statusCode "404" in the body. A
      // missing bucket answers the same way, but is a setup error, not a 404.
      const body = (await res.json().catch(() => null)) as { statusCode?: string; message?: string } | null;
      if ((res.status === 404 || body?.statusCode === '404') && !/bucket/i.test(body?.message ?? '')) throw new NotFoundException('File not found');
      throw new Error(`Supabase Storage answered ${res.status}`);
    }
    return (await res.json()) as T;
  }

  // A signed upload address, valid for 2 hours
  // (https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl).
  // Unlike an S3 one it can't be signed for a size and type, or for less time:
  // the private bucket's size limit and MIME types cap what lands there
  // (docs/deploy-free.md), Complete checks the real size and type again, and the
  // cleanup job removes uploads never completed.
  async presignPut(bucket: Bucket, key: string, contentType: string) {
    const { url } = await this.post<{ url: string }>(`object/upload/sign/${this.name(bucket)}/${key}`);
    return { url: `${this.base()}${url}`, headers: { 'Content-Type': contentType } };
  }

  // https://supabase.com/docs/reference/javascript/storage-from-createsignedurl
  async presignGet(key: string, downloadName?: string) {
    const { signedURL } = await this.post<{ signedURL: string }>(`object/sign/${this.name('private')}/${key}`, { expiresIn: 5 * 60 });
    return `${this.base()}${signedURL}${downloadName ? `&download=${encodeURIComponent(downloadName)}` : ''}`;
  }

  // https://supabase.com/docs/guides/storage/serving/downloads
  publicUrl(key: string) {
    return `${this.base()}/object/public/${this.name('public')}/${key}`;
  }
}

export function createStorage(): ObjectStorage {
  if (process.env.STORAGE_DRIVER !== 'supabase') return new S3Storage();
  // Without it the S3 client would use the R2 settings.
  required('S3_ENDPOINT');
  return new SupabaseStorage();
}
