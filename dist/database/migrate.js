"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isForwardMigrationFile = isForwardMigrationFile;
exports.runMigrations = runMigrations;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const db_1 = require("./db");
function isForwardMigrationFile(filename) {
    const lower = filename.toLowerCase();
    if (!lower.endsWith('.sql'))
        return false;
    if (lower.includes('rollback') || lower.endsWith('.down.sql'))
        return false;
    return true;
}
async function runMigrations() {
    // Check migration directories (support both src and dist execution)
    let migrationsDir = path_1.default.resolve(__dirname, 'migrations');
    if (!fs_1.default.existsSync(migrationsDir)) {
        // Check fallback relative to src/database
        migrationsDir = path_1.default.resolve(__dirname, '../../src/database/migrations');
    }
    try {
        await db_1.db.init();
        if (db_1.db.getIsFallback()) {
            console.log('ℹ️ [Migrations] In-memory mode active: skipping PostgreSQL migrations.');
            return true;
        }
        if (!fs_1.default.existsSync(migrationsDir)) {
            console.warn(`[Migrations] Migrations directory not found at: ${migrationsDir}. Falling back to schema.sql.`);
            const schemaPath = path_1.default.resolve(__dirname, 'schema.sql');
            if (fs_1.default.existsSync(schemaPath)) {
                const sql = fs_1.default.readFileSync(schemaPath, 'utf8');
                await db_1.db.query(sql);
                console.log('✅ [Migrations] Applied legacy schema.sql successfully.');
                return true;
            }
            return false;
        }
        // 1. Ensure tracking table exists
        await db_1.db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(128) PRIMARY KEY,
        applied_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);
        // 2. Read existing migrations
        const res = await db_1.db.query('SELECT version FROM schema_migrations ORDER BY version ASC');
        const appliedVersions = new Set((res.rows || []).map((r) => r.version));
        // 3. Scan forward migration files (explicitly excluding *_rollback.sql / *.down.sql)
        const allSqlFiles = fs_1.default.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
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
            const filePath = path_1.default.join(migrationsDir, file);
            const sql = fs_1.default.readFileSync(filePath, 'utf8');
            await db_1.db.transaction(async (client) => {
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
            });
            console.log(`  ✅ [APPLIED] ${file} applied successfully.`);
        }
        console.log('✅ [Migrations] All database migrations are up to date.');
        return true;
    }
    catch (err) {
        console.error('❌ [Migrations] Migration error:', err.message);
        return false;
    }
}
if (require.main === module) {
    runMigrations().then((success) => {
        process.exit(success ? 0 : 1);
    });
}
