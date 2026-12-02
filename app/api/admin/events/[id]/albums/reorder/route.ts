import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { reorderAlbumsSchema, uuidSchema } from "@/lib/validation";
import { reorderEventAlbums } from "@/services/albums";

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
    const parsed = reorderAlbumsSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid album reorder payload",
        400
      );
    }

    const albums = await reorderEventAlbums(parsedId.data, parsed.data.albumIds);
    return NextResponse.json({ albums });
  } catch (err) {
    return errorResponse(err);
  }
}
