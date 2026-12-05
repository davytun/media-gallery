import { getSql } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { slugify, slugSchema } from "@/lib/validation";
import type { AlbumRow, PhotoRow } from "@/types/database";

export interface EventAlbumSummary extends AlbumRow {
  total_photo_count: number;
  approved_photo_count: number;
}

/** Minimal album shape forwarded to the public gallery filter bar. */
export type AlbumFilterItem = Pick<
  EventAlbumSummary,
  "id" | "name" | "slug" | "approved_photo_count"
>;

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "23505"
  );
}

function resolveAlbumSlug(name: string, slug?: string): string {
  const parsed = slugSchema.safeParse(slug ?? slugify(name));
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? "Invalid album slug",
      400
    );
  }
  return parsed.data;
}

async function assertEventExists(eventId: string): Promise<void> {
  const sql = getSql();
  const rows = (await sql`
    SELECT id FROM events WHERE id = ${eventId} LIMIT 1
  `) as Array<{ id: string }>;

  if (!rows[0]) {
    throw new AppError("Event not found", 404);
  }
}

async function nextAlbumSortOrder(eventId: string): Promise<number> {
  const sql = getSql();
  const rows = (await sql`
    SELECT COALESCE(MAX(sort_order) + 1, 0)::int AS next_sort_order
    FROM albums
    WHERE event_id = ${eventId}
  `) as Array<{ next_sort_order: number }>;

  return rows[0]?.next_sort_order ?? 0;
}

async function assertAlbumBelongsToEvent(
  eventId: string,
  albumId: string
): Promise<AlbumRow> {
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM albums
    WHERE id = ${albumId} AND event_id = ${eventId}
    LIMIT 1
  `) as AlbumRow[];

  const album = rows[0];
  if (!album) {
    throw new AppError("Album not found for this event", 404);
  }
  return album;
}

export async function listEventAlbums(
  eventId: string
): Promise<EventAlbumSummary[]> {
  const sql = getSql();
  await assertEventExists(eventId);

  return (await sql`
    SELECT
      a.*,
      COUNT(p.id)::int AS total_photo_count,
      COALESCE(COUNT(p.id) FILTER (WHERE p.status = 'approved'), 0)::int AS approved_photo_count
    FROM albums a
    LEFT JOIN photos p ON p.album_id = a.id AND p.event_id = a.event_id
    WHERE a.event_id = ${eventId}
    GROUP BY a.id
    ORDER BY a.sort_order ASC, a.name ASC
  `) as EventAlbumSummary[];
}

export async function findEventAlbumBySlug(
  eventId: string,
  slug: string
): Promise<AlbumRow | null> {
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM albums
    WHERE event_id = ${eventId} AND slug = ${slug}
    LIMIT 1
  `) as AlbumRow[];

  return rows[0] ?? null;
}

export async function getEventAlbum(
  eventId: string,
  albumId: string
): Promise<AlbumRow> {
  return assertAlbumBelongsToEvent(eventId, albumId);
}

export async function createEventAlbum(
  eventId: string,
  input: {
    name: string;
    slug?: string;
    description?: string | null;
    sort_order?: number;
  }
): Promise<AlbumRow> {
  const sql = getSql();
  await assertEventExists(eventId);

  const resolvedSlug = resolveAlbumSlug(input.name, input.slug);
  const sortOrder = input.sort_order ?? (await nextAlbumSortOrder(eventId));

  try {
    const rows = (await sql`
      INSERT INTO albums (
        event_id,
        name,
        slug,
        description,
        sort_order
      )
      VALUES (
        ${eventId}::uuid,
        ${input.name},
        ${resolvedSlug},
        ${input.description ?? null},
        ${sortOrder}
      )
      RETURNING *
    `) as AlbumRow[];

    return rows[0];
  } catch (err: unknown) {
    if (isUniqueViolation(err)) {
      throw new AppError(
        `An album with slug "${resolvedSlug}" already exists for this event`,
        409
      );
    }
    throw err;
  }
}

export async function updateEventAlbum(
  eventId: string,
  albumId: string,
  input: {
    name?: string;
    slug?: string;
    description?: string | null;
    sort_order?: number;
  }
): Promise<AlbumRow> {
  const sql = getSql();
  const existing = await assertAlbumBelongsToEvent(eventId, albumId);

  const nextName = input.name ?? existing.name;
  const parsedSlug = slugSchema.safeParse(input.slug ?? existing.slug);
  if (!parsedSlug.success) {
    throw new AppError(
      parsedSlug.error.issues[0]?.message ?? "Invalid album slug",
      400
    );
  }
  const nextSlug = parsedSlug.data;
  const nextDescription =
    input.description !== undefined ? input.description : existing.description;
  const nextSortOrder = input.sort_order ?? existing.sort_order;

  try {
    const rows = (await sql`
      UPDATE albums
      SET
        name = ${nextName},
        slug = ${nextSlug},
        description = ${nextDescription},
        sort_order = ${nextSortOrder}
      WHERE id = ${albumId} AND event_id = ${eventId}
      RETURNING *
    `) as AlbumRow[];

    return rows[0];
  } catch (err: unknown) {
    if (isUniqueViolation(err)) {
      throw new AppError(
        `An album with slug "${nextSlug}" already exists for this event`,
        409
      );
    }
    throw err;
  }
}

