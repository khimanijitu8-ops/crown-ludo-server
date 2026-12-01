const test = require('node:test');
const assert = require('node:assert');
const { matchmaker } = require('../dist/matchmaking/matchmaker');
const { roomManager } = require('../dist/rooms/roomManager');
const { GameRoom } = require('../dist/rooms/room');

function createMockSocket() {
  const sent = [];
  return {
    readyState: 1, // WebSocket.OPEN
    send: (data) => sent.push(JSON.parse(data)),
    sent,
    close: () => {},
  };
}

test('1. Reliable Human Quick Match (2-Player pairing & Seat Assignment)', (t) => {
  const ws1 = createMockSocket();
  const ws2 = createMockSocket();

  // Player 1 queues
  const res1 = matchmaker.enqueue(ws1, 'player_h1', 'Player One', 2);
  assert.strictEqual(res1.queued, true);
  assert.strictEqual(res1.matchedRoom, undefined);
  assert.strictEqual(matchmaker.queues[2].length, 1);

  // Player 2 queues -> Match formed!
  const res2 = matchmaker.enqueue(ws2, 'player_h2', 'Player Two', 2);
  assert.strictEqual(res2.queued, true);
  assert.ok(res2.matchedRoom);
  assert.strictEqual(matchmaker.queues[2].length, 0);

  // Both received ROOM_JOINED and GAME_START
  const p1Events = ws1.sent.map((m) => m.event);
  const p2Events = ws2.sent.map((m) => m.event);
  assert.ok(p1Events.includes('ROOM_JOINED'));
  assert.ok(p1Events.includes('GAME_START'));
  assert.ok(p2Events.includes('ROOM_JOINED'));
  assert.ok(p2Events.includes('GAME_START'));

  const p1Start = ws1.sent.find((m) => m.event === 'GAME_START').payload;
  const p2Start = ws2.sent.find((m) => m.event === 'GAME_START').payload;

  assert.strictEqual(p1Start.roomId, p2Start.roomId);
  assert.strictEqual(p1Start.playerColor, 'blue');
  assert.strictEqual(p2Start.playerColor, 'green');
  assert.strictEqual(res2.matchedRoom.serverGameState.players[0].name, 'Player One');
  assert.strictEqual(res2.matchedRoom.serverGameState.players[1].name, 'Player Two');

  res2.matchedRoom.cleanup();
});

test('2. Idempotency: Duplicate Queue Requests prevent duplicate entries', (t) => {
  const ws = createMockSocket();
  matchmaker.dequeue('player_idem');

  const res1 = matchmaker.enqueue(ws, 'player_idem', 'Idempotent Player', 2);
  assert.strictEqual(res1.queued, true);
  assert.strictEqual(matchmaker.queues[2].length, 1);

  // Repeated tap with same playerId
  const res2 = matchmaker.enqueue(ws, 'player_idem', 'Idempotent Player', 2);
  assert.strictEqual(res2.queued, true);
  assert.strictEqual(matchmaker.queues[2].length, 1, 'Queue must not grow on duplicate tap');

  matchmaker.dequeue('player_idem');
  assert.strictEqual(matchmaker.queues[2].length, 0);
});

test('3. Matchmaking Cancellation safely cleans up queue', (t) => {
  const ws = createMockSocket();
  matchmaker.enqueue(ws, 'player_cancel', 'Cancelling Player', 2);
  assert.strictEqual(matchmaker.isInQueue(ws, 'player_cancel'), true);

  const removed = matchmaker.dequeue(ws, 'player_cancel');
  assert.strictEqual(removed, true);
  assert.strictEqual(matchmaker.isInQueue(ws, 'player_cancel'), false);
  assert.strictEqual(matchmaker.queues[2].length, 0);
});

