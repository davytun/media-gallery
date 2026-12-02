import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { assignPhotoAlbumSchema, uuidSchema } from "@/lib/validation";
import { assignPhotosToAlbum } from "@/services/albums";

export async function POST(request: NextRequest) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = assignPhotoAlbumSchema
      .extend({ eventId: uuidSchema })
      .safeParse(body);

    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid album assignment payload",
        400
      );
    }

    const updatedCount = await assignPhotosToAlbum({
      eventId: parsed.data.eventId,
      photoIds: parsed.data.photoIds,
      albumId: parsed.data.albumId,
    });

    return NextResponse.json({ updatedCount });
  } catch (err) {
    return errorResponse(err);
  }
}
