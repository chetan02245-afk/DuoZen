import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';

function createR2Client(): S3Client | null {
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) {
    return null;
  }
  return new S3Client({
    region: 'auto',
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });
}

const r2Client = createR2Client();

export async function createPrivateAvatarUploadUrl(params: {
  objectKey: string;
  contentType: string;
  contentLength: number;
}): Promise<string> {
  if (!r2Client) {
    throw new Error('Cloudflare R2 storage is not configured.');
  }

  const command = new PutObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: params.objectKey,
    ContentType: params.contentType,
    ContentLength: params.contentLength,
    ServerSideEncryption: 'AES256',
  });

  return getSignedUrl(r2Client, command, { expiresIn: 300 });
}

export async function createPrivateAvatarReadUrl(objectKey: string | null): Promise<string | null> {
  if (!objectKey) return null;
  if (!r2Client) return null;

  const command = new GetObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: objectKey,
  });

  return getSignedUrl(r2Client, command, { expiresIn: 900 });
}
