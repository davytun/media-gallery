import { existsSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const skip = !process.env.DATABASE_URL;

if (!process.env.R2_ACCOUNT_ID) process.env.R2_ACCOUNT_ID = "test-account";
if (!process.env.R2_ACCESS_KEY_ID) process.env.R2_ACCESS_KEY_ID = "test-key";
if (!process.env.R2_SECRET_ACCESS_KEY) {
  process.env.R2_SECRET_ACCESS_KEY = "test-secret";
}
if (!process.env.R2_BUCKET_NAME) process.env.R2_BUCKET_NAME = "test-bucket";

const { getSql } = await import("@/lib/db");
const {
  assignPhotoToAlbum,
  assignPhotosToAlbum,
  createEventAlbum,
  deleteEventAlbum,
  listEventAlbums,
  reorderEventAlbums,
  updateEventAlbum,
} = await import("@/services/albums");
const { getApprovedEventPhotos, setPhotosCaptureTime } = await import(
  "@/services/photos"
);
const {
  publicPhotoFilterSchema,
  updatePhotoCaptureTimeSchema,
} = await import("@/lib/validation");

const sql = skip
  ? (null as unknown as ReturnType<typeof getSql>)
  : getSql();
const suffix = `${Date.now().toString(36)}-${Math.random()
  .toString(36)
  .slice(2, 7)}`;
const createdEventIds: string[] = [];

interface TestEvent {
  id: string;
  slug: string;
}

interface TestPhotoParams {
  eventId: string;
  filename: string;
  status?: string;
  albumId?: string | null;
  capturedAt?: string | null;
  captureTimeSource?: string;
}

interface TestPhoto {
  id: string;
  album_id: string | null;
  captured_at: string | null;
  capture_time_source: string;
}

async function createEvent(label: string): Promise<TestEvent> {
  const [row] = await sql`
    INSERT INTO events (name, slug, event_date, status)
    VALUES (
      ${`Phase 2 ${label} ${suffix}`},
      ${`phase2-${label}-${suffix}`},
      CURRENT_DATE,
      'published'
    )
    RETURNING id, slug
  `;
  createdEventIds.push(row.id);
  return row as TestEvent;
}

async function createPhoto(params: TestPhotoParams): Promise<TestPhoto> {
  const [row] = await sql`
    INSERT INTO photos (
      event_id,
      original_filename,
      mime_type,
      file_size,
      width,
      height,
      status,
      thumbnail_key,
      preview_key,
      high_quality_key,
      album_id,
      captured_at,
      capture_time_source,
      approved_at
    )
    VALUES (
      ${params.eventId}::uuid,
      ${params.filename},
      'image/jpeg',
      1,
      100,
      100,
      ${params.status ?? "approved"},
      ${`phase2-test/${params.filename}-thumb`},
      ${`phase2-test/${params.filename}-preview`},
      ${`phase2-test/${params.filename}-high`},
      ${params.albumId ?? null}::uuid,
      ${params.capturedAt ?? null}::timestamp,
      ${params.captureTimeSource ?? "unknown"},
      NOW()
    )
    RETURNING *
  `;
  return row as TestPhoto;
}

function ids(items: Array<{ id: string }>) {
  return items.map((item) => item.id).sort();
}

describe("Phase 2 album and capture-time domain", { skip }, () => {
  let eventA: TestEvent;
  let eventB: TestEvent;

  before(async () => {
    eventA = await createEvent("a");
    eventB = await createEvent("b");
  });

  after(async () => {
    if (createdEventIds.length > 0) {
      await sql`
        DELETE FROM events
        WHERE id = ANY(${createdEventIds}::uuid[])
      `.catch((err) => {
        console.error("Phase 2 test cleanup failed:", err);
      });
    }
  });

  it("creates, updates, reorders, and deletes albums", async () => {
    const alpha = await createEventAlbum(eventA.id, { name: "Alpha" });
    const beta = await createEventAlbum(eventA.id, { name: "Beta" });
    const gamma = await createEventAlbum(eventA.id, { name: "Gamma" });

    assert.equal(alpha.slug, "alpha");
    assert.equal(alpha.event_id, eventA.id);

    let albums = await listEventAlbums(eventA.id);
    assert.deepEqual(
      albums.map((album) => album.name),
      ["Alpha", "Beta", "Gamma"]
    );

    const updated = await updateEventAlbum(eventA.id, alpha.id, {
      name: "Alpha Updated",
      slug: "alpha-updated",
      description: "Updated description",
    });
    assert.equal(updated.name, "Alpha Updated");
    assert.equal(updated.slug, "alpha-updated");

    albums = await reorderEventAlbums(eventA.id, [
      gamma.id,
      alpha.id,
      beta.id,
    ]);
    assert.deepEqual(
      albums.map((album) => album.name),
      ["Gamma", "Alpha Updated", "Beta"]
    );
    assert.deepEqual(
      albums.map((album) => album.sort_order),
      [0, 1, 2]
    );

    await assert.rejects(
      () => createEventAlbum(eventA.id, { name: "Alpha Updated" }),
      (err: unknown) => (err as { status?: number }).status === 409
    );

    const photo = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-delete.jpg`,
      albumId: gamma.id,
    });
    await deleteEventAlbum(eventA.id, gamma.id);

    const remaining = await sql`
      SELECT album_id FROM photos WHERE id = ${photo.id}
    `;
    assert.equal(remaining[0].album_id, null);

    albums = await listEventAlbums(eventA.id);
    assert.equal(albums.length, 2);
  });

  it("assigns and unassigns photos with accurate album counts", async () => {
    const albumA = await createEventAlbum(eventA.id, { name: "Service" });
    const albumB = await createEventAlbum(eventA.id, { name: "Fellowship" });

    const published = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-published.jpg`,
    });
    const second = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-second.jpg`,
    });

    const assigned = await assignPhotosToAlbum({
      eventId: eventA.id,
      photoIds: [published.id, second.id],
      albumId: albumA.id,
    });
    assert.equal(assigned, 2);

    let albums = await listEventAlbums(eventA.id);
    const service = albums.find((album) => album.id === albumA.id);
    assert.equal(service?.total_photo_count, 2);
    assert.equal(service?.approved_photo_count, 2);

    await assignPhotoToAlbum({
      eventId: eventA.id,
      photoId: second.id,
      albumId: albumB.id,
    });

    albums = await listEventAlbums(eventA.id);
    assert.equal(
      albums.find((album) => album.id === albumA.id)?.total_photo_count,
      1
    );
    assert.equal(
      albums.find((album) => album.id === albumB.id)?.total_photo_count,
      1
    );

    const cleared = await assignPhotosToAlbum({
      eventId: eventA.id,
      photoIds: [published.id, second.id],
      albumId: null,
    });
    assert.equal(cleared, 2);

    albums = await listEventAlbums(eventA.id);
    assert.equal(
      albums.find((album) => album.id === albumA.id)?.total_photo_count,
      0
    );
    assert.equal(
      albums.find((album) => album.id === albumB.id)?.total_photo_count,
      0
    );
  });

  it("rejects cross-event album assignment in the service and database", async () => {
    const albumA = await createEventAlbum(eventA.id, { name: "Cross A" });
    const albumB = await createEventAlbum(eventB.id, { name: "Cross B" });
    const photoA = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-cross.jpg`,
    });

    await assert.rejects(
      () =>
        assignPhotoToAlbum({
          eventId: eventA.id,
          photoId: photoA.id,
          albumId: albumB.id,
        }),
      (err: unknown) => (err as { status?: number }).status === 404
    );

    await assert.rejects(
      () =>
        assignPhotosToAlbum({
          eventId: eventA.id,
          photoIds: [photoA.id],
          albumId: null,
        }).then(() =>
          assignPhotosToAlbum({
            eventId: eventB.id,
            photoIds: [photoA.id],
            albumId: albumB.id,
          })
        ),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    await assert.rejects(
      () => sql`
        UPDATE photos
        SET album_id = ${albumB.id}::uuid
        WHERE id = ${photoA.id}
      `,
      (err: unknown) => (err as { code?: string }).code === "23514"
    );

    await deleteEventAlbum(eventA.id, albumA.id);
  });

  it("sets and clears manual capture time without fabricating a value", async () => {
    const photo = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-capture.jpg`,
    });
    assert.equal(photo.captured_at, null);
    assert.equal(photo.capture_time_source, "unknown");

    const updated = await setPhotosCaptureTime({
      eventId: eventA.id,
      photoIds: [photo.id],
      capturedAt: "2026-07-04T09:15:00",
    });
    assert.equal(updated, 1);

    let rows = await sql`
      SELECT
        captured_at::text AS captured_at,
        capture_time_source
      FROM photos
      WHERE id = ${photo.id}
    `;
    assert.equal(rows[0].captured_at, "2026-07-04 09:15:00");
    assert.equal(rows[0].capture_time_source, "manual");

    await setPhotosCaptureTime({
      eventId: eventA.id,
      photoIds: [photo.id],
      capturedAt: null,
    });

    rows = await sql`
      SELECT
        captured_at::text AS captured_at,
        capture_time_source
      FROM photos
      WHERE id = ${photo.id}
    `;
    assert.equal(rows[0].captured_at, null);
    assert.equal(rows[0].capture_time_source, "unknown");

    await assert.rejects(
      () =>
        setPhotosCaptureTime({
          eventId: eventB.id,
          photoIds: [photo.id],
          capturedAt: "2026-01-01T00:00:00",
        }),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    await assert.rejects(
      () =>
        setPhotosCaptureTime({
          eventId: eventA.id,
          photoIds: [photo.id],
          capturedAt: "2026-02-30T10:00:00",
        }),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    const parsed = updatePhotoCaptureTimeSchema.parse({
      photoIds: [photo.id],
      capturedAt: "2026-07-04T09:15",
    });
    assert.equal(parsed.capturedAt, "2026-07-04T09:15:00");

    assert.equal(
      updatePhotoCaptureTimeSchema.safeParse({
        photoIds: [photo.id],
        capturedAt: "not-a-date",
      }).success,
      false
    );
  });

  it("rejects duplicate IDs in album reorder list", async () => {
    const a1 = await createEventAlbum(eventA.id, { name: "Dup A" });
    const a2 = await createEventAlbum(eventA.id, { name: "Dup B" });

    await assert.rejects(
      () => reorderEventAlbums(eventA.id, [a1.id, a1.id, a2.id]),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    // Clean up so other tests are not affected
    await deleteEventAlbum(eventA.id, a1.id);
    await deleteEventAlbum(eventA.id, a2.id);
  });

  it("rejects incomplete reorder list (missing album IDs)", async () => {
    const b1 = await createEventAlbum(eventB.id, { name: "Inc A" });
    const b2 = await createEventAlbum(eventB.id, { name: "Inc B" });

    // Submit only one of the two albums
    await assert.rejects(
      () => reorderEventAlbums(eventB.id, [b1.id]),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    await deleteEventAlbum(eventB.id, b1.id);
    await deleteEventAlbum(eventB.id, b2.id);
  });

  it("rejects unknown or cross-event IDs in album reorder list", async () => {
    const c1 = await createEventAlbum(eventA.id, { name: "Cross Src" });
    const d1 = await createEventAlbum(eventB.id, { name: "Cross Dst" });

    // Submit an album that belongs to eventB instead of eventA
    await assert.rejects(
      () => reorderEventAlbums(eventA.id, [d1.id]),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    // Submit a well-formed UUID that doesn't exist at all
    const fakeId = "00000000-0000-0000-0000-000000000000";
    await assert.rejects(
      () => reorderEventAlbums(eventA.id, [fakeId]),
      (err: unknown) => (err as { status?: number }).status === 400
    );

    await deleteEventAlbum(eventA.id, c1.id);
    await deleteEventAlbum(eventB.id, d1.id);
  });

  it("accepts a complete reorder of all event albums and returns correct sort_order", async () => {
    // Use a dedicated fresh event so leftover albums from earlier tests don't interfere
    const eventC = await createEvent("reorder");

    const e1 = await createEventAlbum(eventC.id, { name: "Order X" });
    const e2 = await createEventAlbum(eventC.id, { name: "Order Y" });
    const e3 = await createEventAlbum(eventC.id, { name: "Order Z" });

    const reordered = await reorderEventAlbums(eventC.id, [e3.id, e1.id, e2.id]);

    assert.deepEqual(
      reordered.map((a) => a.id),
      [e3.id, e1.id, e2.id]
    );
    assert.deepEqual(
      reordered.map((a) => a.sort_order),
      [0, 1, 2]
    );
  });

  it("keeps public filters and count queries consistent with manual data", async () => {
    const album = await createEventAlbum(eventA.id, { name: "Filter Test" });
    const first = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-filter-1.jpg`,
      albumId: album.id,
      capturedAt: "2026-08-01T10:00:00",
      captureTimeSource: "manual",
    });
    const second = await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-filter-2.jpg`,
      albumId: album.id,
      capturedAt: "2026-08-02T10:00:00",
      captureTimeSource: "manual",
    });
    await createPhoto({
      eventId: eventA.id,
      filename: `${suffix}-filter-3.jpg`,
      capturedAt: null,
      captureTimeSource: "unknown",
    });

    const filtered = publicPhotoFilterSchema.parse({
      album: album.slug,
      capturedFrom: "2026-08-01",
      capturedTo: "2026-08-01",
    });

    const result = await getApprovedEventPhotos({
      slug: eventA.slug,
      ...filtered,
      limit: 50,
    });

    assert.deepEqual(ids(result.items), ids([first]));
    assert.ok(result.items[0].captured_at?.startsWith("2026-08-01T10:00:00"));

    const secondOnly = await getApprovedEventPhotos({
      slug: eventA.slug,
      album: album.slug,
      capturedFrom: "2026-08-02T00:00:00",
      limit: 50,
    });
    assert.deepEqual(ids(secondOnly.items), ids([second]));

    const all = await listEventAlbums(eventA.id);
    assert.equal(
      all.find((item) => item.id === album.id)?.approved_photo_count,
      2
    );
  });

  it("album filter paginates without leaking photos from other albums", async () => {
    const eventF = await createEvent("filter-pagination");
    const albumX = await createEventAlbum(eventF.id, { name: "Album X" });
    const albumY = await createEventAlbum(eventF.id, { name: "Album Y" });

    // 3 photos in X, 2 photos in Y
    for (let i = 0; i < 3; i++) {
      await createPhoto({
        eventId: eventF.id,
        filename: `${suffix}-px-${i}.jpg`,
        albumId: albumX.id,
      });
    }
    for (let i = 0; i < 2; i++) {
      await createPhoto({
        eventId: eventF.id,
        filename: `${suffix}-py-${i}.jpg`,
        albumId: albumY.id,
      });
    }

    // Page 1: limit 2, album X
    const page1 = await getApprovedEventPhotos({
      slug: eventF.slug,
      album: albumX.slug,
      limit: 2,
    });
    assert.equal(page1.items.length, 2);
    assert.ok(page1.nextCursor, "page1 should have a cursor");
    assert.ok(page1.items.every((p) => p.album_id === albumX.id));

    // Page 2: use cursor from page 1 with same filter
    const page2 = await getApprovedEventPhotos({
      slug: eventF.slug,
      album: albumX.slug,
      cursor: page1.nextCursor,
      limit: 2,
    });
    assert.equal(page2.items.length, 1, "only 1 photo remains in album X");
    assert.equal(page2.nextCursor, null);
    assert.ok(page2.items.every((p) => p.album_id === albumX.id));

    // All returned IDs are unique across pages
    const allIds = [...page1.items, ...page2.items].map((p) => p.id);
    assert.equal(new Set(allIds).size, 3);
  });

  it("date range filter paginates and respects cursor", async () => {
    const eventG = await createEvent("date-pagination");
    const album = await createEventAlbum(eventG.id, { name: "Dated" });

    // 3 photos with dates inside range, 1 outside
    const inRange = [
      "2026-09-01T08:00:00",
      "2026-09-02T08:00:00",
      "2026-09-03T08:00:00",
    ];
    for (let i = 0; i < 3; i++) {
      await createPhoto({
        eventId: eventG.id,
        filename: `${suffix}-dr-${i}.jpg`,
        albumId: album.id,
        capturedAt: inRange[i],
        captureTimeSource: "manual",
      });
    }
    await createPhoto({
      eventId: eventG.id,
      filename: `${suffix}-dr-out.jpg`,
      albumId: album.id,
      capturedAt: "2026-10-10T08:00:00",
      captureTimeSource: "manual",
    });

    // Page 1: limit 2, date filter Sep
    const page1 = await getApprovedEventPhotos({
      slug: eventG.slug,
      capturedFrom: "2026-09-01",
      capturedTo: "2026-09-30",
      limit: 2,
    });
    assert.equal(page1.items.length, 2);
    assert.ok(page1.nextCursor);
    assert.ok(
      page1.items.every((p) => {
        const d = p.captured_at ?? "";
        return d >= "2026-09-01" && d <= "2026-09-30T23:59:59";
      })
    );

    // Page 2: same filter, use cursor
    const page2 = await getApprovedEventPhotos({
      slug: eventG.slug,
      capturedFrom: "2026-09-01",
      capturedTo: "2026-09-30",
      cursor: page1.nextCursor,
      limit: 2,
    });
    assert.equal(page2.items.length, 1);
    assert.equal(page2.nextCursor, null);
    assert.ok(
      page2.items.every((p) => {
        const d = p.captured_at ?? "";
        return d >= "2026-09-01" && d <= "2026-09-30T23:59:59";
      })
    );

    const allIds = [...page1.items, ...page2.items].map((p) => p.id);
    assert.equal(new Set(allIds).size, 3);
  });

  it("combined album and date filter returns correct subset", async () => {
    const eventH = await createEvent("combined-filter");
    const albumC = await createEventAlbum(eventH.id, { name: "Combined" });
    const albumD = await createEventAlbum(eventH.id, { name: "Other" });

    // 2 photos in albumC with dates in range
    const p1 = await createPhoto({
      eventId: eventH.id,
      filename: `${suffix}-cf-1.jpg`,
      albumId: albumC.id,
      capturedAt: "2026-11-05T10:00:00",
      captureTimeSource: "manual",
    });
    const p2 = await createPhoto({
      eventId: eventH.id,
      filename: `${suffix}-cf-2.jpg`,
      albumId: albumC.id,
      capturedAt: "2026-11-06T10:00:00",
      captureTimeSource: "manual",
    });
    // albumC photo outside range — should not appear
    await createPhoto({
      eventId: eventH.id,
      filename: `${suffix}-cf-out.jpg`,
      albumId: albumC.id,
      capturedAt: "2026-12-01T10:00:00",
      captureTimeSource: "manual",
    });
    // albumD photo in range — should not appear (wrong album)
    await createPhoto({
      eventId: eventH.id,
      filename: `${suffix}-cf-other.jpg`,
      albumId: albumD.id,
      capturedAt: "2026-11-05T10:00:00",
      captureTimeSource: "manual",
    });

    const result = await getApprovedEventPhotos({
      slug: eventH.slug,
      album: albumC.slug,
      capturedFrom: "2026-11-01",
      capturedTo: "2026-11-30",
      limit: 50,
    });

    assert.deepEqual(ids(result.items), ids([p1, p2]));
    assert.equal(result.nextCursor, null);
  });
});
