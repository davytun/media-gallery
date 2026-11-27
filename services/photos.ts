import { getSql } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { createPresignedReadUrl, deleteR2Object } from "@/lib/r2";
import { UPLOAD_LIMITS } from "@/lib/validation";
import type { PhotoRow, PhotoStatus } from "@/types/database";

interface PhotoCursor {
  createdAt: string;
  id: string;
}

function encodeCursor(cursor: PhotoCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(raw: string): PhotoCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as Partial<PhotoCursor>;
    if (!parsed.createdAt || !parsed.id) {
      throw new Error("Missing fields");
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw new AppError("Invalid pagination cursor", 400);
  }
}

export interface PublicPhotoItem {
  id: string;
  event_id: string;
  original_filename: string;
  width: number | null;
  height: number | null;
  created_at: string;
  thumbnail_url: string;
  preview_url: string;
}

export interface AdminPhotoItem extends PhotoRow {
  thumbnail_url: string | null;
  preview_url: string | null;
}

export async function getApprovedEventPhotos(params: {
  slug: string;
  cursor?: string | null;
  limit?: number;
}): Promise<{ items: PublicPhotoItem[]; nextCursor: string | null }> {
  const sql = getSql();
  const limit = Math.min(
    Math.max(1, params.limit ?? UPLOAD_LIMITS.GALLERY_PAGE_SIZE),
    UPLOAD_LIMITS.MAX_PAGE_SIZE
  );

  const eventRows = (await sql`
    SELECT id FROM events WHERE slug = ${params.slug} AND status = 'published' LIMIT 1
  `) as Array<{ id: string }>;

  const event = eventRows[0];
  if (!event) {
    throw new AppError("Event not found", 404);
  }

  const cursor = params.cursor ? decodeCursor(params.cursor) : null;
  const queryLimit = limit + 1;

  const rows = (
    cursor
      ? await sql`
          SELECT *
          FROM photos
          WHERE event_id = ${event.id}
            AND status = 'approved'
            AND thumbnail_key IS NOT NULL
            AND preview_key IS NOT NULL
            AND (created_at, id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)
          ORDER BY created_at DESC, id DESC
          LIMIT ${queryLimit}
        `
      : await sql`
          SELECT *
          FROM photos
          WHERE event_id = ${event.id}
            AND status = 'approved'
            AND thumbnail_key IS NOT NULL
            AND preview_key IS NOT NULL
          ORDER BY created_at DESC, id DESC
          LIMIT ${queryLimit}
        `
  ) as PhotoRow[];

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  const items = await Promise.all(
    pageRows.map(async (row) => {
      const [thumbnail_url, preview_url] = await Promise.all([
        createPresignedReadUrl({ key: row.thumbnail_key! }),
        createPresignedReadUrl({ key: row.preview_key! }),
      ]);

      return {
        id: row.id,
        event_id: row.event_id,
        original_filename: row.original_filename,
        width: row.width,
        height: row.height,
        created_at: row.created_at,
        thumbnail_url,
        preview_url,
      };
    })
  );

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor({ createdAt: lastRow.created_at, id: lastRow.id })
      : null;

  return { items, nextCursor };
}

export async function getAdminEventPhotos(params: {
  eventId: string;
  status?: PhotoStatus | null;
  cursor?: string | null;
  limit?: number;
}): Promise<{ items: AdminPhotoItem[]; nextCursor: string | null }> {
  const sql = getSql();
  const limit = Math.min(
    Math.max(1, params.limit ?? UPLOAD_LIMITS.GALLERY_PAGE_SIZE),
    UPLOAD_LIMITS.MAX_PAGE_SIZE
  );

  const eventRows = (await sql`
    SELECT id FROM events WHERE id = ${params.eventId} LIMIT 1
  `) as Array<{ id: string }>;

  if (!eventRows[0]) {
    throw new AppError("Event not found", 404);
  }

  const cursor = params.cursor ? decodeCursor(params.cursor) : null;
  const queryLimit = limit + 1;
  const statusFilter = params.status ?? null;

  const rows = (
    cursor
      ? await sql`
          SELECT *
          FROM photos
          WHERE event_id = ${params.eventId}
            AND (${statusFilter}::text IS NULL OR status = ${statusFilter})
            AND (created_at, id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)
          ORDER BY created_at DESC, id DESC
          LIMIT ${queryLimit}
        `
      : await sql`
          SELECT *
          FROM photos
          WHERE event_id = ${params.eventId}
            AND (${statusFilter}::text IS NULL OR status = ${statusFilter})
          ORDER BY created_at DESC, id DESC
          LIMIT ${queryLimit}
        `
  ) as PhotoRow[];

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  const items = await Promise.all(
    pageRows.map(async (row) => ({
      ...row,
      thumbnail_url: row.thumbnail_key
        ? await createPresignedReadUrl({ key: row.thumbnail_key })
        : null,
      preview_url: row.preview_key
        ? await createPresignedReadUrl({ key: row.preview_key })
        : null,
    }))
  );

  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor({ createdAt: lastRow.created_at, id: lastRow.id })
      : null;

  return { items, nextCursor };
}

