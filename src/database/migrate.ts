import fs from 'fs';
import path from 'path';
import { db } from './db';

export function isForwardMigrationFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  if (!lower.endsWith('.sql')) return false;
  if (lower.includes('rollback') || lower.endsWith('.down.sql')) return false;
  return true;
}

export async function runMigrations(): Promise<boolean> {
  // Check migration directories (support both src and dist execution)
  let migrationsDir = path.resolve(__dirname, 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    // Check fallback relative to src/database
    migrationsDir = path.resolve(__dirname, '../../src/database/migrations');
  }

  try {
    await db.init();

    if (db.getIsFallback()) {
      console.log('ℹ️ [Migrations] In-memory mode active: skipping PostgreSQL migrations.');
      return true;
    }

    if (!fs.existsSync(migrationsDir)) {
      console.warn(`[Migrations] Migrations directory not found at: ${migrationsDir}. Falling back to schema.sql.`);
      const schemaPath = path.resolve(__dirname, 'schema.sql');
      if (fs.existsSync(schemaPath)) {
        const sql = fs.readFileSync(schemaPath, 'utf8');
        await db.query(sql);
        console.log('✅ [Migrations] Applied legacy schema.sql successfully.');
        return true;
      }
      return false;
    }

    // 1. Ensure tracking table exists
    await db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(128) PRIMARY KEY,
        applied_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Read existing migrations
    const res = await db.query('SELECT version FROM schema_migrations ORDER BY version ASC');
    const appliedVersions = new Set<string>((res.rows || []).map((r: any) => r.version));

    // 3. Scan forward migration files (explicitly excluding *_rollback.sql / *.down.sql)
    const allSqlFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    const files = allSqlFiles.filter(isForwardMigrationFile);
    const skippedRollbacks = allSqlFiles.filter((f) => !isForwardMigrationFile(f));
    if (skippedRollbacks.length > 0) {
      console.log(`[Migrations] Excluded rollback scripts from forward runner: ${skippedRollbacks.join(', ')}`);
    }

    console.log(`[Migrations] Found ${files.length} migration files. Checking status...`);

    for (const file of files) {
      if (appliedVersions.has(file)) {
        console.log(`  [SKIP] ${file} (already applied)`);
        continue;
      }

      console.log(`  [APPLY] Running migration: ${file}...`);
      const filePath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(filePath, 'utf8');

      await db.transaction(async (client) => {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      });

      console.log(`  ✅ [APPLIED] ${file} applied successfully.`);
    }

    console.log('✅ [Migrations] All database migrations are up to date.');
    return true;
  } catch (err: any) {
    console.error('❌ [Migrations] Migration error:', err.message);
    return false;
  }
}

if (require.main === module) {
  runMigrations().then((success) => {
    process.exit(success ? 0 : 1);
  });
}
