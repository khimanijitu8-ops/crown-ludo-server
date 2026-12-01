import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { validateTestDatabaseUrl, APPROVED_TEST_PROJECT_REF } from './testDatabaseSafeguard';

// Check Desktop candidate paths and sync if changed
const testEnvPath = path.resolve(__dirname, '../../.env.test');
const desktopCandidatePaths = [
  path.resolve(process.env.USERPROFILE || 'C:\\Users\\JEET', 'OneDrive\\Desktop\\crown_ludo_test.env'),
  path.resolve(process.env.USERPROFILE || 'C:\\Users\\JEET', 'OneDrive\\Desktop\\.env.test'),
  path.resolve(process.env.USERPROFILE || 'C:\\Users\\JEET', 'OneDrive\\Desktop\\.env'),
];

for (const dPath of desktopCandidatePaths) {
  if (fs.existsSync(dPath)) {
    const content = fs.readFileSync(dPath, 'utf8');
    if (!content.includes('[YOUR_TEST_DB_PASSWORD]') && content.includes('TEST_DATABASE_URL=')) {
      fs.writeFileSync(testEnvPath, content, 'utf8');
      console.log(`📥 Synced updated configuration from Desktop: ${path.basename(dPath)}`);
      break;
    }
  }
}

if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: true });
}

const rawUrl = process.env.TEST_DATABASE_URL;
const validation = validateTestDatabaseUrl(rawUrl);

if (!validation.isValid) {
  console.log(`❌ Validation error: ${validation.error}`);
  process.exit(1);
}

console.log(`🔍 Testing connection to: ${validation.sanitizedHost}`);

const pool = new Pool({
  connectionString: rawUrl,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 8000,
});

pool.query('SELECT current_database(), current_user, version()')
  .then((res) => {
    console.log(`✅ SUCCESS! Authenticated to PostgreSQL.`);
    console.log(`   Database: ${res.rows[0].current_database}`);
    console.log(`   User:     ${res.rows[0].current_user}`);
    console.log(`   Version:  ${res.rows[0].version.split(' on ')[0]}`);
    pool.end();
    process.exit(0);
  })
  .catch((err) => {
    console.log(`❌ Connection attempt failed: ${err.message}`);
    pool.end();
    process.exit(1);
  });
