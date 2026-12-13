import { readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run migrations");
}

const pool = new Pool({ connectionString: databaseUrl, max: 1 });

try {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  const version = "001_accounts_and_quota";
  const existing = await pool.query(
    "SELECT 1 FROM schema_migrations WHERE version = $1",
    [version],
  );
  if (existing.rowCount === 0) {
    const sql = await readFile(
      path.resolve(process.cwd(), "migrations/001_accounts_and_quota.sql"),
      "utf8",
    );
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version) VALUES ($1)",
        [version],
      );
      await client.query("COMMIT");
      process.stdout.write(`Applied migration ${version}\n`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } else {
    process.stdout.write(`Migration ${version} already applied\n`);
  }
} finally {
  await pool.end();
}
