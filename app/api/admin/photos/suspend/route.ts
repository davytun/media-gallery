import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { bulkPhotoIdsSchema } from "@/lib/validation";
import { suspendPhotos } from "@/services/photos";

export async function POST(request: NextRequest) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = bulkPhotoIdsSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid request payload",
        400
      );
    }

    const updatedCount = await suspendPhotos(parsed.data.photoIds);
    return NextResponse.json({ updatedCount });
  } catch (err) {
    return errorResponse(err);
  }
}
