import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { reportPhotoSchema, uuidSchema } from "@/lib/validation";
import { reportPhoto } from "@/services/photos";

// Simple in-process rate limit: at most 10 reports per IP per 60 seconds.
// In serverless environments each instance is isolated; this guards within
// a single warm instance and is a best-effort defence, not a hard guarantee.
const reportBucket = new Map<string, { count: number; resetAt: number }>();
const REPORT_LIMIT = 10;
const REPORT_WINDOW_MS = 60_000;

function checkReportRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = reportBucket.get(ip);
  if (!entry || now >= entry.resetAt) {
    reportBucket.set(ip, { count: 1, resetAt: now + REPORT_WINDOW_MS });
    return true;
  }
  if (entry.count >= REPORT_LIMIT) return false;
  entry.count += 1;
  return true;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";

    if (!checkReportRateLimit(ip)) {
      throw new AppError("Too many reports. Please try again later.", 429);
    }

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
