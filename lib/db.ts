import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { getDatabaseEnv } from "@/lib/env";

let cachedSql: NeonQueryFunction<false, false> | null = null;

export function getSql(): NeonQueryFunction<false, false> {
  if (!cachedSql) {
    const { DATABASE_URL } = getDatabaseEnv();
    cachedSql = neon(DATABASE_URL);
  }
  return cachedSql;
}

export async function checkDatabaseConnection(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const sql = getSql();
    await sql`SELECT 1 AS ok`;
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unknown database error",
    };
  }
}
