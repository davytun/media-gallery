import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { AppError, errorResponse } from "@/lib/errors";
import { initUploadsSchema, slugSchema } from "@/lib/validation";
import { initializeUploads } from "@/services/uploads";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const parsedSlug = slugSchema.safeParse(slug);
    if (!parsedSlug.success) {
      throw new AppError("Invalid event slug", 400);
    }

    const body = await request.json().catch(() => null);
    const parsedBody = initUploadsSchema.safeParse(body);
    if (!parsedBody.success) {
      throw new AppError(
        parsedBody.error.issues[0]?.message ?? "Invalid upload request",
        400
      );
    }

    const { userId, isAdmin } = await getAdminSession();
    const uploads = await initializeUploads({
      slug: parsedSlug.data,
      files: parsedBody.data.files,
      consent: parsedBody.data.consent,
      isAdmin,
      userId,
    });

    return NextResponse.json({ uploads }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
