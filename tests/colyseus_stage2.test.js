const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { startColyseusServer } = require('../dist/colyseus/index');
const { Client } = require('@colyseus/sdk');
const { colyseusConfig } = require('../dist/colyseus/config/colyseusConfig');
const { createGameServer } = require('../dist/index');

const TEST_PORT = 2567;
const clientUrl = `ws://127.0.0.1:${TEST_PORT}`;
let colyseusInstance;

before(async () => {
  colyseusInstance = await startColyseusServer(TEST_PORT);
});

after(async () => {
  if (colyseusInstance) {
    await colyseusInstance.close();
  }
});

const getHealth = (port = TEST_PORT) =>
  new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/health`, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });

test('1. Server initialization & /health HTTP endpoint', async () => {
  const health = await getHealth(TEST_PORT);
  assert.strictEqual(health.status, 'ok');
  assert.strictEqual(health.port, TEST_PORT);
  assert.strictEqual(health.server, 'Colyseus Ludo Prototype');
});

test('2. Existing WebSocket & Colyseus coexistence verification', async () => {
  // Start existing production GameServer on custom test port 3999
  const existingServer = createGameServer({ port: 3999, authRequired: false, isProduction: false });
  await new Promise((resolve) => existingServer.server.listen(3999, '127.0.0.1', resolve));

  // Verify existing server responds to health endpoint
  const existingHealth = await getHealth(3999);
  assert.strictEqual(existingHealth.status, 'ok');

  // Verify Colyseus still healthy on 2567 simultaneously
  const colyseusHealth = await getHealth(TEST_PORT);
  assert.strictEqual(colyseusHealth.status, 'ok');

  // Close existing test instance cleanly
  await new Promise((resolve) => existingServer.close(resolve));
});

test('3. 2-Player Room: Creation, Seating, and Readiness', async () => {
  const client1 = new Client(clientUrl);
  const client2 = new Client(clientUrl);

  const room1 = await client1.create('ludo_2p', { name: 'Player 1 (Blue)' });
  assert.ok(room1.roomId);
  assert.ok(room1.reconnectionToken);

  const room2 = await client2.joinById(room1.roomId, { name: 'Player 2 (Green)' });
  assert.strictEqual(room1.roomId, room2.roomId);

  // Allow state sync to complete
  await new Promise((r) => setTimeout(r, 200));

  // Verify 2-Player canonical diagonal seating (Blue vs Green)
  const p1 = room1.state.players.get(room1.sessionId);
  const p2 = room1.state.players.get(room2.sessionId);
  assert.ok(p1, 'Player 1 exists in state');
  assert.ok(p2, 'Player 2 exists in state');
  assert.strictEqual(p1.color, 'blue');
  assert.strictEqual(p2.color, 'green');
  assert.strictEqual(room1.state.maxPlayers, 2);
  assert.strictEqual(room1.state.currentPlayers, 2);
  assert.strictEqual(room1.state.roomStatus, 'READY');

  // Both send PLAYER_READY
  room1.send('PLAYER_READY', {});
  room2.send('PLAYER_READY', {});
  await new Promise((r) => setTimeout(r, 200));

  assert.strictEqual(room1.state.roomStatus, 'ACTIVE_MATCH');
  assert.strictEqual(p1.isReady, true);
  assert.strictEqual(p2.isReady, true);

  await room1.leave();
  await room2.leave();
});

test('4. 3-Player Room: Canonical Seating Rotation', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);
  const c3 = new Client(clientUrl);

  const r1 = await c1.create('ludo_3p', { name: 'P1', playerCount: 3 });
  const r2 = await c2.joinById(r1.roomId, { name: 'P2' });
  const r3 = await c3.joinById(r1.roomId, { name: 'P3' });

  await new Promise((r) => setTimeout(r, 200));

  assert.strictEqual(r1.state.currentPlayers, 3);
  const colors = [
    r1.state.players.get(r1.sessionId).color,
    r1.state.players.get(r2.sessionId).color,
    r1.state.players.get(r3.sessionId).color,
  ];
  assert.deepStrictEqual(colors, ['blue', 'red', 'green']);

  await r1.leave();
  await r2.leave();
  await r3.leave();
});

test('5. 4-Player Room & Capacity Rejection (Full Room)', async () => {
  const clients = [new Client(clientUrl), new Client(clientUrl), new Client(clientUrl), new Client(clientUrl)];
  const r1 = await clients[0].create('ludo_4p', { name: 'Host', playerCount: 4 });
  const r2 = await clients[1].joinById(r1.roomId, { name: 'P2' });
  const r3 = await clients[2].joinById(r1.roomId, { name: 'P3' });
  const r4 = await clients[3].joinById(r1.roomId, { name: 'P4' });

  await new Promise((r) => setTimeout(r, 200));

  assert.strictEqual(r1.state.currentPlayers, 4);
  const colors = [
    r1.state.players.get(r1.sessionId).color,
    r1.state.players.get(r2.sessionId).color,
    r1.state.players.get(r3.sessionId).color,
    r1.state.players.get(r4.sessionId).color,
  ];
  assert.deepStrictEqual(colors, ['blue', 'red', 'green', 'yellow']);

  // Attempt 5th client join -> MUST be rejected with error
  const c5 = new Client(clientUrl);
  let rejected = false;
  try {
    await c5.joinById(r1.roomId, { name: 'P5' });
  } catch (err) {
    rejected = true;
  }
  assert.strictEqual(rejected, true, '5th client must be rejected from full 4P room');

  await Promise.all([r1, r2, r3, r4].map((r) => r.leave()));
});

test('6. Message Validation, PING/PONG, and Action Idempotency', async () => {
  const client = new Client(clientUrl);
  const room = await client.create('ludo_2p', { name: 'Tester' });

  // PING test
  let pongReceived = false;
  room.onMessage('PONG', (data) => {
    pongReceived = true;
    assert.ok(data.serverTime);
  });
  room.send('PING', { timestamp: Date.now() });

  // Action Idempotency test
  let ackCount = 0;
  let errorReceived = null;
  room.onMessage('ACTION_ACK', (data) => {
    ackCount++;
    assert.strictEqual(data.actionId, 'act_unique_001');
  });
  room.onMessage('ERROR', (err) => {
    errorReceived = err;
  });

  // Send valid action
  room.send('PLAYER_ACTION_TEST', { actionId: 'act_unique_001', payload: { tap: 1 } });
  await new Promise((r) => setTimeout(r, 200));

  assert.strictEqual(pongReceived, true, 'PONG must be received');
  assert.strictEqual(ackCount, 1, 'First action must receive ACK');

  // Send duplicate action
  room.send('PLAYER_ACTION_TEST', { actionId: 'act_unique_001', payload: { tap: 1 } });
  await new Promise((r) => setTimeout(r, 200));

  assert.strictEqual(ackCount, 1, 'Duplicate action must not trigger second ACK');
  assert.ok(errorReceived, 'Error message must be received on duplicate action');
  assert.strictEqual(errorReceived.code, 'ACTION_REJECTED');

  // Send malformed payload (non-object)
  errorReceived = null;
  room.send('PLAYER_ACTION_TEST', 'NOT_AN_OBJECT');
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(errorReceived, 'Error message must be received on malformed payload');
  assert.strictEqual(errorReceived.code, 'INVALID_PAYLOAD');

  await room.leave();
});

test('7. Disconnect and Reconnection within Grace Period', async () => {
  const client = new Client(clientUrl);
  const room = await client.create('ludo_2p', { name: 'DropTester' });
  const token = room.reconnectionToken;
  assert.ok(token, 'Room must provide reconnectionToken');

  // Force close socket without consented leave (code 4001 abnormal)
  if (room.connection && room.connection.transport && room.connection.transport.ws) {
    room.connection.transport.ws.close(4001);
  } else if (room.connection) {
    room.connection.close(4001);
  }
  await new Promise((r) => setTimeout(r, 400));

  // Reconnect using stored reconnection token
  const clientReconnect = new Client(clientUrl);
  const reconnectedRoom = await clientReconnect.reconnect(token);
  assert.strictEqual(reconnectedRoom.roomId, room.roomId);

  await new Promise((r) => setTimeout(r, 200));
  const player = reconnectedRoom.state.players.get(reconnectedRoom.sessionId);
  assert.ok(player);
  assert.strictEqual(player.isConnected, true);

  await reconnectedRoom.leave();
});

test('8. Grace Period Expiration & Bot Conversion', async () => {
  const origGrace = colyseusConfig.reconnectGracePeriodSec;
  colyseusConfig.reconnectGracePeriodSec = 1; // 1 second grace period for fast test

  const client1 = new Client(clientUrl);
  const client2 = new Client(clientUrl);

  const room1 = await client1.create('ludo_2p', { name: 'Player1' });
  const room2 = await client2.joinById(room1.roomId, { name: 'Player2' });

  const p1SessionId = room1.sessionId;

  // Force close Client 1 connection (code 4001 abnormal)
  if (room1.connection && room1.connection.transport && room1.connection.transport.ws) {
    room1.connection.transport.ws.close(4001);
  } else if (room1.connection) {
    room1.connection.close(4001);
  }

  // Wait 1.3 seconds for grace period (1s) to expire and trigger bot conversion
  await new Promise((r) => setTimeout(r, 1300));

  // Player 2 is still in the room and observes Player 1 converted to bot
  const p1InRoom2 = room2.state.players.get(p1SessionId);
  assert.ok(p1InRoom2, 'Player 1 should still exist in room as bot');
  assert.strictEqual(p1InRoom2.isBot, true, 'Player 1 must be marked as Bot');
  assert.ok(p1InRoom2.name.includes('(Bot)'), 'Player 1 name should indicate bot status');

  colyseusConfig.reconnectGracePeriodSec = origGrace;
  await room2.leave();
});

test('9. Resource & Memory Measurement', async () => {
  const mem = process.memoryUsage();
  console.log(`\n📊 [Stage 2 Resource Metrics]`);
  console.log(`   Heap Used:  ${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`);
  console.log(`   Heap Total: ${(mem.heapTotal / 1024 / 1024).toFixed(2)} MB`);
  console.log(`   RSS:        ${(mem.rss / 1024 / 1024).toFixed(2)} MB`);

  assert.ok(mem.rss / 1024 / 1024 < 250, 'Memory footprint must remain under 250 MB');
});
