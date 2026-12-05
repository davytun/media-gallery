import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { processUploadedImage } from "@/lib/image-processing";
import {
  buildPhotoVariantKeys,
  buildStagingKey,
  createPresignedUploadUrl,
  deleteR2Object,
  getR2ObjectBuffer,
  headR2Object,
  putR2Object,
} from "@/lib/r2";
import { getExtensionForMimeType, UPLOAD_LIMITS } from "@/lib/validation";
import { isEventUploadsOpen } from "@/services/events";
import type { EventRow, PhotoRow } from "@/types/database";

function getUploadTokenSecret(): string {
  const secret =
    process.env.UPLOAD_TOKEN_SECRET ||
    process.env.CLERK_SECRET_KEY ||
    process.env.DATABASE_URL;
  if (!secret) {
    throw new Error(
      "Upload token secret is not configured. Set UPLOAD_TOKEN_SECRET in environment variables."
    );
  }
  return secret;
}

function signUploadToken(photoId: string, stagingKey: string): string {
  return createHmac("sha256", getUploadTokenSecret())
    .update(`${photoId}:${stagingKey}`)
    .digest("hex");
}

function verifyUploadToken(
  photoId: string,
  stagingKey: string,
  token: string | undefined
): boolean {
  if (!token) return false;
  const expected = signUploadToken(photoId, stagingKey);
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(token, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

export interface InitializedUploadItem {
  photoId: string;
  filename: string;
  stagingKey: string;
  uploadUrl: string;
  uploadToken: string;
  expiresIn: number;
}

export async function initializeUploads(params: {
  slug: string;
  files: Array<{ filename: string; mimeType: string; fileSize: number }>;
  consent: boolean;
  isAdmin: boolean;
  userId: string | null;
}): Promise<InitializedUploadItem[]> {
  // Validate that the signing key is present before any database writes.
  // Throws with a clear configuration message; the secret value is never included.
  getUploadTokenSecret();

  const sql = getSql();
  const eventRows = (await sql`
    SELECT * FROM events WHERE slug = ${params.slug} LIMIT 1
  `) as EventRow[];

  const event = eventRows[0];
  if (!event) {
    throw new AppError("Event not found", 404);
  }

  if (!params.isAdmin) {
    if (!isEventUploadsOpen(event)) {
      throw new AppError("Uploads are not open for this event", 403);
    }
    if (!params.consent) {
      throw new AppError(
        "Upload consent confirmation is required before uploading",
        400
      );
    }
    if (params.files.length > UPLOAD_LIMITS.PUBLIC_BATCH_SIZE) {
      throw new AppError(
        `Public uploads are limited to ${UPLOAD_LIMITS.PUBLIC_BATCH_SIZE} photographs per batch`,
        400
      );
    }

    const [quotaRow] = (await sql`
      SELECT COUNT(*)::int AS count
      FROM photos
      WHERE event_id = ${event.id}
        AND status NOT IN ('rejected', 'failed')
    `) as Array<{ count: number }>;

    if ((quotaRow?.count ?? 0) + params.files.length > UPLOAD_LIMITS.EVENT_MAX_PHOTOS) {
      throw new AppError(
        "This event has reached its photograph upload quota",
        429
      );
    }

    const [rateRow] = (await sql`
      SELECT COUNT(*)::int AS count
      FROM photos
      WHERE event_id = ${event.id}
        AND uploaded_by = 'public'
        AND created_at > NOW() - INTERVAL '10 minutes'
    `) as Array<{ count: number }>;

    if (
      (rateRow?.count ?? 0) + params.files.length >
      UPLOAD_LIMITS.PUBLIC_RATE_LIMIT_PER_10M
    ) {
      throw new AppError(
        "Too many uploads recently. Please wait a few minutes and try again.",
        429
      );
    }
  } else if (params.files.length > UPLOAD_LIMITS.ADMIN_BATCH_SIZE) {
    throw new AppError(
      `Administrator uploads are limited to ${UPLOAD_LIMITS.ADMIN_BATCH_SIZE} photographs per batch`,
      400
    );
  }

  const uploadedBy = params.isAdmin && params.userId ? params.userId : "public";
  const consentAt = params.consent ? new Date().toISOString() : null;
  const expiresIn = 300;

  return Promise.all(
    params.files.map(async (file) => {
      const ext = getExtensionForMimeType(file.mimeType);
      if (!ext) {
        throw new AppError(`Unsupported file type: ${file.mimeType}`, 400);
      }

      const photoId = randomUUID();
      const stagingKey = buildStagingKey(event.slug, photoId, ext);

      await sql`
        INSERT INTO photos (
          id,
          event_id,
          original_filename,
          staging_key,
          mime_type,
          file_size,
          status,
          uploaded_by,
          consent_at
        )
        VALUES (
          ${photoId}::uuid,
          ${event.id}::uuid,
          ${file.filename},
          ${stagingKey},
          ${file.mimeType},
          ${file.fileSize},
          'uploading',
          ${uploadedBy},
          ${consentAt}
        )
      `;

      const uploadUrl = await createPresignedUploadUrl({
        key: stagingKey,
        contentType: file.mimeType,
        contentLength: file.fileSize,
        expiresInSeconds: expiresIn,
      });

      return {
        photoId,
        filename: file.filename,
        stagingKey,
        uploadUrl,
        uploadToken: signUploadToken(photoId, stagingKey),
        expiresIn,
      };
    })
  );
}

export async function completeUpload(params: {
  photoId: string;
  uploadToken?: string;
  isAdmin: boolean;
  userId: string | null;
}): Promise<{ photo: PhotoRow; alreadyCompleted: boolean }> {
  const sql = getSql();

  const existingRows = (await sql`
    SELECT p.*, e.slug AS event_slug
    FROM photos p
    INNER JOIN events e ON e.id = p.event_id
    WHERE p.id = ${params.photoId}
    LIMIT 1
  `) as Array<PhotoRow & { event_slug: string }>;

  const existing = existingRows[0];
  if (!existing) {
    throw new AppError("Upload record not found", 404);
  }

  if (existing.status === "approved") {
    return { photo: existing, alreadyCompleted: true };
  }

  if (existing.status === "processing") {
    throw new AppError("Photograph is currently being processed", 409);
  }

  if (existing.status === "suspended") {
    throw new AppError("Suspended photograph cannot be reprocessed", 400);
  }

  if (!existing.staging_key) {
    throw new AppError("Missing staging object key", 400);
  }

  // Bind upload completion to the authorized upload session.
  if (existing.uploaded_by && existing.uploaded_by !== "public") {
    if (!params.isAdmin || params.userId !== existing.uploaded_by) {
      throw new AppError("Forbidden: upload belongs to another session", 403);
    }
  } else if (
    !verifyUploadToken(existing.id, existing.staging_key, params.uploadToken)
  ) {
    throw new AppError("Invalid or missing upload token", 403);
  }

  // Atomically claim the record for processing to prevent duplicate concurrent work.
  //
  // STALE-PROCESSING RISK: if the server process or the R2/Sharp pipeline crashes
  // after this UPDATE but before the final UPDATE to 'approved' or 'failed', the
  // photo remains in 'processing' indefinitely.  The admin photo list exposes these
  // records for manual intervention.
  //
  // RECOMMENDED FUTURE RECOVERY: a scheduled job (e.g. pg_cron or an external cron
  // that calls a new /api/admin/photos/recover endpoint) should:
  //   1. SELECT photos WHERE status = 'processing' AND updated_at < NOW() - INTERVAL '10 minutes'
  //   2. UPDATE them back to 'failed'
  // That lets operators re-trigger processing via the admin UI without manual DB access.
  // The job requires no new schema columns — updated_at is already maintained by the
  // trg_photos_updated_at trigger.
  const claimedRows = (await sql`
    UPDATE photos
    SET status = 'processing'
    WHERE id = ${params.photoId}
      AND status IN ('uploading', 'failed')
    RETURNING *
  `) as PhotoRow[];

  if (!claimedRows[0]) {
    throw new AppError("Photograph is already being processed", 409);
  }

  try {
    const head = await headR2Object(existing.staging_key);
    const contentLength = head.ContentLength ?? 0;

    if (contentLength <= 0) {
      throw new AppError("Uploaded object is empty", 400);
    }
    if (contentLength > UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES) {
      throw new AppError("Uploaded file exceeds 20 MB limit", 400);
    }

    const inputBuffer = await getR2ObjectBuffer(existing.staging_key);
    const processed = await processUploadedImage(inputBuffer);
    const keys = buildPhotoVariantKeys(existing.event_slug, existing.id);

    await Promise.all([
      putR2Object({
        key: keys.highQuality,
        body: processed.highQuality,
        contentType: "image/jpeg",
      }),
      putR2Object({
        key: keys.preview,
        body: processed.preview,
        contentType: "image/webp",
      }),
      putR2Object({
        key: keys.thumbnail,
        body: processed.thumbnail,
        contentType: "image/webp",
      }),
    ]);

    const updatedRows = (await sql`
      UPDATE photos
      SET
        high_quality_key = ${keys.highQuality},
        preview_key = ${keys.preview},
        thumbnail_key = ${keys.thumbnail},
        width = ${processed.width},
        height = ${processed.height},
        captured_at = ${processed.capturedAt}::timestamp,
        capture_time_source = ${processed.captureTimeSource},
        file_size = ${contentLength},
        staging_key = NULL,
        status = 'approved',
        approved_at = NOW()
      WHERE id = ${existing.id}
      RETURNING *
    `) as PhotoRow[];

    // Best-effort staging cleanup; variants are already persisted.
    await deleteR2Object(existing.staging_key).catch((cleanupErr) => {
      console.warn(
        `Failed to delete staging key ${existing.staging_key}:`,
        cleanupErr
      );
    });

    return { photo: updatedRows[0], alreadyCompleted: false };
  } catch (err) {
    await sql`
      UPDATE photos
      SET status = 'failed'
      WHERE id = ${existing.id}
    `.catch(() => {});

    if (err instanceof AppError) {
      throw err;
    }

    const message =
      err instanceof Error ? err.message : "Image processing failed";
    throw new AppError(`Invalid or corrupt image: ${message}`, 422);
  }
}
