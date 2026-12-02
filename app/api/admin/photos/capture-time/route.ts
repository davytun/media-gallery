import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { updatePhotoCaptureTimeSchema, uuidSchema } from "@/lib/validation";
import { setPhotosCaptureTime } from "@/services/photos";

export async function PATCH(request: NextRequest) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = updatePhotoCaptureTimeSchema
      .extend({ eventId: uuidSchema })
      .safeParse(body);

    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid capture-time payload",
        400
      );
    }

    const updatedCount = await setPhotosCaptureTime({
      eventId: parsed.data.eventId,
      photoIds: parsed.data.photoIds,
      capturedAt: parsed.data.capturedAt,
    });

    return NextResponse.json({ updatedCount });
  } catch (err) {
    return errorResponse(err);
  }
}
