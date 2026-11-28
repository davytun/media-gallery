import { getSql } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { createPresignedReadUrl } from "@/lib/r2";
import { slugify, slugSchema } from "@/lib/validation";
import type { EventRow, EventStatus } from "@/types/database";

export function isEventUploadsOpen(event: {
  status: string;
  uploads_enabled: boolean;
  upload_deadline: string | null;
}): boolean {
  if (event.status !== "published" || !event.uploads_enabled) {
    return false;
  }
  if (event.upload_deadline && new Date(event.upload_deadline) <= new Date()) {
    return false;
  }
  return true;
}

export interface PublicEventSummary extends EventRow {
  approved_photo_count: number;
  cover_url: string | null;
  uploads_open: boolean;
}

export interface AdminEventSummary extends EventRow {
  total_photos: number;
  approved_photos: number;
  suspended_photos: number;
  failed_photos: number;
  cover_url: string | null;
}

export async function listPublishedEvents(): Promise<PublicEventSummary[]> {
  const sql = getSql();
  const rows = (await sql`
    SELECT
      e.*,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'approved'), 0)::int AS approved_photo_count,
      cp.preview_key AS cover_preview_key,
      cp.thumbnail_key AS cover_thumbnail_key,
      cp.status AS cover_status
    FROM events e
    LEFT JOIN photos p ON p.event_id = e.id
    LEFT JOIN photos cp ON cp.id = e.cover_photo_id AND cp.status = 'approved'
    WHERE e.status = 'published'
    GROUP BY e.id, cp.preview_key, cp.thumbnail_key, cp.status
    ORDER BY e.event_date DESC, e.created_at DESC
  `) as Array<
    EventRow & {
      approved_photo_count: number;
      cover_preview_key: string | null;
      cover_thumbnail_key: string | null;
      cover_status: string | null;
    }
  >;

  return Promise.all(
    rows.map(async (row) => {
      const coverKey = row.cover_preview_key ?? row.cover_thumbnail_key;
      const cover_url = coverKey
        ? await createPresignedReadUrl({ key: coverKey })
        : null;

      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description,
        event_date: row.event_date,
        cover_photo_id: row.cover_photo_id,
        status: row.status,
        uploads_enabled: row.uploads_enabled,
        upload_deadline: row.upload_deadline,
        created_at: row.created_at,
        updated_at: row.updated_at,
        approved_photo_count: row.approved_photo_count,
        cover_url,
        uploads_open: isEventUploadsOpen(row),
      };
    })
  );
}

export async function getPublishedEventBySlug(
  slug: string
): Promise<PublicEventSummary> {
  const sql = getSql();
  const rows = (await sql`
    SELECT
      e.*,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'approved'), 0)::int AS approved_photo_count,
      cp.preview_key AS cover_preview_key,
      cp.thumbnail_key AS cover_thumbnail_key
    FROM events e
    LEFT JOIN photos p ON p.event_id = e.id
    LEFT JOIN photos cp ON cp.id = e.cover_photo_id AND cp.status = 'approved'
    WHERE e.slug = ${slug} AND e.status = 'published'
    GROUP BY e.id, cp.preview_key, cp.thumbnail_key
    LIMIT 1
  `) as Array<
    EventRow & {
      approved_photo_count: number;
      cover_preview_key: string | null;
      cover_thumbnail_key: string | null;
    }
  >;

  const row = rows[0];
  if (!row) {
    throw new AppError("Event not found", 404);
  }

  const coverKey = row.cover_preview_key ?? row.cover_thumbnail_key;
  const cover_url = coverKey
    ? await createPresignedReadUrl({ key: coverKey })
    : null;

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    event_date: row.event_date,
    cover_photo_id: row.cover_photo_id,
    status: row.status,
    uploads_enabled: row.uploads_enabled,
    upload_deadline: row.upload_deadline,
    created_at: row.created_at,
    updated_at: row.updated_at,
    approved_photo_count: row.approved_photo_count,
    cover_url,
    uploads_open: isEventUploadsOpen(row),
  };
}

export async function listAllEvents(): Promise<AdminEventSummary[]> {
  const sql = getSql();
  const rows = (await sql`
    SELECT
      e.*,
      e.event_date::text AS event_date_text,
      COALESCE(COUNT(p.id), 0)::int AS total_photos,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'approved'), 0)::int AS approved_photos,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'suspended'), 0)::int AS suspended_photos,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'failed'), 0)::int AS failed_photos,
      cp.thumbnail_key AS cover_thumbnail_key
    FROM events e
    LEFT JOIN photos p ON p.event_id = e.id
    LEFT JOIN photos cp ON cp.id = e.cover_photo_id
    GROUP BY e.id, cp.thumbnail_key
    ORDER BY e.event_date DESC, e.created_at DESC
  `) as Array<
    EventRow & {
      event_date_text: string;
      total_photos: number;
      approved_photos: number;
      suspended_photos: number;
      failed_photos: number;
      cover_thumbnail_key: string | null;
    }
  >;

  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      event_date: row.event_date_text,
      cover_photo_id: row.cover_photo_id,
      status: row.status,
      uploads_enabled: row.uploads_enabled,
      upload_deadline: row.upload_deadline,
      created_at: row.created_at,
      updated_at: row.updated_at,
      total_photos: row.total_photos,
      approved_photos: row.approved_photos,
      suspended_photos: row.suspended_photos,
      failed_photos: row.failed_photos,
      cover_url: row.cover_thumbnail_key
        ? await createPresignedReadUrl({ key: row.cover_thumbnail_key })
        : null,
    }))
  );
}

