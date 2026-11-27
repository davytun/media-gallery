import { connection, NextResponse } from "next/server";
import { checkDatabaseConnection } from "@/lib/db";
import { checkSharpAvailable } from "@/lib/image-processing";
import { checkR2Connection } from "@/lib/r2";

export async function GET() {
  await connection();
  const sharpStatus = await checkSharpAvailable();

  const dbStatus = process.env.DATABASE_URL
    ? await checkDatabaseConnection()
    : { ok: false, error: "DATABASE_URL not configured" };

  const r2Configured =
    Boolean(process.env.R2_ACCOUNT_ID) &&
    Boolean(process.env.R2_ACCESS_KEY_ID) &&
    Boolean(process.env.R2_SECRET_ACCESS_KEY) &&
    Boolean(process.env.R2_BUCKET_NAME);

  const r2Status = r2Configured
    ? await checkR2Connection()
    : { ok: false, error: "R2 environment variables not configured" };

  const clerkConfigured =
    Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) &&
    Boolean(process.env.CLERK_SECRET_KEY);

  const allOk =
    sharpStatus.ok && dbStatus.ok && r2Status.ok && clerkConfigured;

  return NextResponse.json(
    {
      status: allOk ? "ok" : "degraded",
      services: {
        sharp: sharpStatus,
        database: dbStatus,
        r2: r2Status,
        clerk: { ok: clerkConfigured },
      },
    },
    { status: allOk ? 200 : 503 }
  );
}
