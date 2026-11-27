import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { slugSchema, UPLOAD_LIMITS } from "@/lib/validation";
import { getApprovedEventPhotos } from "@/services/photos";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const parsedSlug = slugSchema.safeParse(slug);
    if (!parsedSlug.success) {
      throw new AppError("Invalid event slug", 400);
    }

    const { searchParams } = new URL(request.url);
    const cursor = searchParams.get("cursor");
    const rawLimit = searchParams.get("limit");
    const limit = rawLimit
      ? Number.parseInt(rawLimit, 10)
      : UPLOAD_LIMITS.GALLERY_PAGE_SIZE;

    if (Number.isNaN(limit) || limit < 1) {
      throw new AppError("Invalid limit parameter", 400);
    }

    const result = await getApprovedEventPhotos({
      slug: parsedSlug.data,
      cursor,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
