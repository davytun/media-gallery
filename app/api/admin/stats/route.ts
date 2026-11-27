import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { getAdminStats } from "@/services/photos";

export async function GET() {
  const authResult = await requireAdminApi();
  if (authResult.error) return authResult.error;

  try {
    const stats = await getAdminStats();
    return NextResponse.json({ stats });
  } catch (err) {
    return errorResponse(err);
  }
}
