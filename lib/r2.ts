import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2Env } from "@/lib/env";

let cachedClient: S3Client | null = null;

export function getR2Client(): S3Client {
  if (!cachedClient) {
    const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } =
      getR2Env();
    cachedClient = new S3Client({
      region: "auto",
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: R2_ACCESS_KEY_ID,
        secretAccessKey: R2_SECRET_ACCESS_KEY,
      },
    });
  }
  return cachedClient;
}

export function getR2BucketName(): string {
  return getR2Env().R2_BUCKET_NAME;
}

export function buildStagingKey(
  eventSlug: string,
  photoId: string,
  extension: string
): string {
  const cleanExt = extension.replace(/^\./, "").toLowerCase() || "jpg";
  return `events/${eventSlug}/staging/${photoId}.${cleanExt}`;
}

export function buildPhotoVariantKeys(eventSlug: string, photoId: string) {
  const prefix = `events/${eventSlug}/photos/${photoId}`;
  return {
    highQuality: `${prefix}/high-quality.jpg`,
    preview: `${prefix}/preview.webp`,
    thumbnail: `${prefix}/thumbnail.webp`,
  };
}

export async function createPresignedUploadUrl(params: {
  key: string;
  contentType: string;
  contentLength: number;
  expiresInSeconds?: number;
}): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: getR2BucketName(),
    Key: params.key,
    ContentType: params.contentType,
    ContentLength: params.contentLength,
  });

  return getSignedUrl(getR2Client(), command, {
    expiresIn: params.expiresInSeconds ?? 300,
  });
}

export async function createPresignedReadUrl(params: {
  key: string;
  expiresInSeconds?: number;
  downloadFilename?: string;
}): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: getR2BucketName(),
    Key: params.key,
    ...(params.downloadFilename
      ? {
          ResponseContentDisposition: `attachment; filename="${params.downloadFilename.replace(/"/g, "")}"`,
        }
      : {}),
  });

  return getSignedUrl(getR2Client(), command, {
    expiresIn: params.expiresInSeconds ?? 900,
  });
}

export async function headR2Object(key: string) {
  return getR2Client().send(
    new HeadObjectCommand({
      Bucket: getR2BucketName(),
      Key: key,
    })
  );
}

export async function getR2ObjectBuffer(key: string): Promise<Buffer> {
  const response = await getR2Client().send(
    new GetObjectCommand({
      Bucket: getR2BucketName(),
      Key: key,
    })
  );

  if (!response.Body) {
    throw new Error(`Empty response body for R2 key: ${key}`);
  }

  const bytes = await response.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function putR2Object(params: {
  key: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
}) {
  return getR2Client().send(
    new PutObjectCommand({
      Bucket: getR2BucketName(),
      Key: params.key,
      Body: params.body,
      ContentType: params.contentType,
      CacheControl: params.cacheControl ?? "private, max-age=31536000, immutable",
    })
  );
}

export async function deleteR2Object(key: string) {
  return getR2Client().send(
    new DeleteObjectCommand({
      Bucket: getR2BucketName(),
      Key: key,
    })
  );
}

export async function checkR2Connection(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    await getR2Client().send(
      new HeadBucketCommand({ Bucket: getR2BucketName() })
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unknown R2 error",
    };
  }
}
