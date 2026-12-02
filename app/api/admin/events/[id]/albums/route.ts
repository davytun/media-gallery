import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { createAlbumSchema, uuidSchema } from "@/lib/validation";
import { createEventAlbum, listEventAlbums } from "@/services/albums";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new AppError("Invalid event ID", 400);
    }

    const albums = await listEventAlbums(parsedId.data);
    return NextResponse.json({ albums });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new AppError("Invalid event ID", 400);
    }

    const body = await request.json().catch(() => null);
    const parsed = createAlbumSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid album payload",
        400
      );
    }

    const album = await createEventAlbum(parsedId.data, parsed.data);
    return NextResponse.json({ album }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
