import { connection, NextResponse } from "next/server";
import { errorResponse } from "@/lib/errors";
import { listPublishedEvents } from "@/services/events";

export async function GET() {
  await connection();
  try {
    const events = await listPublishedEvents();
    return NextResponse.json({ events });
  } catch (err) {
    return errorResponse(err);
  }
}
