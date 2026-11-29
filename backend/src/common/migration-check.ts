import * as fs from 'fs';
import * as path from 'path';

/**
 * Detects "new code, old database": the app starts fine but queries selecting new columns fail
 * until `prisma migrate deploy` has been run. Returns migration folders present in the deployed
 * `prisma/migrations` that the database has not finished applying, or null when unknown
 * (no migrations folder shipped, or the DB was created with `db push` and has no _prisma_migrations table).
 */
export function listLocalMigrations(
  baseDirs: string[] = [
    process.cwd(),
    path.resolve(__dirname, '..', '..'),
    path.resolve(__dirname, '..', '..', '..'),
  ],
): string[] | null {
  for (const base of baseDirs) {
    const dir = path.join(base, 'prisma', 'migrations');
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        return fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
          .sort();
      }
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

let cache: { at: number; value: string[] | null } | null = null;

export async function findPendingMigrations(
  prisma: { $queryRaw: (...a: any[]) => Promise<any> },
  opts: { ttlMs?: number; local?: string[] | null; now?: number } = {},
): Promise<string[] | null> {
  const now = opts.now ?? Date.now();
  const ttl = opts.ttlMs ?? 30_000;
  if (cache && now - cache.at < ttl) return cache.value;

  const local = opts.local !== undefined ? opts.local : listLocalMigrations();
  let value: string[] | null = null;
  if (local && local.length) {
    try {
      const rows: Array<{ migration_name: string }> = await prisma.$queryRaw`
        SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      const applied = new Set(rows.map((r) => r.migration_name));
      value = local.filter((m) => !applied.has(m));
    } catch {
      value = null; // no _prisma_migrations table / not readable: unknown, never block on a guess
    }
  }
  cache = { at: now, value };
  return value;
}

export function resetMigrationCheckCache() {
  cache = null;
}
