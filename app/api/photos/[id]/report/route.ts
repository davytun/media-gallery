import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { reportPhotoSchema, uuidSchema } from "@/lib/validation";
import { reportPhoto } from "@/services/photos";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new AppError("Invalid photograph ID", 400);
    }

    const body = await request.json().catch(() => null);
    const parsedBody = reportPhotoSchema.safeParse(body);
    if (!parsedBody.success) {
      throw new AppError(
        parsedBody.error.issues[0]?.message ?? "Invalid report payload",
        400
      );
    }

    await reportPhoto({
      photoId: parsedId.data,
      reason: parsedBody.data.reason,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
