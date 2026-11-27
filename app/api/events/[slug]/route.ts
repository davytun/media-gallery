import { NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { slugSchema } from "@/lib/validation";
import { getPublishedEventBySlug } from "@/services/events";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const parsedSlug = slugSchema.safeParse(slug);
    if (!parsedSlug.success) {
      throw new AppError("Invalid event slug", 400);
    }

    const event = await getPublishedEventBySlug(parsedSlug.data);
    return NextResponse.json({ event });
  } catch (err) {
    return errorResponse(err);
  }
}
