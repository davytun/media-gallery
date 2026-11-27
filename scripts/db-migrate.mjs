import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "@neondatabase/serverless";

if (existsSync(resolve(process.cwd(), ".env.local"))) {
  process.loadEnvFile(".env.local");
} else if (existsSync(resolve(process.cwd(), ".env"))) {
  process.loadEnvFile(".env");
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set. Add it to .env.local or your environment.");
  process.exit(1);
}

const schemaSql = readFileSync(resolve(process.cwd(), "db/schema.sql"), "utf8");
const pool = new Pool({ connectionString: databaseUrl });

try {
  await pool.query(schemaSql);
  console.log("Database schema applied successfully.");
} finally {
  await pool.end();
}
