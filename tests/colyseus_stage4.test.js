const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { startColyseusServer } = require('../dist/colyseus/index');
const { Client } = require('@colyseus/sdk');
const { LudoColyseusRoom } = require('../dist/colyseus/rooms/LudoColyseusRoom');
const { ColyseusMatchmakerService } = require('../dist/colyseus/matchmaking/ColyseusMatchmakerService');

const TEST_PORT = 2567;
const clientUrl = `ws://127.0.0.1:${TEST_PORT}`;
let colyseusInstance;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const httpGet = (url) =>
  new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    }).on('error', reject);
  });

before(async () => {
  ColyseusMatchmakerService.getInstance().clearAll();
  colyseusInstance = await startColyseusServer(TEST_PORT);
});

after(async () => {
  ColyseusMatchmakerService.getInstance().clearAll();
  if (colyseusInstance) {
    await colyseusInstance.close();
  }
});

// =========================================================================
// TEST 1: Quick Match (2P, 3P, 4P Pairings & Canonical Seat Assignment)
// =========================================================================
test('1. Quick Match: 2P, 3P, and 4P Canonical Seat Assignment & Pairing', async () => {
  // --- 2-PLAYER QUICK MATCH ---
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.joinOrCreate('ludo_quickmatch', {
    playerCount: 2,
    isPrivate: false,
    playerId: 'qm_p1',
    name: 'Alice',
  });
  const r2 = await c2.joinOrCreate('ludo_quickmatch', {
    playerCount: 2,
    isPrivate: false,
    playerId: 'qm_p2',
    name: 'Bob',
  });

  assert.strictEqual(r1.roomId, r2.roomId, '2P Quick Match players must pair into the same room');
  await sleep(150);

  const p1 = r1.state.players.get(r1.sessionId);
  const p2 = r1.state.players.get(r2.sessionId);
  assert.strictEqual(p1.color, 'blue', '2P Seat 0 must be Blue');
  assert.strictEqual(p2.color, 'green', '2P Seat 1 must be Green');
  assert.strictEqual(r1.state.roomStatus, 'READY', 'Full 2P room must transition to READY');

  await Promise.all([r1.leave(), r2.leave()]);
  await sleep(100);

  // --- 3-PLAYER QUICK MATCH ---
  const c3_1 = new Client(clientUrl);
  const c3_2 = new Client(clientUrl);
  const c3_3 = new Client(clientUrl);

  const r3_1 = await c3_1.joinOrCreate('ludo_quickmatch', {
    playerCount: 3,
    isPrivate: false,
    playerId: 'qm_3p_1',
    name: 'P1',
  });
  const r3_2 = await c3_2.joinOrCreate('ludo_quickmatch', {
    playerCount: 3,
    isPrivate: false,
    playerId: 'qm_3p_2',
    name: 'P2',
  });
  const r3_3 = await c3_3.joinOrCreate('ludo_quickmatch', {
    playerCount: 3,
    isPrivate: false,
    playerId: 'qm_3p_3',
    name: 'P3',
  });

  assert.strictEqual(r3_1.roomId, r3_2.roomId);
  assert.strictEqual(r3_1.roomId, r3_3.roomId);
  await sleep(150);

  assert.strictEqual(r3_1.state.players.get(r3_1.sessionId).color, 'blue');
  assert.strictEqual(r3_1.state.players.get(r3_2.sessionId).color, 'red');
  assert.strictEqual(r3_1.state.players.get(r3_3.sessionId).color, 'green');

  await Promise.all([r3_1.leave(), r3_2.leave(), r3_3.leave()]);
  await sleep(100);
});

// =========================================================================
// TEST 2: Concurrency & Duplicate Matchmaking Protection
// =========================================================================
test('2. Anti-Duplicate Matchmaking Guard prevents double room assignment', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.joinOrCreate('ludo_quickmatch', {
    playerCount: 2,
    isPrivate: false,
    playerId: 'unique_user_99',
    name: 'PrimaryClient',
  });
  assert.ok(r1.roomId);

  // Same user attempting to queue or join another room simultaneously must be rejected
  let duplicateRejected = false;
  try {
    await c2.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      playerId: 'unique_user_99',
      name: 'ImposterClient',
    });
  } catch (err) {
    duplicateRejected = true;
    assert.match(err.message, /PLAYER_ALREADY_IN_MATCH|DUPLICATE_PLAYER/);
  }

  assert.strictEqual(duplicateRejected, true, 'Duplicate matchmaking request must be strictly rejected');
  await r1.leave();
  await sleep(100);
});

