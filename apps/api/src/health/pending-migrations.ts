import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { prisma } from '@revn/db';

// Same depth from src/health and dist/health.
const MIGRATIONS_DIR = resolve(__dirname, '../../../../packages/db/prisma/migrations');

async function bundledMigrations(): Promise<string[]> {
  const entries = await readdir(MIGRATIONS_DIR, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

/**
 * Migrations this build ships with that the database has not finished.
 * start.sh migrates in the background, so the API can be up before its
 * schema is, or stay up for good after a migration fails.
 */
export async function pendingMigrations(bundled = bundledMigrations): Promise<string[]> {
  const applied = await prisma.$queryRaw<{ migration_name: string }[]>`
    SELECT "migration_name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`;
  const names = new Set(applied.map((row) => row.migration_name));
  return (await bundled()).filter((name) => !names.has(name));
}
