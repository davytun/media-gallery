import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation";
import { completeUpload } from "@/services/uploads";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new AppError("Invalid photograph ID", 400);
    }

    const { userId, isAdmin } = await getAdminSession();
    const result = await completeUpload({
      photoId: parsedId.data,
      isAdmin,
      userId,
    });

    return NextResponse.json({
      photo: {
        id: result.photo.id,
        status: result.photo.status,
        width: result.photo.width,
        height: result.photo.height,
      },
      alreadyCompleted: result.alreadyCompleted,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
