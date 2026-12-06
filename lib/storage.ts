import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SB_PREFIX = 'sb://';

const globalForStorage = globalThis as unknown as {
  __supabaseClient?: SupabaseClient;
  __supabaseBucketReady?: Promise<void>;
};

export function isSupabaseConfigured(): boolean {
  return Boolean(
    (process.env.SUPABASE_URL || '').trim() &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  );
}

function getBucketName(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'job-hunt-files').trim() || 'job-hunt-files';
}

function getSupabaseClient(): SupabaseClient {
  if (!globalForStorage.__supabaseClient) {
    const url = (process.env.SUPABASE_URL || '').trim();
    const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!url || !key) {
      throw new Error(
        'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for Supabase Storage.'
      );
    }
    globalForStorage.__supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return globalForStorage.__supabaseClient;
}

async function ensureBucketExists(): Promise<void> {
  if (!globalForStorage.__supabaseBucketReady) {
    globalForStorage.__supabaseBucketReady = (async () => {
      const supabase = getSupabaseClient();
      const bucket = getBucketName();
      const { error } = await supabase.storage.getBucket(bucket);
      if (error) {
        const { error: createErr } = await supabase.storage.createBucket(bucket, {
          public: false,
        });
        if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
          throw new Error(`Failed to create Supabase bucket "${bucket}": ${createErr.message}`);
        }
      }
    })().catch((err) => {
      globalForStorage.__supabaseBucketReady = undefined;
      throw err;
    });
  }
  await globalForStorage.__supabaseBucketReady;
}

/**
 * Uploads a buffer to Supabase Storage (if configured) or local `uploads/` as fallback.
 * Returns a storage path (`sb://<key>` for Supabase, or absolute local path).
 */
export async function uploadStoredFile(
  objectKey: string,
  buffer: Buffer,
  contentType = 'application/octet-stream'
): Promise<string> {
  const cleanKey = objectKey.replace(/^\/+/, '');

  if (isSupabaseConfigured()) {
    await ensureBucketExists();
    const supabase = getSupabaseClient();
    const bucket = getBucketName();

    const { error } = await supabase.storage.from(bucket).upload(cleanKey, buffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      throw new Error(`Supabase upload failed for ${cleanKey}: ${error.message}`);
    }
    return `${SB_PREFIX}${cleanKey}`;
  }

  const localPath = path.resolve(process.cwd(), 'uploads', cleanKey);
  await fsPromises.mkdir(path.dirname(localPath), { recursive: true });
  await fsPromises.writeFile(localPath, buffer);
  return localPath;
}

/**
 * Downloads a stored file buffer from Supabase Storage (`sb://...`) or local disk.
 */
export async function downloadStoredFile(storagePath: string): Promise<Buffer | null> {
  if (!storagePath) return null;

  if (storagePath.startsWith(SB_PREFIX)) {
    const key = storagePath.slice(SB_PREFIX.length);
    const supabase = getSupabaseClient();
    const bucket = getBucketName();
    const { data, error } = await supabase.storage.from(bucket).download(key);
    if (error || !data) {
      return null;
    }
    return Buffer.from(await data.arrayBuffer());
  }

  if (fs.existsSync(storagePath)) {
    return fsPromises.readFile(storagePath);
  }
  return null;
}

/**
 * Deletes a stored file from Supabase Storage (`sb://...`) or local disk.
 */
export async function deleteStoredFile(storagePath: string): Promise<void> {
  if (!storagePath) return;

  if (storagePath.startsWith(SB_PREFIX)) {
    if (!isSupabaseConfigured()) return;
    const key = storagePath.slice(SB_PREFIX.length);
    const supabase = getSupabaseClient();
    const bucket = getBucketName();
    await supabase.storage.from(bucket).remove([key]).catch(() => {});
    return;
  }

  if (fs.existsSync(storagePath)) {
    await fsPromises.unlink(storagePath).catch(() => {});
  }
}