test('4. Bot Fallback: matchWithBot creates valid authoritative bot match', (t) => {
  const ws = createMockSocket();
  const res = matchmaker.matchWithBot(ws, 'player_solo', 'Solo Human');
  assert.ok(res.matchedRoom);

  const room = res.matchedRoom;
  assert.strictEqual(room.clients.size, 2);
  assert.strictEqual(room.lifecycleState, 'ACTIVE_MATCH');

  const humanClient = room.clients.get('player_solo');
  assert.strictEqual(humanClient.name, 'Solo Human');
  assert.strictEqual(humanClient.playerColor, 'blue');
  assert.strictEqual(humanClient.isBot, false);

  const botPlayer = room.serverGameState.players.find((p) => p.isBot);
  assert.ok(botPlayer);
  assert.strictEqual(botPlayer.color, 'green');
  assert.ok(botPlayer.name.includes('Crown Bot'));

  const startMsg = ws.sent.find((m) => m.event === 'GAME_START').payload;
  assert.strictEqual(startMsg.playerColor, 'blue');
  assert.strictEqual(startMsg.players.length, 2);
  assert.strictEqual(startMsg.players[1].isBot, true);

  room.cleanup();
});

test('5. Server-Controlled Bot AI: Schedules and executes proactive turns', async (t) => {
  const ws = createMockSocket();
  const res = matchmaker.matchWithBot(ws, 'player_bot_test', 'Human Challenger');
  const room = res.matchedRoom;

  // Turn 1 is Blue (Human). Force-pass to Green (Bot) to test proactive bot AI turn
  room.serverGameState.activePlayerIndex = 1; // Green's turn
  room.checkAndScheduleBotTurn();

  // Wait 1.4 seconds for bot roll and move
  await new Promise((resolve) => setTimeout(resolve, 1400));

  // Verify that bot rolled dice and emitted DICE_ROLLED
  const botDiceMsg = ws.sent.find((m) => m.event === 'DICE_ROLLED' && m.payload.playerColor === 'green');
  assert.ok(botDiceMsg, 'Bot must execute an authoritative dice roll');
  assert.ok(botDiceMsg.payload.rollValue >= 1 && botDiceMsg.payload.rollValue <= 6);

  room.cleanup();
});

test('6. Concurrency Simulation: 10, 25, and 50 simultaneous players', (t) => {
  // Clear any existing queues
  matchmaker.queues[2] = [];

  // Subtest A: 10 concurrent players -> exactly 5 rooms formed
  const rooms10 = [];
  for (let i = 0; i < 10; i++) {
    const ws = createMockSocket();
    const result = matchmaker.enqueue(ws, `sim_p10_${i}`, `Player ${i}`, 2);
    if (result.matchedRoom) rooms10.push(result.matchedRoom);
  }
  assert.strictEqual(rooms10.length, 5, '10 players must yield exactly 5 matched rooms');
  assert.strictEqual(matchmaker.queues[2].length, 0, 'Queue must be empty after even matching');
  rooms10.forEach((r) => r.cleanup());

  // Subtest B: 25 concurrent players -> exactly 12 rooms formed, 1 waiting
  const rooms25 = [];
  for (let i = 0; i < 25; i++) {
    const ws = createMockSocket();
    const result = matchmaker.enqueue(ws, `sim_p25_${i}`, `Player ${i}`, 2);
    if (result.matchedRoom) rooms25.push(result.matchedRoom);
  }
  assert.strictEqual(rooms25.length, 12, '25 players must yield exactly 12 matched rooms');
  assert.strictEqual(matchmaker.queues[2].length, 1, '1 player must remain in queue waiting');
  rooms25.forEach((r) => r.cleanup());
  matchmaker.queues[2] = [];

  // Subtest C: 50 concurrent players -> exactly 25 rooms formed, 0 waiting
  const rooms50 = [];
  for (let i = 0; i < 50; i++) {
    const ws = createMockSocket();
    const result = matchmaker.enqueue(ws, `sim_p50_${i}`, `Player ${i}`, 2);
    if (result.matchedRoom) rooms50.push(result.matchedRoom);
  }
  assert.strictEqual(rooms50.length, 25, '50 players must yield exactly 25 matched rooms');
  assert.strictEqual(matchmaker.queues[2].length, 0);
  rooms50.forEach((r) => r.cleanup());
  setTimeout(() => process.exit(0), 100);
});
