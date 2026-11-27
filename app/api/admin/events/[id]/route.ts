import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { updateEventSchema, uuidSchema } from "@/lib/validation";
import { updateEvent } from "@/services/events";

export async function PATCH(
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
    const parsedBody = updateEventSchema.safeParse(body);
    if (!parsedBody.success) {
      throw new AppError(
        parsedBody.error.issues[0]?.message ?? "Invalid update payload",
        400
      );
    }

    const event = await updateEvent(parsedId.data, parsedBody.data);
    return NextResponse.json({ event });
  } catch (err) {
    return errorResponse(err);
  }
}
