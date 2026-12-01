const path = require('path');
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');

// Ensure database URL is loaded before importing db/repositories
const dotenv = require(path.resolve('CrownLudo_App/server/node_modules/dotenv'));
dotenv.config({ path: path.resolve('CrownLudo_App/server/.env.test') });
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { Pool } = require(path.resolve('CrownLudo_App/server/node_modules/pg'));
const { db } = require('../dist/database/db');
const { profileRepository } = require('../dist/database/repositories/profileRepository');

const pool = new Pool({
  connectionString: process.env.TEST_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function runSecurityTests() {
  console.log('========================================================================');
  console.log('👑 CROWN LUDO 3D — SEC-01 HARDENED SECURITY VERIFICATION (PROP-01 - PROP-09)');
  console.log('========================================================================\n');

  // Verify db connection
  await db.init();
  console.log('Database connected mode:', db.getIsFallback() ? 'IN-MEMORY' : 'POSTGRESQL (LIVE)');

  let passed = 0;
  let failed = 0;

  function report(id, name, success, detail = '') {
    if (success) {
      passed++;
      console.log(`  [PASS] ${id}: ${name} ${detail}`);
    } else {
      failed++;
      console.error(`  [FAIL] ${id}: ${name} ${detail}`);
    }
  }

  // Use valid UUIDs so PostgreSQL auth.uid() can evaluate without 22P02
  const testUserId = crypto.randomUUID();
  const victimUserId = crypto.randomUUID();

  // Create corresponding users to satisfy foreign key constraint player_profiles_user_id_fkey
  await pool.query(
    "INSERT INTO users (id, username, is_guest) VALUES ($1, $2, true), ($3, $4, true) ON CONFLICT (id) DO NOTHING",
    [victimUserId, `victim_${Date.now()}`, testUserId, `test_${Date.now()}`]
  );

  // Pre-seed victim player profile
  await profileRepository.createProfile({
    user_id: victimUserId,
    display_name: 'Victim Player',
  });

  // --- PROP-01: Block client INSERT coin manipulation ---
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'authenticated'");
      await client.query(`SET LOCAL "request.jwt.claim.sub" = '${testUserId}'`);

      await client.query(
        "INSERT INTO player_profiles (user_id, display_name, coins) VALUES ($1, $2, $3)",
        [testUserId, 'Hacker', 50000]
      );
      await client.query('COMMIT');
      report('PROP-01', 'Block client INSERT coin manipulation', false, 'Expected rejection but insert succeeded');
    } catch (e) {
      await client.query('ROLLBACK');
      const isPermissionDenied = e.code === '42501' || e.message.includes('permission denied') || e.message.includes('UNAUTHORIZED');
      report('PROP-01', 'Block client INSERT coin manipulation', isPermissionDenied, `(Caught expected error: ${e.code})`);
    } finally {
      client.release();
    }
  } catch (e) {
    report('PROP-01', 'Block client INSERT coin manipulation', false, e.message);
  }

  // --- PROP-02: Block client INSERT XP/level manipulation ---
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'authenticated'");
      await client.query(`SET LOCAL "request.jwt.claim.sub" = '${testUserId}'`);

      await client.query(
        "INSERT INTO player_profiles (user_id, display_name, xp, level) VALUES ($1, $2, $3, $4)",
        [testUserId, 'HackerXP', 99999, 50]
      );
      await client.query('COMMIT');
      report('PROP-02', 'Block client INSERT XP/level manipulation', false, 'Expected rejection but insert succeeded');
    } catch (e) {
      await client.query('ROLLBACK');
      const isBlocked = e.code === '42501' || e.message.includes('permission denied') || e.message.includes('UNAUTHORIZED');
      report('PROP-02', 'Block client INSERT XP/level manipulation', isBlocked, `(Caught expected error: ${e.code})`);
    } finally {
      client.release();
    }
  } catch (e) {
    report('PROP-02', 'Block client INSERT XP/level manipulation', false, e.message);
  }

  // Create baseline user via legitimate createProfile
  const userA = await profileRepository.createProfile({
    user_id: testUserId,
    display_name: 'Legit Player',
  });

  // --- PROP-03: Block client UPDATE coin manipulation ---
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'authenticated'");
      await client.query(`SET LOCAL "request.jwt.claim.sub" = '${testUserId}'`);

      await client.query(
        "UPDATE player_profiles SET coins = 999999 WHERE user_id = $1",
        [testUserId]
      );
      await client.query('COMMIT');
      report('PROP-03', 'Block client UPDATE coin manipulation', false, 'Expected rejection but update succeeded');
    } catch (e) {
      await client.query('ROLLBACK');
      const isBlocked = e.code === '42501' || e.message.includes('permission denied') || e.message.includes('UNAUTHORIZED');
      report('PROP-03', 'Block client UPDATE coin manipulation', isBlocked, `(Caught expected error: ${e.code})`);
    } finally {
      client.release();
    }
  } catch (e) {
    report('PROP-03', 'Block client UPDATE coin manipulation', false, e.message);
  }

  // --- PROP-04: Block client UPDATE XP/level manipulation ---
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'authenticated'");
      await client.query(`SET LOCAL "request.jwt.claim.sub" = '${testUserId}'`);

      await client.query(
        "UPDATE player_profiles SET xp = 50000, level = 25 WHERE user_id = $1",
        [testUserId]
      );
      await client.query('COMMIT');
      report('PROP-04', 'Block client UPDATE XP/level manipulation', false, 'Expected rejection but update succeeded');
    } catch (e) {
      await client.query('ROLLBACK');
      const isBlocked = e.code === '42501' || e.message.includes('permission denied') || e.message.includes('UNAUTHORIZED');
      report('PROP-04', 'Block client UPDATE XP/level manipulation', isBlocked, `(Caught expected error: ${e.code})`);
    } finally {
      client.release();
    }
  } catch (e) {
    report('PROP-04', 'Block client UPDATE XP/level manipulation', false, e.message);
  }

  // --- PROP-05: Block anonymous unauthorized writes ---
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL ROLE anon");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'anon'");

      await client.query(
        "UPDATE player_profiles SET display_name = 'AnonHacker' WHERE user_id = $1",
        [testUserId]
      );
      await client.query('COMMIT');
      report('PROP-05', 'Block anonymous unauthorized writes', false, 'Expected rejection but anon update succeeded');
    } catch (e) {
      await client.query('ROLLBACK');
      const isBlocked = e.code === '42501' || e.message.includes('permission denied');
      report('PROP-05', 'Block anonymous unauthorized writes', isBlocked, `(Caught expected error: ${e.code})`);
    } finally {
      client.release();
    }
  } catch (e) {
    report('PROP-05', 'Block anonymous unauthorized writes', false, e.message);
  }

  // --- PROP-06: Block cross-account modification ---
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'authenticated'");
      // Acting as testUserId, attempting to modify victimUserId
      await client.query(`SET LOCAL "request.jwt.claim.sub" = '${testUserId}'`);

      const res = await client.query(
        "UPDATE player_profiles SET display_name = 'AttackedName' WHERE user_id = $1",
        [victimUserId]
      );
      await client.query('COMMIT');
      // RLS policy ensures row is filtered out (0 rows affected)
      const passed = res.rowCount === 0;
      report('PROP-06', 'Block cross-account modification', passed, `(Rows affected: ${res.rowCount}, RLS row-isolated)`);
    } catch (e) {
      await client.query('ROLLBACK');
      const isBlocked = e.code === '42501';
      report('PROP-06', 'Block cross-account modification', isBlocked, `(Blocked with ${e.code})`);
    } finally {
      client.release();
    }
  } catch (e) {
    report('PROP-06', 'Block cross-account modification', false, e.message);
  }

  // --- PROP-07: Preserve balances through five consecutive profile edits ---
  try {
    const initialCoins = 5450;
    await pool.query('UPDATE player_profiles SET coins = $1 WHERE user_id = $2', [initialCoins, testUserId]);

    const names = ['King Arthur', 'Emperor Caesar', 'Sovereign Khan', 'Grand Monarch', 'Crown Champion'];
    let balanceMaintained = true;

    for (let i = 0; i < names.length; i++) {
      const updated = await profileRepository.updateMetadata(testUserId, {
        display_name: names[i],
        avatar_id: `avatar_${i + 1}`,
      });
      if (updated.coins !== initialCoins) {
        balanceMaintained = false;
        console.error(`Balance corrupted on edit ${i + 1}: expected ${initialCoins}, got ${updated.coins}`);
        break;
      }
    }

    const finalProfile = await profileRepository.getByUserId(testUserId);
    const success = balanceMaintained && finalProfile.coins === initialCoins && finalProfile.display_name === 'Crown Champion';
    report('PROP-07', 'Preserve balances through five consecutive profile edits', success, `(Balance: ${finalProfile.coins} strictly preserved across 5 edits)`);
  } catch (e) {
    report('PROP-07', 'Preserve balances through five consecutive profile edits', false, e.message);
  }

  // --- PROP-08: Confirm legitimate trusted backend coin credits ---
  try {
    const beforeProfile = await profileRepository.getByUserId(testUserId);
    const creditAmount = 950;
    const newCoins = await profileRepository.addCoins(testUserId, creditAmount);
    const expected = beforeProfile.coins + creditAmount;
    const passed = newCoins === expected;
    report('PROP-08', 'Confirm legitimate trusted backend coin credits', passed, `(${beforeProfile.coins} + ${creditAmount} = ${newCoins})`);
  } catch (e) {
    report('PROP-08', 'Confirm legitimate trusted backend coin credits', false, e.message);
  }

  // --- PROP-09: Confirm rollback preserves financial-column protection ---
  try {
    const rollbackSql = fs.readFileSync(
      path.resolve('CrownLudo_App/server/src/database/migrations/004_protect_player_financial_columns_rollback.sql'),
      'utf8'
    );
    const migrationSql = fs.readFileSync(
      path.resolve('CrownLudo_App/server/src/database/migrations/004_protect_player_financial_columns.sql'),
      'utf8'
    );

    // Apply rollback
    await pool.query(rollbackSql);

    // Verify client coin attack is blocked under rollback
    const client = await pool.connect();
    let attackBlocked = false;
    try {
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SET LOCAL \"request.jwt.claim.role\" = 'authenticated'");
      await client.query(`SET LOCAL "request.jwt.claim.sub" = '${testUserId}'`);

      try {
        await client.query("UPDATE player_profiles SET coins = 88888 WHERE user_id = $1", [testUserId]);
      } catch (attackErr) {
        attackBlocked = attackErr.code === '42501' || attackErr.message.includes('permission denied') || attackErr.message.includes('REJECTED');
      }
    } finally {
      client.release();
    }

    // Re-apply production Migration 004
    await pool.query(migrationSql);

    report('PROP-09', 'Confirm rollback preserves financial-column protection', attackBlocked, '(Rollback script verified: client coin mutation strictly blocked)');
  } catch (e) {
    report('PROP-09', 'Confirm rollback preserves financial-column protection', false, e.message);
  }

  // Cleanup test users
  await pool.query("DELETE FROM users WHERE id IN ($1, $2)", [testUserId, victimUserId]);

  await pool.end();

  console.log('\n========================================================================');
  console.log(`SEC-01 SECURITY VERIFICATION SUMMARY: ${passed} PASSED / ${failed} FAILED`);
  console.log('========================================================================');

  if (failed > 0) process.exit(1);
}

runSecurityTests().catch(err => {
  console.error('CRITICAL RUNNER ERROR:', err);
  process.exit(1);
});