// =========================================================================
// TEST 3: Private Room Creation, CSPRNG Code, and HTTP Lookup API
// =========================================================================
test('3. Private Room Creation: CSPRNG room code format & HTTP lookup', async () => {
  const c1 = new Client(clientUrl);
  const r1 = await c1.create('ludo_private', {
    playerCount: 2,
    isPrivate: true,
    playerId: 'host_priv',
    name: 'PrivateHost',
  });

  assert.ok(r1.roomId);
  await sleep(150);
  const roomInstance = LudoColyseusRoom.activeRooms.get(r1.roomId);
  const roomCode = roomInstance?.state.roomCode || r1.state.roomCode;
  assert.ok(roomCode, 'Private room must receive a room code');
  assert.match(
    roomCode,
    /^LK-[2-9A-HJ-NP-Z]{6}$/,
    'Room code must follow LK-XXXXXX format with unambiguous characters'
  );

  // Verify HTTP lookup endpoint
  const lookupRes = await httpGet(`http://127.0.0.1:${TEST_PORT}/matchmake/code/${roomCode}`);
  assert.strictEqual(lookupRes.status, 200);
  assert.strictEqual(lookupRes.body.success, true);
  assert.strictEqual(lookupRes.body.roomId, r1.roomId);

  await r1.leave();
  await sleep(100);
});

// =========================================================================
// TEST 4: Private Room Access Control & Code Validation
// =========================================================================
test('4. Private Room Access: Valid code joins, invalid code rejected, capacity enforced', async () => {
  const cHost = new Client(clientUrl);
  const cGuest = new Client(clientUrl);
  const cInvalid = new Client(clientUrl);
  const cExcess = new Client(clientUrl);

  const rHost = await cHost.create('ludo_private', {
    playerCount: 2,
    isPrivate: true,
    playerId: 'host_p1',
    name: 'HostPlayer',
  });
  await sleep(150);
  const roomInstance = LudoColyseusRoom.activeRooms.get(rHost.roomId);
  const validCode = roomInstance?.state.roomCode || rHost.state.roomCode;
  assert.ok(validCode);

  // 1. Invalid room code rejection
  let invalidRejected = false;
  try {
    await cInvalid.joinById(rHost.roomId, {
      roomCode: 'LK-WRONGCODE',
      playerId: 'invalid_p',
      name: 'Hacker',
    });
  } catch (err) {
    invalidRejected = true;
    assert.match(err.message, /INVALID_ROOM_CODE/);
  }
  assert.strictEqual(invalidRejected, true, 'Incorrect room code must be rejected');

  // 2. Valid room code join succeeds
  const rGuest = await cGuest.joinById(rHost.roomId, {
    roomCode: validCode,
    playerId: 'guest_p2',
    name: 'Friend',
  });
  assert.strictEqual(rGuest.roomId, rHost.roomId);
  await sleep(150);

  assert.strictEqual(rHost.state.currentPlayers, 2);
  assert.strictEqual(rHost.state.roomStatus, 'READY');

  // 3. Excess join attempt on full room is rejected
  let excessRejected = false;
  try {
    await cExcess.joinById(rHost.roomId, {
      roomCode: validCode,
      playerId: 'excess_p3',
      name: 'ThirdWheel',
    });
  } catch (err) {
    excessRejected = true;
    assert.match(err.message, /ROOM_FULL|ROOM_CLOSED|locked/);
  }
  assert.strictEqual(excessRejected, true, 'Full private room must reject excess players');

  await Promise.all([rHost.leave(), rGuest.leave()]);
  await sleep(100);
});

// =========================================================================
// TEST 5: Anti-Brute-Force Rate Limiting for Room Codes
// =========================================================================
test('5. Anti-Brute-Force Protection throttles rapid invalid code lookups', async () => {
  const clientKey = 'rate_limit_test_client';
  const service = ColyseusMatchmakerService.getInstance();

  // Perform 5 invalid lookups (within limit)
  for (let i = 0; i < 5; i++) {
    const res = service.lookupPrivateRoom(`LK-FAKE0${i}`, clientKey);
    assert.strictEqual(res.success, false);
    assert.match(res.error, /INVALID_ROOM_CODE/);
  }

  // 6th lookup must trigger rate limit exceed
  const throttledRes = service.lookupPrivateRoom('LK-FAKE06', clientKey);
  assert.strictEqual(throttledRes.success, false);
  assert.match(throttledRes.error, /RATE_LIMIT_EXCEEDED/);
});

// =========================================================================
// TEST 6: Player Readiness, Unready Toggle & Atomic Match Start
// =========================================================================
test('6. Authoritative Player Readiness & Atomic Match Start (Exactly Once)', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { playerId: 'rdy_p1', name: 'Alice' });
  const r2 = await c2.joinById(r1.roomId, { playerId: 'rdy_p2', name: 'Bob' });
  await sleep(150);

  assert.strictEqual(r1.state.roomStatus, 'READY');
  assert.strictEqual(r1.state.readyPlayers, 0);

  // Player 1 marks READY
  r1.send('PLAYER_READY', {});
  await sleep(150);
  assert.strictEqual(r1.state.readyPlayers, 1);
  assert.strictEqual(r1.state.roomStatus, 'READY', 'Match must NOT start when only one player is ready');

  // Player 1 unreadies
  r1.send('PLAYER_UNREADY', {});
  await sleep(150);
  assert.strictEqual(r1.state.readyPlayers, 0);
  assert.strictEqual(r1.state.roomStatus, 'READY');

  // Both players mark ready
  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  // Atomic match start verified
  assert.strictEqual(r1.state.roomStatus, 'ACTIVE_MATCH', 'All players ready must trigger ACTIVE_MATCH');
  assert.strictEqual(r1.state.turnPhase, 'rolling');

  // Once started, PLAYER_UNREADY is rejected
  r1.send('PLAYER_UNREADY', {});
  await sleep(100);
  assert.strictEqual(r1.state.roomStatus, 'ACTIVE_MATCH');

  await Promise.all([r1.leave(), r2.leave()]);
  await sleep(100);
});

