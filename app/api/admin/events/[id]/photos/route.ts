import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { photoStatusSchema, UPLOAD_LIMITS, uuidSchema } from "@/lib/validation";
import { getAdminEventPhotos } from "@/services/photos";

export async function GET(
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

    const { searchParams } = new URL(request.url);
    const rawStatus = searchParams.get("status");
    const parsedStatus = rawStatus
      ? photoStatusSchema.safeParse(rawStatus)
      : null;

    if (parsedStatus && !parsedStatus.success) {
      throw new AppError("Invalid photo status filter", 400);
    }

    const cursor = searchParams.get("cursor");
    const rawLimit = searchParams.get("limit");
    const limit = rawLimit
      ? Number.parseInt(rawLimit, 10)
      : UPLOAD_LIMITS.GALLERY_PAGE_SIZE;

    if (Number.isNaN(limit) || limit < 1) {
      throw new AppError("Invalid limit parameter", 400);
    }

    const result = await getAdminEventPhotos({
      eventId: parsedId.data,
      status: parsedStatus?.data ?? null,
      cursor,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
