import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { getAdminPhotoDownloadUrls } from "@/services/photos";
import { bulkPhotoIdsSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = bulkPhotoIdsSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid request body",
        400
      );
    }

    const files = await getAdminPhotoDownloadUrls(parsed.data.photoIds);
    return NextResponse.json({ files });
  } catch (err) {
    return errorResponse(err);
  }
}