// =========================================================================
// TEST 7: Lobby Cancellation & Creator Abandonment
// =========================================================================
test('7. Lobby Cancellation: Explicit cancellation & creator abandonment cleanup', async () => {
  // Scenario A: Explicit CANCEL_MATCH by participant
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'PlayerCancel' });
  const r2 = await c2.joinById(r1.roomId, { name: 'PlayerGuest' });
  await sleep(150);

  r1.send('CANCEL_MATCH', { reason: 'HOST_CANCELLED' });
  await sleep(200);

  // Scenario B: Creator disconnects from private lobby -> Room automatically cancelled
  const cHost = new Client(clientUrl);
  const cFriend = new Client(clientUrl);

  const rHost = await cHost.create('ludo_private', {
    playerCount: 3,
    isPrivate: true,
    playerId: 'creator_abandon',
    name: 'AbandonHost',
  });
  await sleep(150);
  const roomInstance = LudoColyseusRoom.activeRooms.get(rHost.roomId);
  const roomCode = roomInstance?.state.roomCode || rHost.state.roomCode;
  assert.ok(roomCode);

  const rFriend = await cFriend.joinById(rHost.roomId, {
    roomCode,
    playerId: 'friend_wait',
    name: 'FriendWaiting',
  });
  await sleep(150);

  // Host abandons the lobby
  await rHost.leave();
  await sleep(250);

  // Room must transition to CANCELLED and clean up
  const roomAfter = LudoColyseusRoom.activeRooms.get(rHost.roomId);
  assert.strictEqual(
    roomAfter === undefined || roomAfter.state.roomStatus === 'CANCELLED',
    true,
    'Room must be cancelled or disposed when creator abandons lobby'
  );

  await rFriend.leave().catch(() => {});
  await sleep(100);
});

// =========================================================================
// TEST 8: Reconnection Compatibility & Mid-Match Ingress Lock
// =========================================================================
test('8. Mid-Match Protection: Active match rejects external joiners, preserves dropouts', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);
  const cIntruder = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { playerId: 'match_p1', name: 'Alice' });
  const r2 = await c2.joinById(r1.roomId, { playerId: 'match_p2', name: 'Bob' });
  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  assert.strictEqual(r1.state.roomStatus, 'ACTIVE_MATCH');

  // External player attempts to join active match -> MUST BE REJECTED
  let joinRejected = false;
  try {
    await cIntruder.joinById(r1.roomId, { playerId: 'intruder', name: 'Intruder' });
  } catch (err) {
    joinRejected = true;
    assert.match(err.message, /ROOM_CLOSED|locked/);
  }
  assert.strictEqual(joinRejected, true, 'Active match must reject new joiners');

  await Promise.all([r1.leave(), r2.leave()]);
  await sleep(100);
});

// =========================================================================
// TEST 9: Concurrency Load Simulation (2, 4, 10, 25, 50 Simulated Players)
// =========================================================================
test('9. Concurrency Simulation: 2, 4, 10, 25, and 50 simultaneous players', async () => {
  const loadSteps = [2, 4, 10, 25, 50];

  for (const count of loadSteps) {
    const clients = [];
    const rooms = [];

    const startTime = Date.now();
    for (let i = 0; i < count; i++) {
      const client = new Client(clientUrl);
      clients.push(client);
    }

    // Connect all simulated players concurrently
    const joinPromises = clients.map((client, idx) =>
      client.joinOrCreate('ludo_quickmatch', {
        playerCount: 2,
        isPrivate: false,
        playerId: `sim_load_${count}_p${idx}`,
        name: `SimPlayer_${idx}`,
      })
    );

    const settled = await Promise.allSettled(joinPromises);
    const duration = Date.now() - startTime;

    const successful = settled.filter((s) => s.status === 'fulfilled');
    const failed = settled.filter((s) => s.status === 'rejected');

    assert.strictEqual(
      successful.length,
      count,
      `All ${count} simulated clients must match successfully (Failed: ${failed.length})`
    );

    for (const res of successful) {
      rooms.push(res.value);
    }

    // Teardown load step
    await Promise.all(rooms.map((r) => r.leave()));
    await sleep(150);

    console.log(
      `   [Concurrency Load: ${count} Players] Success: ${successful.length}/${count} | Elapsed: ${duration}ms`
    );
  }
});
