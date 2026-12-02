import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { updateAlbumSchema, uuidSchema } from "@/lib/validation";
import {
  deleteEventAlbum,
  getEventAlbum,
  updateEventAlbum,
} from "@/services/albums";

async function parseParams(params: Promise<{ id: string; albumId: string }>) {
  const { id, albumId } = await params;
  const parsedEventId = uuidSchema.safeParse(id);
  const parsedAlbumId = uuidSchema.safeParse(albumId);

  if (!parsedEventId.success) {
    throw new AppError("Invalid event ID", 400);
  }
  if (!parsedAlbumId.success) {
    throw new AppError("Invalid album ID", 400);
  }

  return { eventId: parsedEventId.data, albumId: parsedAlbumId.data };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; albumId: string }> }
) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const { eventId, albumId } = await parseParams(params);
    const album = await getEventAlbum(eventId, albumId);
    return NextResponse.json({ album });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; albumId: string }> }
) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const { eventId, albumId } = await parseParams(params);
    const body = await request.json().catch(() => null);
    const parsed = updateAlbumSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid album update payload",
        400
      );
    }

    const album = await updateEventAlbum(eventId, albumId, parsed.data);
    return NextResponse.json({ album });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; albumId: string }> }
) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const { eventId, albumId } = await parseParams(params);
    await deleteEventAlbum(eventId, albumId);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return errorResponse(err);
  }
}