export async function getAdminEventById(
  eventId: string
): Promise<AdminEventSummary> {
  const sql = getSql();
  const rows = (await sql`
    SELECT
      e.*,
      e.event_date::text AS event_date_text,
      COALESCE(COUNT(p.id), 0)::int AS total_photos,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'approved'), 0)::int AS approved_photos,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'suspended'), 0)::int AS suspended_photos,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'failed'), 0)::int AS failed_photos,
      cp.thumbnail_key AS cover_thumbnail_key
    FROM events e
    LEFT JOIN photos p ON p.event_id = e.id
    LEFT JOIN photos cp ON cp.id = e.cover_photo_id
    WHERE e.id = ${eventId}
    GROUP BY e.id, cp.thumbnail_key
    LIMIT 1
  `) as Array<
    EventRow & {
      event_date_text: string;
      total_photos: number;
      approved_photos: number;
      suspended_photos: number;
      failed_photos: number;
      cover_thumbnail_key: string | null;
    }
  >;

  const row = rows[0];
  if (!row) {
    throw new AppError("Event not found", 404);
  }

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    event_date: row.event_date_text,
    cover_photo_id: row.cover_photo_id,
    status: row.status,
    uploads_enabled: row.uploads_enabled,
    upload_deadline: row.upload_deadline,
    created_at: row.created_at,
    updated_at: row.updated_at,
    total_photos: row.total_photos,
    approved_photos: row.approved_photos,
    suspended_photos: row.suspended_photos,
    failed_photos: row.failed_photos,
    cover_url: row.cover_thumbnail_key
      ? await createPresignedReadUrl({ key: row.cover_thumbnail_key })
      : null,
  };
}

export async function createEvent(input: {
  name: string;
  slug?: string;
  description?: string | null;
  event_date: string;
  status?: EventStatus;
  uploads_enabled?: boolean;
  upload_deadline?: string | null;
}): Promise<EventRow> {
  const sql = getSql();
  const resolvedSlug = input.slug ?? slugify(input.name);
  const slugResult = slugSchema.safeParse(resolvedSlug);
  if (!slugResult.success) {
    throw new AppError(
      slugResult.error.issues[0]?.message ?? "Invalid event slug",
      400
    );
  }

  try {
    const rows = (await sql`
      INSERT INTO events (
        name,
        slug,
        description,
        event_date,
        status,
        uploads_enabled,
        upload_deadline
      )
      VALUES (
        ${input.name},
        ${slugResult.data},
        ${input.description ?? null},
        ${input.event_date},
        ${input.status ?? "draft"},
        ${input.uploads_enabled ?? true},
        ${input.upload_deadline ?? null}
      )
      RETURNING *
    `) as EventRow[];

    return rows[0];
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      err.code === "23505"
    ) {
      throw new AppError(
        `An event with slug "${slugResult.data}" already exists`,
        409
      );
    }
    throw err;
  }
}

export async function updateEvent(
  eventId: string,
  input: {
    name?: string;
    slug?: string;
    description?: string | null;
    event_date?: string;
    cover_photo_id?: string | null;
    status?: EventStatus;
    uploads_enabled?: boolean;
    upload_deadline?: string | null;
  }
): Promise<EventRow> {
  const sql = getSql();
  const existingRows = (await sql`
    SELECT * FROM events WHERE id = ${eventId} LIMIT 1
  `) as EventRow[];

  const existing = existingRows[0];
  if (!existing) {
    throw new AppError("Event not found", 404);
  }

  if (input.cover_photo_id) {
    const coverRows = (await sql`
      SELECT id, event_id, thumbnail_key, status
      FROM photos
      WHERE id = ${input.cover_photo_id}
      LIMIT 1
    `) as Array<{
      id: string;
      event_id: string;
      thumbnail_key: string | null;
      status: string;
    }>;

    const cover = coverRows[0];
    if (!cover) {
      throw new AppError("Cover photograph not found", 404);
    }
    if (cover.event_id !== eventId) {
      throw new AppError(
        "Cover photograph must belong to the same event",
        400
      );
    }
    if (cover.status !== "approved") {
      throw new AppError(
        "Suspended or unpublished photographs cannot be used as an event cover",
        400
      );
    }
    if (!cover.thumbnail_key) {
      throw new AppError(
        "Cover photograph must be processed before selection",
        400
      );
    }
  }

  const nextName = input.name ?? existing.name;
  const nextSlug = input.slug ?? existing.slug;
  const nextDescription =
    input.description !== undefined ? input.description : existing.description;
  const nextEventDate = input.event_date ?? existing.event_date;
  const nextCoverPhotoId =
    input.cover_photo_id !== undefined
      ? input.cover_photo_id
      : existing.cover_photo_id;
  const nextStatus = input.status ?? existing.status;
  const nextUploadsEnabled =
    input.uploads_enabled !== undefined
      ? input.uploads_enabled
      : existing.uploads_enabled;
  const nextUploadDeadline =
    input.upload_deadline !== undefined
      ? input.upload_deadline
      : existing.upload_deadline;

  try {
    const updatedRows = (await sql`
      UPDATE events
      SET
        name = ${nextName},
        slug = ${nextSlug},
        description = ${nextDescription},
        event_date = ${nextEventDate},
        cover_photo_id = ${nextCoverPhotoId},
        status = ${nextStatus},
        uploads_enabled = ${nextUploadsEnabled},
        upload_deadline = ${nextUploadDeadline}
      WHERE id = ${eventId}
      RETURNING *
    `) as EventRow[];

    return updatedRows[0];
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      err.code === "23505"
    ) {
      throw new AppError(`An event with slug "${nextSlug}" already exists`, 409);
    }
    throw err;
  }
}