export async function deleteEventAlbum(
  eventId: string,
  albumId: string
): Promise<void> {
  const sql = getSql();
  const rows = (await sql`
    DELETE FROM albums
    WHERE id = ${albumId} AND event_id = ${eventId}
    RETURNING id
  `) as Array<{ id: string }>;

  if (!rows[0]) {
    throw new AppError("Album not found for this event", 404);
  }
}

export async function reorderEventAlbums(
  eventId: string,
  albumIds: string[]
): Promise<EventAlbumSummary[]> {
  const sql = getSql();

  const uniqueIds = [...new Set(albumIds)];
  if (uniqueIds.length !== albumIds.length) {
    throw new AppError("Album reorder list contains duplicates", 400);
  }

  await assertEventExists(eventId);

  // Fetch every album that belongs to this event (not filtered by submitted IDs)
  const existing = (await sql`
    SELECT id FROM albums
    WHERE event_id = ${eventId}
  `) as Array<{ id: string }>;

  const existingSet = new Set(existing.map((r) => r.id));

  // Reject IDs that don't belong to this event (unknown or cross-event)
  const unknownIds = uniqueIds.filter((id) => !existingSet.has(id));
  if (unknownIds.length > 0) {
    throw new AppError(
      "One or more album IDs do not belong to this event",
      400
    );
  }

  // Require that every album for the event is included exactly once
  if (uniqueIds.length !== existingSet.size) {
    throw new AppError(
      "Album reorder list must include every album for this event exactly once",
      400
    );
  }

  // Single UPDATE statement — atomic: all sort_orders change together or not at all
  await sql`
    UPDATE albums AS a
    SET sort_order = ordered.position - 1
    FROM unnest(${uniqueIds}::uuid[]) WITH ORDINALITY AS ordered(id, position)
    WHERE a.id = ordered.id AND a.event_id = ${eventId}
  `;

  return listEventAlbums(eventId);
}

async function assertPhotoBelongsToEvent(
  eventId: string,
  photoId: string
): Promise<void> {
  const sql = getSql();
  const rows = (await sql`
    SELECT id FROM photos
    WHERE id = ${photoId} AND event_id = ${eventId}
    LIMIT 1
  `) as Array<{ id: string }>;

  if (!rows[0]) {
    throw new AppError("Photograph not found for this event", 404);
  }
}

export async function assignPhotoToAlbum(params: {
  eventId: string;
  photoId: string;
  albumId: string | null;
}): Promise<PhotoRow> {
  const sql = getSql();

  await assertPhotoBelongsToEvent(params.eventId, params.photoId);
  if (params.albumId) {
    await assertAlbumBelongsToEvent(params.eventId, params.albumId);
  }

  const rows = (await sql`
    UPDATE photos
    SET album_id = ${params.albumId}::uuid
    WHERE id = ${params.photoId} AND event_id = ${params.eventId}
    RETURNING *
  `) as PhotoRow[];

  return rows[0];
}

export async function assignPhotosToAlbum(params: {
  eventId: string;
  photoIds: string[];
  albumId: string | null;
}): Promise<number> {
  const sql = getSql();
  const photoIds = [...new Set(params.photoIds)];

  if (photoIds.length === 0) {
    return 0;
  }

  await assertEventExists(params.eventId);
  if (params.albumId) {
    await assertAlbumBelongsToEvent(params.eventId, params.albumId);
  }

  const matching = (await sql`
    SELECT id FROM photos
    WHERE id = ANY(${photoIds}::uuid[])
      AND event_id = ${params.eventId}
  `) as Array<{ id: string }>;

  if (matching.length !== photoIds.length) {
    throw new AppError(
      "One or more photographs do not belong to this event",
      400
    );
  }

  const rows = (await sql`
    UPDATE photos
    SET album_id = ${params.albumId}::uuid
    WHERE id = ANY(${photoIds}::uuid[])
      AND event_id = ${params.eventId}
    RETURNING id
  `) as Array<{ id: string }>;

  return rows.length;
}
