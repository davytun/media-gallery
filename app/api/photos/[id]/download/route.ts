import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation";
import { getApprovedPhotoDownloadUrl } from "@/services/photos";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      throw new AppError("Invalid photograph ID", 400);
    }

    const { downloadUrl, filename } = await getApprovedPhotoDownloadUrl(
      parsedId.data
    );

    if (new URL(request.url).searchParams.get("format") === "json") {
      return NextResponse.json({ downloadUrl, filename });
    }

    return NextResponse.redirect(downloadUrl, {
      status: 302,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
