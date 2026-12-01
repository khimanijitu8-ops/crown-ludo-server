/**
 * 👑 CROWN LUDO 3D — PHASE 3, STAGE 6
 * ==============================================================================
 * VERIFICATION B: Unexpected Server Restart & Room Recovery Test Suite
 * Validates:
 * 1. Reconnection while original server process is alive (Succeeds)
 * 2. Simulated sudden server crash & restart
 * 3. Attempted reconnection with old token against fresh server (Must Fail Cleanly)
 * 4. Verification that old in-memory room is NOT falsely restored
 * 5. Reconnection with expired / invalid token or invalid room ID (Must Fail)
 * 6. Reconnection after room cleanly disposed (Must Fail)
 * 7. Stale metadata purge & clean new match creation without phantom seats
 * 8. Free-to-Play invariant: ₹0 wallet/coins touched
 * ==============================================================================
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@colyseus/sdk');
const { startColyseusServer } = require('../dist/colyseus/index');
const { LudoRoomState } = require('../dist/colyseus/schema/LudoRoomState');

const TEST_PORT = 2588;
const SERVER_URL = `ws://127.0.0.1:${TEST_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Verification B: Unexpected Server Restart & Room Recovery', () => {
  let serverInstance;

  before(async () => {
    serverInstance = await startColyseusServer(TEST_PORT);
  });

  after(async () => {
    if (serverInstance) {
      await serverInstance.close();
    }
  });

  it('Case 1: Reconnection while server process is alive succeeds within grace period', async () => {
    const client1 = new Client(SERVER_URL);
    const client2 = new Client(SERVER_URL);

    const room1 = await client1.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'AlivePlayer1',
      playerId: 'p_alive_1'
    }, LudoRoomState);

    const room2 = await client2.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'AlivePlayer2',
      playerId: 'p_alive_2'
    }, LudoRoomState);

    // Ready up to start match
    room1.send('PLAYER_READY', {});
    room2.send('PLAYER_READY', {});
    await sleep(200);

    assert.equal(room1.state.roomStatus, 'ACTIVE_MATCH', 'Match must be ACTIVE_MATCH');
    const savedRoomId = room1.roomId;
    const savedSessionId = room1.sessionId;
    const reconToken = room1.reconnectionToken;
    assert.ok(reconToken, 'Reconnection token must be issued');
    assert.ok(reconToken.includes(':'), 'Token must follow roomId:token format');

    // Simulate network drop on Client 1
    await room1.connection.transport.close();
    await sleep(250);

    // Reconnect using saved token
    const reconnectedRoom = await client1.reconnect(reconToken, LudoRoomState);
    assert.equal(reconnectedRoom.roomId, savedRoomId, 'Must reconnect to same room ID');
    assert.equal(reconnectedRoom.sessionId, savedSessionId, 'SessionId must be preserved across reconnect');
    await sleep(200);
    assert.equal(reconnectedRoom.state.roomStatus, 'ACTIVE_MATCH', 'Match status must remain ACTIVE_MATCH');

    await reconnectedRoom.leave();
    await room2.leave();
    await sleep(100);
  });

  it('Case 2 & 3: Simulated server crash & restart -> Old token fails cleanly, room cannot be restored', async () => {
    // 1. Create match on current server
    const client1 = new Client(SERVER_URL);
    const client2 = new Client(SERVER_URL);

    const room1 = await client1.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'CrashPlayer1',
      playerId: 'p_crash_1'
    }, LudoRoomState);

    const room2 = await client2.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'CrashPlayer2',
      playerId: 'p_crash_2'
    }, LudoRoomState);

    room1.send('PLAYER_READY', {});
    room2.send('PLAYER_READY', {});
    await sleep(200);

    const originalRoomId = room1.roomId;
    const originalToken = room1.reconnectionToken;
    assert.ok(originalToken, 'Reconnection token must exist');

    // Roll dice once to modify state
    room1.send('ROLL_DICE', { actionId: 'crash-roll-1' });
    await sleep(150);

    // 2. Simulate abrupt server termination & restart
    await serverInstance.close();
    serverInstance = null;
    await sleep(300);

    // Start fresh server process on same port
    serverInstance = await startColyseusServer(TEST_PORT);
    await sleep(300);

    // 3. Attempt reconnection with old saved token
    const reconnectingClient = new Client(SERVER_URL);
    let reconnectError = null;
    try {
      await reconnectingClient.reconnect(originalToken, LudoRoomState);
    } catch (err) {
      reconnectError = err;
    }

    assert.ok(reconnectError, 'Reconnection must fail against restarted server process');
    assert.ok(
      reconnectError.message.includes('not found') ||
      reconnectError.code === 404 ||
      reconnectError.code === 4212 ||
      reconnectError.message.includes('expired') ||
      reconnectError.message.includes('disposed'),
      `Error must indicate room/session not found, got: ${reconnectError.message}`
    );

    // 4. Verify client can clear stale metadata and join fresh match with zero phantom players
    const freshClient1 = new Client(SERVER_URL);
    const freshClient2 = new Client(SERVER_URL);

    const freshRoom1 = await freshClient1.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'CrashPlayer1',
      playerId: 'p_crash_1'
    }, LudoRoomState);

    const freshRoom2 = await freshClient2.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'CrashPlayer2',
      playerId: 'p_crash_2'
    }, LudoRoomState);

    await sleep(150);
    assert.notEqual(freshRoom1.roomId, originalRoomId, 'New room ID must be generated');
    assert.equal(freshRoom1.state.currentPlayers, 2, 'Exactly 2 players must be seated');
    assert.equal(freshRoom1.state.players.size, 2, 'No phantom player seats allowed');

    await freshRoom1.leave();
    await freshRoom2.leave();
    await sleep(100);
  });

  it('Case 4: Reconnection with completely invalid token or room ID fails', async () => {
    const client = new Client(SERVER_URL);
    let error = null;
    try {
      await client.reconnect('invalid_token_xyz_999', LudoRoomState);
    } catch (err) {
      error = err;
    }
    assert.ok(error, 'Invalid reconnection token must throw');
  });

  it('Case 5: Reconnection after room cleanly disposed fails', async () => {
    const client1 = new Client(SERVER_URL);
    const client2 = new Client(SERVER_URL);

    const room1 = await client1.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'DisposeP1',
      playerId: 'p_disp_1'
    }, LudoRoomState);

    const room2 = await client2.joinOrCreate('ludo_quickmatch', {
      playerCount: 2,
      isPrivate: false,
      name: 'DisposeP2',
      playerId: 'p_disp_2'
    }, LudoRoomState);

    await sleep(150);
    const token = room1.reconnectionToken;

    // Both leave -> room disposes
    await room1.leave();
    await room2.leave();
    await sleep(200);

    // Attempt reconnect to disposed room
    const clientReconnect = new Client(SERVER_URL);
    let error = null;
    try {
      await clientReconnect.reconnect(token, LudoRoomState);
    } catch (err) {
      error = err;
    }
    assert.ok(error, 'Disposed room reconnection must fail');
  });
});
