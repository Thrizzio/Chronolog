import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./client.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SQL_DIR = path.resolve(__dirname, "../../sql");

/**
 * Applies plain .sql migrations from apps/api/sql inside a single PostgreSQL
 * transaction per file and records applied filenames in manual_sql_migrations.
 */
async function applyManualMigrations() {
  if (!fs.existsSync(SQL_DIR)) {
    console.log("No sql directory found at", SQL_DIR);
    return;
  }

  const files = fs
    .readdirSync(SQL_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "manual_sql_migrations" (
        "filename" text PRIMARY KEY,
        "applied_at" timestamp with time zone NOT NULL DEFAULT now()
      );
    `);

    for (const filename of files) {
      const existing = await client.query(
        `SELECT 1 FROM "manual_sql_migrations" WHERE "filename" = $1`,
        [filename]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        console.log(`Skipping already-applied migration: ${filename}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(SQL_DIR, filename), "utf8");
      console.log(`Applying manual SQL migration: ${filename}...`);

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "manual_sql_migrations" ("filename") VALUES ($1) ON CONFLICT DO NOTHING`,
          [filename]
        );
        await client.query("COMMIT");
        console.log(`✓ Applied ${filename}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    const constraints = await client.query(`
      SELECT conname, conrelid::regclass::text AS table_name
      FROM pg_constraint
      WHERE conname IN ('time_blocks_chronological_check', 'activity_allocations_percentage_range_check')
      ORDER BY conname;
    `);
    console.log("Verified constraints in PostgreSQL:", constraints.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

applyManualMigrations().catch((err) => {
  console.error("Manual migration failed:", err);
  process.exit(1);
});
