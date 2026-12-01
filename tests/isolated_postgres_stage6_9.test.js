const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

// Load .env.test if present
const testEnvPath = path.resolve(__dirname, '../.env.test');
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath });
}

const {
  PROTECTED_PRODUCTION_PROJECT_REF,
  PROTECTED_PRODUCTION_RENDER_HOST,
  APPROVED_TEST_PROJECT_REF,
  validateTestDatabaseUrl,
} = require('../dist/database/testDatabaseSafeguard');

describe('Stage 6.9: Isolated PostgreSQL & Production Protection Suite', () => {
  test('1. Safeguard: Rejects production Supabase reference with fatal security violation', () => {
    const maliciousProdUrl = `postgresql://postgres:secret@db.${PROTECTED_PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres`;
    const res = validateTestDatabaseUrl(maliciousProdUrl);

    assert.equal(res.isValid, false);
    assert.ok(res.error.includes('CRITICAL_SECURITY_VIOLATION'));
    assert.ok(res.error.includes(PROTECTED_PRODUCTION_PROJECT_REF));
  });

  test('2. Safeguard: Rejects production Render host with fatal security violation', () => {
    const maliciousRenderUrl = `postgresql://postgres:pass@${PROTECTED_PRODUCTION_RENDER_HOST}:5432/ludo`;
    const res = validateTestDatabaseUrl(maliciousRenderUrl);

    assert.equal(res.isValid, false);
    assert.ok(res.error.includes('CRITICAL_SECURITY_VIOLATION'));
    assert.ok(res.error.includes(PROTECTED_PRODUCTION_RENDER_HOST));
  });

  test('3. Safeguard: Rejects empty or invalid protocol URLs', () => {
    assert.equal(validateTestDatabaseUrl('').isValid, false);
    assert.equal(validateTestDatabaseUrl(undefined).isValid, false);
    assert.equal(validateTestDatabaseUrl('http://localhost:5432/test').isValid, false);
    assert.equal(validateTestDatabaseUrl('not_a_valid_url').isValid, false);
  });

  test('4. Safeguard: Confirms approved test project reference (bkxnlhwcqotmasgvxskz)', () => {
    const validTestUrl = `postgresql://postgres:testpass123@db.${APPROVED_TEST_PROJECT_REF}.supabase.co:5432/postgres`;
    const res = validateTestDatabaseUrl(validTestUrl);

    assert.equal(res.isValid, true);
    assert.equal(res.isApprovedTestProject, true);
    assert.ok(!res.sanitizedHost.includes('testpass123'), 'Sanitized URL must NEVER expose password');
    assert.ok(res.sanitizedHost.includes(APPROVED_TEST_PROJECT_REF));
  });

  test('5. Migration Files Pre-Flight Check (001, 002, 003 syntax & dependencies)', () => {
    const migrationsDir = path.resolve(__dirname, '../dist/database/migrations');
    assert.equal(fs.existsSync(migrationsDir), true);

    const mig1 = fs.readFileSync(path.join(migrationsDir, '001_core_schema.sql'), 'utf8');
    assert.ok(mig1.includes('CREATE TABLE IF NOT EXISTS users'));
    assert.ok(mig1.includes('CREATE TABLE IF NOT EXISTS player_profiles'));
    assert.ok(mig1.includes('CREATE TABLE IF NOT EXISTS match_players'));

    const mig2 = fs.readFileSync(path.join(migrationsDir, '002_rls.sql'), 'utf8');
    assert.ok(mig2.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(mig2.includes('CREATE POLICY "Users can view own record" ON users'));

    const mig3 = fs.readFileSync(path.join(migrationsDir, '003_monitoring.sql'), 'utf8');
    assert.ok(mig3.includes('CREATE TABLE IF NOT EXISTS app_config'));
    assert.ok(mig3.includes('CREATE TABLE IF NOT EXISTS system_health_metrics'));
  });

  test('6. Test Database Connection & Identity Evaluation', async () => {
    const rawUrl = process.env.TEST_DATABASE_URL;
    const validation = validateTestDatabaseUrl(rawUrl);

    if (!validation.isValid) {
      console.log(`ℹ️ [Stage 6.9] TEST_DATABASE_URL not active: ${validation.error}`);
      assert.ok(true, 'Missing or placeholder TEST_DATABASE_URL handled safely');
      return;
    }

    if (rawUrl.includes('[YOUR_TEST_DB_PASSWORD]')) {
      console.log('ℹ️ [Stage 6.9] TEST_DATABASE_URL is pre-configured with placeholder [YOUR_TEST_DB_PASSWORD].');
      console.log(`   Approved target confirmed: ${validation.sanitizedHost}`);
      console.log('   Awaiting user entry of private database password in server/.env.test.');
      assert.ok(true, 'Placeholder detected safely');
      return;
    }

    // If actual password is provided, perform live PostgreSQL verification!
    console.log(`🔌 [Stage 6.9] Attempting live connection to test database: ${validation.sanitizedHost}`);
    const pool = new Pool({
      connectionString: rawUrl,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 8000,
    });

    try {
      const client = await pool.connect();
      const res = await client.query('SELECT current_database(), current_user, version()');
      client.release();
      console.log(`✅ [Stage 6.9] Connected to PostgreSQL successfully! DB: ${res.rows[0].current_database}, User: ${res.rows[0].current_user}`);
      assert.ok(res.rows[0].version.includes('PostgreSQL'));
    } catch (err) {
      console.warn(`⚠️ [Stage 6.9] Database connection failed: ${err.message}`);
      // Diagnostic tip for IPv6 / Pooler:
      if (err.message.includes('ENOTFOUND') || err.message.includes('ETIMEDOUT') || err.message.includes('ECONNREFUSED')) {
        console.warn('   Tip: If direct connection (port 5432) times out, switch to the Supabase Session Pooler (port 6543) in server/.env.test.');
      }
      throw err;
    } finally {
      await pool.end();
    }
  });
});