export async function getAdminStats() {
  const sql = getSql();
  const rows = (await sql`
    SELECT
      (SELECT COUNT(*)::int FROM events) AS total_events,
      COUNT(*)::int AS total_photos,
      COUNT(*) FILTER (WHERE status = 'approved')::int AS approved_photos,
      COUNT(*) FILTER (WHERE status = 'suspended')::int AS suspended_photos,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_photos
    FROM photos
  `) as Array<{
    total_events: number;
    total_photos: number;
    approved_photos: number;
    suspended_photos: number;
    failed_photos: number;
  }>;

  return (
    rows[0] ?? {
      total_events: 0,
      total_photos: 0,
      approved_photos: 0,
      suspended_photos: 0,
      failed_photos: 0,
    }
  );
}

export async function suspendPhotos(photoIds: string[]): Promise<number> {
  const sql = getSql();
  const rows = (await sql`
    UPDATE photos
    SET status = 'suspended', approved_at = NULL
    WHERE id = ANY(${photoIds}::uuid[])
      AND status IN ('approved', 'suspended')
    RETURNING id
  `) as Array<{ id: string }>;

  if (rows.length > 0) {
    await sql`
      UPDATE events
      SET cover_photo_id = NULL
      WHERE cover_photo_id = ANY(${photoIds}::uuid[])
    `;
  }

  return rows.length;
}

export async function restorePhotos(photoIds: string[]): Promise<number> {
  const sql = getSql();
  const rows = (await sql`
    UPDATE photos
    SET status = 'approved', approved_at = COALESCE(approved_at, NOW())
    WHERE id = ANY(${photoIds}::uuid[])
      AND high_quality_key IS NOT NULL
      AND preview_key IS NOT NULL
      AND thumbnail_key IS NOT NULL
      AND status IN ('suspended', 'approved')
    RETURNING id
  `) as Array<{ id: string }>;

  return rows.length;
}

export async function reportPhoto(params: {
  photoId: string;
  reason: string;
}): Promise<{ reportCount: number }> {
  const sql = getSql();
  const rows = (await sql`
    UPDATE photos p
    SET
      report_count = p.report_count + 1,
      last_reported_at = NOW()
    FROM events e
    WHERE p.id = ${params.photoId}::uuid
      AND e.id = p.event_id
      AND p.status = 'approved'
      AND e.status = 'published'
    RETURNING p.report_count
  `) as Array<{ report_count: number }>;

  const row = rows[0];
  if (!row) {
    throw new AppError("Photograph not found", 404);
  }

  console.info(
    `Photo reported (${params.photoId}), total reports: ${row.report_count}, reason: ${params.reason}`
  );

  return { reportCount: row.report_count };
}

export async function deletePhotos(photoIds: string[]): Promise<number> {
  const sql = getSql();
  const existing = (await sql`
    SELECT id, staging_key, high_quality_key, preview_key, thumbnail_key
    FROM photos
    WHERE id = ANY(${photoIds}::uuid[])
  `) as Array<{
    id: string;
    staging_key: string | null;
    high_quality_key: string | null;
    preview_key: string | null;
    thumbnail_key: string | null;
  }>;

  if (existing.length === 0) {
    return 0;
  }

  const keysToDelete = existing.flatMap((row) =>
    [
      row.staging_key,
      row.high_quality_key,
      row.preview_key,
      row.thumbnail_key,
    ].filter((k): k is string => Boolean(k))
  );

  await Promise.allSettled(keysToDelete.map((key) => deleteR2Object(key)));

  const deleted = (await sql`
    DELETE FROM photos
    WHERE id = ANY(${photoIds}::uuid[])
    RETURNING id
  `) as Array<{ id: string }>;

  return deleted.length;
}

export async function getApprovedPhotoDownloadUrl(
  photoId: string
): Promise<{ downloadUrl: string; filename: string }> {
  const sql = getSql();
  const rows = (await sql`
    SELECT p.original_filename, p.high_quality_key
    FROM photos p
    INNER JOIN events e ON e.id = p.event_id
    WHERE p.id = ${photoId}
      AND p.status = 'approved'
      AND e.status = 'published'
      AND p.high_quality_key IS NOT NULL
    LIMIT 1
  `) as Array<{ original_filename: string; high_quality_key: string }>;

  const row = rows[0];
  if (!row) {
    throw new AppError("Photograph not found", 404);
  }

  const baseName = row.original_filename.replace(/\.[^.]+$/, "");
  const downloadFilename = `${baseName || "photo"}.jpg`;

  const downloadUrl = await createPresignedReadUrl({
    key: row.high_quality_key,
    expiresInSeconds: 300,
    downloadFilename,
  });

  return { downloadUrl, filename: downloadFilename };
}
