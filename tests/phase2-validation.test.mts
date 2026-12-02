import { describe, it } from "node:test";
import assert from "node:assert/strict";

const {
  assignPhotoAlbumSchema,
  createAlbumSchema,
  manualCaptureTimeSchema,
  reorderAlbumsSchema,
  updateAlbumSchema,
  updatePhotoCaptureTimeSchema,
} = await import("@/lib/validation");

const UUID = "6f1d9b0a-2c3e-4f5a-8b7c-9d0e1f2a3b4c";
const OTHER_UUID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

describe("Phase 2 album and capture-time validation", () => {
  it("validates album create and update payloads", () => {
    const created = createAlbumSchema.parse({
      name: "  Sunday Service  ",
      slug: "sunday-service",
    });
    assert.equal(created.name, "Sunday Service");
    assert.equal(created.slug, "sunday-service");

    assert.equal(createAlbumSchema.safeParse({ name: "A" }).success, false);
    assert.equal(
      createAlbumSchema.safeParse({ name: "Valid", slug: "Not A Slug!" })
        .success,
      false
    );
    assert.equal(
      createAlbumSchema.safeParse({ name: "Valid", slug: "Uppercase" }).success,
      false
    );

    assert.deepEqual(updateAlbumSchema.parse({ name: "Renamed" }), {
      name: "Renamed",
    });
    assert.equal(updateAlbumSchema.safeParse({}).success, false);
  });

  it("validates album reorder and photo assignment payloads", () => {
    assert.deepEqual(
      reorderAlbumsSchema.parse({ albumIds: [UUID, OTHER_UUID] }).albumIds,
      [UUID, OTHER_UUID]
    );
    assert.equal(reorderAlbumsSchema.safeParse({ albumIds: [] }).success, false);
    assert.equal(
      reorderAlbumsSchema.safeParse({ albumIds: ["not-a-uuid"] }).success,
      false
    );

    assert.deepEqual(assignPhotoAlbumSchema.parse({ photoIds: [UUID], albumId: null }), {
      photoIds: [UUID],
      albumId: null,
    });
    assert.equal(
      assignPhotoAlbumSchema.safeParse({ photoIds: [UUID] }).success,
      false
    );
    assert.equal(
      assignPhotoAlbumSchema.safeParse({ photoIds: [], albumId: null }).success,
      false
    );

    const tooMany = Array.from({ length: 101 }, (_, index) =>
      index === 0
        ? UUID
        : `${String(index).padStart(8, "0")}-1111-4111-8111-111111111111`
    );
    assert.equal(
      assignPhotoAlbumSchema.safeParse({ photoIds: tooMany, albumId: UUID })
        .success,
      false
    );
  });

  it("normalizes wall-clock capture times without shifting the date", () => {
    assert.equal(
      manualCaptureTimeSchema.parse("2026-07-04T09:15"),
      "2026-07-04T09:15:00"
    );
    assert.equal(
      manualCaptureTimeSchema.parse("2026-07-04T23:59:59"),
      "2026-07-04T23:59:59"
    );
    assert.equal(manualCaptureTimeSchema.parse("2026-07-04"), "2026-07-04T00:00:00");
    assert.equal(manualCaptureTimeSchema.parse("2026-07-04T09:15:30"), "2026-07-04T09:15:30");

    assert.equal(manualCaptureTimeSchema.safeParse("2026-02-30T10:00").success, false);
    assert.equal(manualCaptureTimeSchema.safeParse("2026-07-04T25:00").success, false);
    assert.equal(manualCaptureTimeSchema.safeParse("not-a-date").success, false);

    const update = updatePhotoCaptureTimeSchema.parse({
      photoIds: [UUID],
      capturedAt: "2026-07-04T09:15",
    });
    assert.equal(update.capturedAt, "2026-07-04T09:15:00");

    assert.deepEqual(
      updatePhotoCaptureTimeSchema.parse({ photoIds: [UUID], capturedAt: null }),
      { photoIds: [UUID], capturedAt: null }
    );
  });
});
