const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createExpressApp } = require('../dist/api/app');
const { userRepository } = require('../dist/database/repositories/userRepository');
const { profileRepository } = require('../dist/database/repositories/profileRepository');
const { sessionRepository } = require('../dist/database/repositories/sessionRepository');
const { statsRepository } = require('../dist/database/repositories/statsRepository');
const { matchRepository } = require('../dist/database/repositories/matchRepository');
const { JwtService } = require('../dist/auth/jwtService');

let server;
let baseUrl;

function request(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const req = http.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe('MODULE 4: Comprehensive Account, Profile, and Stats QA Suite', () => {
  before(() => {
    return new Promise((resolve) => {
      const app = createExpressApp();
      server = app.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(() => {
    return new Promise((resolve) => {
      if (server) server.close(resolve);
      else resolve();
    });
  });

  // --- SECTION 1: ACCOUNT TESTING ---
  test('ACCT-01: Guest Account Creation yields valid guest identity and JWT', async () => {
    const res = await request('POST', '/api/auth/guest', { displayName: 'Guest Tester' });
    assert.equal(res.status, 200);
    assert.ok(res.body.user.id.startsWith('guest_'));
    assert.equal(res.body.user.is_guest, true);
    assert.ok(res.body.tokens.accessToken);
    assert.ok(res.body.tokens.refreshToken);
    assert.equal(res.body.profile.display_name, 'Guest Tester');
  });

  test('ACCT-02: User Registration with password hashing & profile creation', async () => {
    const username = `royal_user_${Date.now()}`;
    const email = `${username}@crownludo.test`;
    const res = await request('POST', '/api/auth/register', {
      username,
      email,
      password: 'RoyalPassword123!',
      displayName: 'Crown Champion',
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.user.username, username);
    assert.equal(res.body.user.email, email);
    assert.equal(res.body.profile.display_name, 'Crown Champion');
    assert.equal(res.body.user.password_hash, undefined, 'CRITICAL: Password hash must never leak in response!');
  });

  test('ACCT-03: User Login with valid credentials', async () => {
    const username = `login_user_${Date.now()}`;
    await request('POST', '/api/auth/register', {
      username,
      password: 'SecurePassword456!',
      displayName: 'Active Monarch',
    });

    const loginRes = await request('POST', '/api/auth/login', {
      username,
      password: 'SecurePassword456!',
    });

    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.tokens.accessToken);
    assert.ok(loginRes.body.tokens.refreshToken);
  });

  test('ACCT-04: Rejects Invalid Credentials (wrong password & non-existent user)', async () => {
    // Non-existent user
    const res1 = await request('POST', '/api/auth/login', {
      username: 'ghost_user_99999',
      password: 'AnyPassword!',
    });
    assert.equal(res1.status, 401);
    assert.equal(res1.body.error, 'INVALID_CREDENTIALS');

    // Wrong password
    const username = `wrong_pass_user_${Date.now()}`;
    await request('POST', '/api/auth/register', { username, password: 'CorrectPassword1!' });

    const res2 = await request('POST', '/api/auth/login', {
      username,
      password: 'WrongPassword!',
    });
    assert.equal(res2.status, 401);
    assert.equal(res2.body.error, 'INVALID_CREDENTIALS');
  });

  test('ACCT-05: Duplicate Username and Duplicate Email Prevention', async () => {
    const username = `unique_user_${Date.now()}`;
    const email = `${username}@crownludo.test`;

    const res1 = await request('POST', '/api/auth/register', { username, email, password: 'Password1!' });
    assert.equal(res1.status, 201);

    // Duplicate username
    const res2 = await request('POST', '/api/auth/register', { username, password: 'Password2!' });
    assert.equal(res2.status, 409);
    assert.equal(res2.body.error, 'USERNAME_TAKEN');

    // Duplicate email
    const res3 = await request('POST', '/api/auth/register', {
      username: `another_${Date.now()}`,
      email,
      password: 'Password3!',
    });
    assert.equal(res3.status, 409);
    assert.equal(res3.body.error, 'EMAIL_TAKEN');
  });

  test('ACCT-06: Session Refresh with token rotation', async () => {
    const regRes = await request('POST', '/api/auth/guest', { displayName: 'Session Refresher' });
    const oldRefresh = regRes.body.tokens.refreshToken;

    const refreshRes = await request('POST', '/api/auth/refresh', { refreshToken: oldRefresh });
    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.body.tokens.accessToken);
    assert.notEqual(refreshRes.body.tokens.refreshToken, oldRefresh, 'Refresh token must rotate upon use');

    // Replay of old refresh token must be rejected
    const replayRes = await request('POST', '/api/auth/refresh', { refreshToken: oldRefresh });
    assert.equal(replayRes.status, 401);
  });

  test('ACCT-07: Logout and Session Revocation', async () => {
    const regRes = await request('POST', '/api/auth/guest', { displayName: 'Logout Tester' });
    const token = regRes.body.tokens.accessToken;
    const refresh = regRes.body.tokens.refreshToken;

    const logoutRes = await request('POST', '/api/auth/logout', { refreshToken: refresh }, token);
    assert.equal(logoutRes.status, 200);

    // Refresh token is now revoked
    const postLogoutRefresh = await request('POST', '/api/auth/refresh', { refreshToken: refresh });
    assert.equal(postLogoutRefresh.status, 401);
  });

  // --- SECTION 2: PROFILE TESTING ---
  test('PROF-01: Profile Information Loading for Authenticated User', async () => {
    const regRes = await request('POST', '/api/auth/guest', { displayName: 'Profile Viewer' });
    const token = regRes.body.tokens.accessToken;

    const profRes = await request('GET', '/api/player/profile', null, token);
    assert.equal(profRes.status, 200);
    assert.equal(profRes.body.profile.display_name, 'Profile Viewer');
    assert.equal(profRes.body.profile.avatar_emoji, '👑');
  });

  test('PROF-02: Profile Updates (Display Name & Avatar) with input validation', async () => {
    const regRes = await request('POST', '/api/auth/guest', { displayName: 'Initial Name' });
    const token = regRes.body.tokens.accessToken;

    const updateRes = await request(
      'PUT',
      '/api/player/profile',
      { displayName: 'Renamed Sovereign', avatarId: 'avatar_5', avatarEmoji: '🦅' },
      token
    );
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.profile.display_name, 'Renamed Sovereign');
    assert.equal(updateRes.body.profile.avatar_id, 'avatar_5');
    assert.equal(updateRes.body.profile.avatar_emoji, '🦅');

    // Reject too-short name
    const invalidRes = await request('PUT', '/api/player/profile', { displayName: 'X' }, token);
    assert.equal(invalidRes.status, 400);
  });

  // --- SECTION 3: PLAYER STATISTICS ---
  test('STAT-01: Statistics Retrieval returns accurate match and win tracking', async () => {
    const regRes = await request('POST', '/api/auth/guest', { displayName: 'Stats Player' });
    const token = regRes.body.tokens.accessToken;
    const userId = regRes.body.user.id;

    // Fetch initial stats
    const initStatsRes = await request('GET', '/api/player/statistics', null, token);
    assert.equal(initStatsRes.status, 200);
    assert.equal(initStatsRes.body.statistics.total_games, 0);
    assert.equal(initStatsRes.body.statistics.total_wins, 0);

    // Record server-authoritative win
    await statsRepository.recordMatchResult(userId, true, 250);

    const updatedStatsRes = await request('GET', '/api/player/statistics', null, token);
    assert.equal(updatedStatsRes.status, 200);
    assert.equal(updatedStatsRes.body.statistics.total_games, 1);
    assert.equal(updatedStatsRes.body.statistics.total_wins, 1);
    assert.equal(updatedStatsRes.body.statistics.win_rate, 100);
  });

  test('STAT-02: Client-side stats manipulation is prohibited (No PUT/POST statistics route)', async () => {
    const regRes = await request('POST', '/api/auth/guest', { displayName: 'Hacker Attempt' });
    const token = regRes.body.tokens.accessToken;

    const putRes = await request('PUT', '/api/player/statistics', { matches_won: 9999 }, token);
    assert.equal(putRes.status, 404, 'Must return 404: Client has no write permission to stats');

    const postRes = await request('POST', '/api/player/statistics', { matches_won: 9999 }, token);
    assert.equal(postRes.status, 404, 'Must return 404: Client has no write permission to stats');
  });

  // --- SECTION 4: SECURITY & AUTHORIZATION ---
  test('SEC-01: Unauthorized profile access without Bearer token is rejected (401)', async () => {
    const { config } = require('../dist/config');
    const prevAuth = config.authRequired;
    try {
      config.authRequired = true;
      const res = await request('GET', '/api/player/profile');
      assert.equal(res.status, 401);
      assert.equal(res.body.error, 'AUTH_REQUIRED');
    } finally {
      config.authRequired = prevAuth;
    }
  });

  test('SEC-02: Expired or Tampered JWT Access Token is rejected', async () => {
    // Malformed token
    const res1 = await request('GET', '/api/player/profile', null, 'malformed.jwt.token');
    assert.equal(res1.status, 403);

    // Tampered signature
    const regRes = await request('POST', '/api/auth/guest');
    const validToken = regRes.body.tokens.accessToken;
    const tampered = validToken.slice(0, -6) + 'xxxxxx';
    const res2 = await request('GET', '/api/player/profile', null, tampered);
    assert.equal(res2.status, 403);
  });

  test('SEC-03: Cross-Account Data Access Isolation', async () => {
    // User A
    const userARes = await request('POST', '/api/auth/guest', { displayName: 'User Alpha' });
    const tokenA = userARes.body.tokens.accessToken;

    // User B
    const userBRes = await request('POST', '/api/auth/guest', { displayName: 'User Beta' });
    const tokenB = userBRes.body.tokens.accessToken;

    // User A updates profile; User B profile remains isolated
    await request('PUT', '/api/player/profile', { displayName: 'Alpha Updated' }, tokenA);

    const profB = await request('GET', '/api/player/profile', null, tokenB);
    assert.equal(profB.body.profile.display_name, 'User Beta', 'User B profile must not be influenced by User A');
  });

  test('SEC-04: Password Hashes are never returned in public or user queries', async () => {
    const user = await userRepository.findByUsername('login_user');
    // Direct in-memory / db check
    const regRes = await request('POST', '/api/auth/register', {
      username: `leak_check_${Date.now()}`,
      password: 'SafePassword123!',
    });
    assert.equal(regRes.body.user.password_hash, undefined);

    const loginRes = await request('POST', '/api/auth/login', {
      username: regRes.body.user.username,
      password: 'SafePassword123!',
    });
    assert.equal(loginRes.body.user.password_hash, undefined);
  });
});
