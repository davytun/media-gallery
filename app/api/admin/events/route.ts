import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { createEventSchema } from "@/lib/validation";
import { createEvent, listAllEvents } from "@/services/events";

export async function GET() {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const events = await listAllEvents();
    return NextResponse.json({ events });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid event payload",
        400
      );
    }

    const event = await createEvent(parsed.data);
    return NextResponse.json({ event }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
