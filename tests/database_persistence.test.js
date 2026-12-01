const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Test database layer modules
const { db } = require('../dist/database/db');
const { config } = require('../dist/config');
const { userRepository } = require('../dist/database/repositories/userRepository');
const { profileRepository } = require('../dist/database/repositories/profileRepository');
const { sessionRepository } = require('../dist/database/repositories/sessionRepository');
const { matchRepository } = require('../dist/database/repositories/matchRepository');
const { statsRepository } = require('../dist/database/repositories/statsRepository');
const { auditRepository } = require('../dist/database/repositories/auditRepository');

describe('Database Architecture & Resilience Suite', () => {
  test('1. Migration files discovery, integrity, and syntax check', async () => {
    const migrationsDir = path.resolve(__dirname, '../dist/database/migrations');
    assert.equal(fs.existsSync(migrationsDir), true, 'Migrations directory must exist in dist');

    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    assert.deepEqual(files, ['001_core_schema.sql', '002_rls.sql', '003_monitoring.sql']);

    // Check each file is non-empty and contains valid SQL markers
    for (const file of files) {
      const content = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      assert.ok(content.length > 100, `${file} must not be empty`);
      assert.ok(content.includes('CREATE') || content.includes('ALTER'), `${file} must contain DDL statements`);
    }
  });

  test('2. Health check returns in-memory fallback status in development', async () => {
    const health = await db.checkHealth();
    assert.equal(health.connected, true);
    assert.equal(health.type, 'in-memory-fallback');
    assert.equal(health.latencyMs, 0);
  });

  test('3. UserRepository in-memory CRUD & lookup', async () => {
    const testUsername = `user_test_${Date.now()}`;
    const user = await userRepository.create({
      username: testUsername,
      email: `${testUsername}@example.com`,
      is_guest: false,
    });

    assert.ok(user.id);
    assert.equal(user.username, testUsername);
    assert.equal(user.status, 'ACTIVE');

    const fetchedById = await userRepository.findById(user.id);
    assert.ok(fetchedById);
    assert.equal(fetchedById.id, user.id);

    const fetchedByUsername = await userRepository.findByUsername(testUsername.toUpperCase());
    assert.ok(fetchedByUsername, 'Username lookup should be case-insensitive');
    assert.equal(fetchedByUsername.id, user.id);
  });

  test('4. ProfileRepository in-memory upsert & coin balance (SEC-01 invariant)', async () => {
    const testUserId = `u_prof_${Date.now()}`;
    const profile = await profileRepository.upsert({
      user_id: testUserId,
      display_name: 'TestKing',
      coins: 2500,
      level: 5,
    });

    assert.equal(profile.user_id, testUserId);
    assert.equal(profile.coins, 1000);
    assert.equal(profile.level, 1);
    const initialXp = profile.xp;

    const newCoins = await profileRepository.addCoins(testUserId, 500);
    assert.equal(newCoins, 1500);

    const updated = await profileRepository.upsert({
      user_id: testUserId,
      display_name: 'TestKingUpdated',
      coins: 99999,
      level: 99,
    });
    assert.equal(updated.display_name, 'TestKingUpdated');
    assert.equal(updated.coins, 1500);
    assert.equal(updated.xp, initialXp);
    assert.equal(updated.level, 1);

    const fetched = await profileRepository.getByUserId(testUserId);
    assert.equal(fetched.display_name, 'TestKingUpdated');
    assert.equal(fetched.coins, 1500);
    assert.equal(fetched.xp, initialXp);
    assert.equal(fetched.level, 1);
  });

  test('5. SessionRepository creation, retrieval, and revocation', async () => {
    const testUserId = `u_sess_${Date.now()}`;
    const testToken = `refresh_token_${Date.now()}_secret`;
    const expiresAt = new Date(Date.now() + 86400000);

    const session = await sessionRepository.createSession({
      user_id: testUserId,
      refreshToken: testToken,
      expires_at: expiresAt,
    });

    assert.ok(session.id);
    assert.equal(session.user_id, testUserId);

    const found = await sessionRepository.findByRefreshToken(testToken);
    assert.ok(found);
    assert.equal(found.id, session.id);

    await sessionRepository.revokeByRefreshToken(testToken);
    const afterRevoke = await sessionRepository.findByRefreshToken(testToken);
    assert.equal(afterRevoke, null, 'Revoked session should not be found');
  });

  test('6. MatchRepository room and match lifecycle', async () => {
    const room = await matchRepository.createRoom({
      room_code: `LK-${Date.now().toString().slice(-6)}`,
      player_count: 2,
      is_private: true,
    });

    assert.ok(room.id);
    assert.equal(room.status, 'LOBBY');

    const match = await matchRepository.createMatch({
      room_id: room.id,
      player_count: 2,
      players: [
        { player_color: 'blue', seat_index: 0, is_bot: false },
        { player_color: 'green', seat_index: 1, is_bot: true },
      ],
    });

    assert.ok(match.id);
    assert.equal(match.status, 'IN_PROGRESS');

    await matchRepository.completeMatch({
      match_id: match.id,
      winner_color: 'blue',
      duration_seconds: 180,
    });

    await matchRepository.updateRoomStatus(room.id, 'COMPLETED');
  });

  test('7. StatsRepository match recording and leaderboard computation', async () => {
    const testUserId = `u_stat_${Date.now()}`;
    await profileRepository.upsert({
      user_id: testUserId,
      display_name: 'LeaderboardHero',
    });

    const statsAfterWin = await statsRepository.recordMatchResult(testUserId, true, 4, 1);
    assert.equal(statsAfterWin.total_games, 1);
    assert.equal(statsAfterWin.total_wins, 1);
    assert.equal(statsAfterWin.current_streak, 1);

    const statsAfterLoss = await statsRepository.recordMatchResult(testUserId, false, 2, 4);
    assert.equal(statsAfterLoss.total_games, 2);
    assert.equal(statsAfterLoss.total_wins, 1);
    assert.equal(statsAfterLoss.current_streak, 0);
    assert.equal(statsAfterLoss.best_streak, 1);

    const lb = await statsRepository.getLeaderboard(5);
    assert.ok(Array.isArray(lb));
  });

  test('8. Production Guard: Fallback mode in production throws DATABASE_UNAVAILABLE', async () => {
    const originalIsProduction = config.isProduction;
    try {
      config.isProduction = true;

      // When production is active and fallback is enabled, operations must throw
      await assert.rejects(
        async () => {
          await userRepository.create({ username: 'prod_leak_user' });
        },
        /DATABASE_UNAVAILABLE/,
        'Repository must refuse to persist into in-memory storage in production'
      );

      // Health check in production must report disconnected
      const health = await db.checkHealth();
      assert.equal(health.connected, false);
      assert.ok(health.error.includes('PRODUCTION_PERSISTENCE_FAULT'));
    } finally {
      config.isProduction = originalIsProduction;
    }
  });
});
