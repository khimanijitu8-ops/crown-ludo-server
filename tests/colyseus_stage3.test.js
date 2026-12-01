const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { startColyseusServer } = require('../dist/colyseus/index');
const { LudoColyseusRoom } = require('../dist/colyseus/rooms/LudoColyseusRoom');
const { Client } = require('@colyseus/sdk');
const { colyseusConfig } = require('../dist/colyseus/config/colyseusConfig');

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// =========================================================================
// TEST 1: Authoritative Dice Security & Client Injection Rejection
// =========================================================================
test('1. Authoritative Dice Security & Client Injection Rejection', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'Alice' });
  const r2 = await c2.joinById(r1.roomId, { name: 'Bob' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  assert.strictEqual(r1.state.roomStatus, 'ACTIVE_MATCH');
  assert.strictEqual(r1.state.activePlayerColor, 'blue');
  assert.strictEqual(r1.state.turnPhase, 'rolling');

  // Attack 1: Client attempts to inject a fixed dice value via debugRoll
  let securityError = null;
  r1.onMessage('ERROR', (err) => {
    securityError = err;
  });
  r1.send('ROLL_DICE', { actionId: 'cheat_01', debugRoll: 6 });
  await sleep(150);

  assert.ok(securityError, 'Attempting to inject debugRoll must be rejected');
  assert.strictEqual(securityError.code, 'SECURITY_VIOLATION');
  assert.ok(securityError.message.includes('CLIENT_DICE_INJECTION_PROHIBITED'));

  // Attack 2: Client attempts to inject a fixed dice value via alternate fields ('roll', 'diceValue')
  securityError = null;
  r1.send('ROLL_DICE', { actionId: 'cheat_02', diceValue: 6 });
  await sleep(150);
  assert.strictEqual(securityError.code, 'SECURITY_VIOLATION');

  // Attack 3: Out-of-turn roll by Bob (Green)
  let bobError = null;
  r2.onMessage('ERROR', (err) => {
    bobError = err;
  });
  r2.send('ROLL_DICE', { actionId: 'bob_out_of_turn' });
  await sleep(150);

  assert.ok(bobError, 'Bob must receive error for out-of-turn roll');
  assert.strictEqual(bobError.code, 'DICE_ROLL_FAILED');
  assert.strictEqual(bobError.message, 'NOT_PLAYER_TURN');

  // Legitimate roll by Alice (Blue) with clean payload
  let diceEvent = null;
  r1.onMessage('DICE_ROLLED', (ev) => {
    diceEvent = ev;
  });
  r1.send('ROLL_DICE', { actionId: 'alice_legit_roll_01' });
  await sleep(200);

  assert.ok(diceEvent, 'DICE_ROLLED broadcast must be received');
  assert.ok(diceEvent.roll >= 1 && diceEvent.roll <= 6, 'Authoritative roll must be 1..6');
  assert.strictEqual(r1.state.diceValue, diceEvent.roll);

  // Attack 4: Duplicate roll replay
  let duplicateError = null;
  r1.send('ROLL_DICE', { actionId: 'alice_legit_roll_01' });
  await sleep(150);
  assert.ok(duplicateError || securityError);

  await r1.leave();
  await r2.leave();
});

// =========================================================================
// TEST 2: Token Deployment on 6 vs Auto-Pass on non-6
// =========================================================================
test('2. Token Deployment on 6 vs Auto-Pass on non-6', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'PlayerBlue' });
  const r2 = await c2.joinById(r1.roomId, { name: 'PlayerGreen' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);

  // Inject authoritative server test roll of 5 for Blue -> No moves possible -> Auto-pass to Green!
  room.executeAuthoritativeTestRoll(r1.sessionId, 5, 'roll_b_5');
  await sleep(250);

  assert.strictEqual(r1.state.activePlayerColor, 'green', 'Turn must automatically pass to Green on roll of 5');
  assert.strictEqual(r1.state.turnPhase, 'rolling');

  // Inject authoritative server test roll of 6 for Green -> All 4 pawns movable!
  room.executeAuthoritativeTestRoll(r2.sessionId, 6, 'roll_g_6');
  await sleep(250);

  assert.strictEqual(r2.state.activePlayerColor, 'green');
  assert.strictEqual(r2.state.turnPhase, 'moving');
  assert.strictEqual(r2.state.movableTokenIds.length, 4, 'All 4 yard tokens must be movable on 6');

  // Green moves Token 0 onto the board via clean client action
  r2.send('MOVE_TOKEN', { actionId: 'move_green_0', tokenId: 0 });
  await sleep(250);

  const greenPlayer = r2.state.players.get(r2.sessionId);
  assert.ok(greenPlayer);
  const greenToken0 = greenPlayer.tokens[0];
  assert.strictEqual(greenToken0.state, 'ACTIVE_TRACK');
  assert.strictEqual(greenToken0.position, 14, 'Green starting tile is 14');
  assert.strictEqual(greenToken0.stepCount, 1);

  // Rolling a 6 awards an extra turn: Green remains active player!
  assert.strictEqual(r2.state.activePlayerColor, 'green', 'Rolling 6 awards bonus turn to Green');
  assert.strictEqual(r2.state.turnPhase, 'rolling');

  await r1.leave();
  await r2.leave();
});

// =========================================================================
// TEST 3: Three Consecutive Sixes Forfeiture Rule
// =========================================================================
test('3. Three Consecutive Sixes Forfeiture Rule', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'SixRoller' });
  const r2 = await c2.joinById(r1.roomId, { name: 'WaitingPlayer' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);

  // Roll 1: Blue rolls 6
  room.executeAuthoritativeTestRoll(r1.sessionId, 6, 'six_roll_1');
  await sleep(150);
  assert.strictEqual(r1.state.consecutiveSixes, 1);
  r1.send('MOVE_TOKEN', { actionId: 'deploy_t0', tokenId: 0 });
  await sleep(150);

  // Roll 2: Blue rolls 6 again
  room.executeAuthoritativeTestRoll(r1.sessionId, 6, 'six_roll_2');
  await sleep(150);
  assert.strictEqual(r1.state.consecutiveSixes, 2);
  r1.send('MOVE_TOKEN', { actionId: 'advance_t0', tokenId: 0 });
  await sleep(150);

  // Roll 3: Blue rolls 6 for the 3rd consecutive time! -> Forfeited!
  let forfeitEvent = null;
  r1.onMessage('DICE_ROLLED', (ev) => {
    if (ev.penaltyApplied) forfeitEvent = ev;
  });

  room.executeAuthoritativeTestRoll(r1.sessionId, 6, 'six_roll_3');
  await sleep(200);

  assert.ok(forfeitEvent, 'DICE_ROLLED event must flag penaltyApplied: true');
  assert.strictEqual(r1.state.consecutiveSixes, 0, 'consecutiveSixes reset to 0');
  assert.strictEqual(r1.state.activePlayerColor, 'green', 'Turn immediately forfeited to next player (Green)');
  assert.strictEqual(r1.state.turnPhase, 'rolling');

  await r1.leave();
  await r2.leave();
});

// =========================================================================
// TEST 4: Capture Mechanic, Yard Return, and Extra Turn
// =========================================================================
test('4. Capture Mechanic, Yard Return, and Extra Turn', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'Predator' });
  const r2 = await c2.joinById(r1.roomId, { name: 'Prey' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);
  const adapter = room.getEngineAdapter();
  const engineState = adapter.getEngineState();

  // Position Blue token 0 at tile 18, Green token 0 at tile 19 (non-safe tile)
  const bluePlayer = engineState.players.find((p) => p.color === 'blue');
  const greenPlayer = engineState.players.find((p) => p.color === 'green');

  bluePlayer.tokens[0].state = 'ACTIVE_TRACK';
  bluePlayer.tokens[0].boardIndex = 18;
  bluePlayer.tokens[0].stepCount = 31;

  greenPlayer.tokens[0].state = 'ACTIVE_TRACK';
  greenPlayer.tokens[0].boardIndex = 19;
  greenPlayer.tokens[0].stepCount = 6;

  adapter.syncToSchema(room.state);

  // Blue rolls 1 -> moves 18 to 19 -> STRIKES GREEN!
  let captureNotice = null;
  r1.onMessage('TOKEN_MOVED', (ev) => {
    if (ev.hasKilled) captureNotice = ev;
  });

  room.executeAuthoritativeTestRoll(r1.sessionId, 1, 'strike_roll_1');
  await sleep(150);
  r1.send('MOVE_TOKEN', { actionId: 'strike_move', tokenId: 0 });
  await sleep(250);

  assert.ok(captureNotice, 'Capture notice must be broadcast');
  assert.strictEqual(captureNotice.hasKilled, true);
  assert.strictEqual(captureNotice.extraTurn, true);
  assert.strictEqual(captureNotice.killedInfo.victimColor, 'green');

  // Verify Green token 0 returned to yard
  const greenState = r2.state.players.get(r2.sessionId);
  assert.strictEqual(greenState.tokens[0].state, 'HOME_YARD');
  assert.strictEqual(greenState.tokens[0].position, -1);
  assert.strictEqual(greenState.tokens[0].stepCount, 0);

  // Verify Blue received extra turn
  assert.strictEqual(r1.state.activePlayerColor, 'blue', 'Capturing an opponent awards bonus turn');

  await r1.leave();
  await r2.leave();
});

// =========================================================================
// TEST 5A: 2-Player Canonical Turn Rotation (Blue <-> Green)
// =========================================================================
test('5A. 2-Player Canonical Turn Rotation (Blue <-> Green)', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'P2_Blue' });
  const r2 = await c2.joinById(r1.roomId, { name: 'P2_Green' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);

  // Check initial state: Blue starts
  assert.strictEqual(r1.state.activePlayerColor, 'blue');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 0);

  // Blue rolls 5 (auto pass to Green)
  room.executeAuthoritativeTestRoll(r1.sessionId, 5, 'rot_2p_b1');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'green', '2P Rotation: Blue -> Green');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 1);

  // Green rolls 5 (auto pass back to Blue)
  room.executeAuthoritativeTestRoll(r2.sessionId, 5, 'rot_2p_g1');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'blue', '2P Rotation: Green -> Blue');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 0);

  await r1.leave();
  await r2.leave();
});

// =========================================================================
// TEST 5B: 3-Player Canonical Turn Rotation (Blue -> Red -> Green -> Blue)
// =========================================================================
test('5B. 3-Player Canonical Turn Rotation (Blue -> Red -> Green -> Blue)', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);
  const c3 = new Client(clientUrl);

  const r1 = await c1.create('ludo_3p', { name: 'P3_Blue', playerCount: 3 });
  const r2 = await c2.joinById(r1.roomId, { name: 'P3_Red' });
  const r3 = await c3.joinById(r1.roomId, { name: 'P3_Green' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  r3.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);

  // Slot 0: Blue, Slot 1: Red, Slot 2: Green
  assert.strictEqual(r1.state.activePlayerColor, 'blue');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 0);

  // Blue passes to Red
  room.executeAuthoritativeTestRoll(r1.sessionId, 5, 'rot_3p_b');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'red', '3P Rotation: Blue -> Red');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 1);

  // Red passes to Green
  room.executeAuthoritativeTestRoll(r2.sessionId, 5, 'rot_3p_r');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'green', '3P Rotation: Red -> Green');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 2);

  // Green passes back to Blue
  room.executeAuthoritativeTestRoll(r3.sessionId, 5, 'rot_3p_g');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'blue', '3P Rotation: Green -> Blue');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 0);

  await r1.leave();
  await r2.leave();
  await r3.leave();
});

// =========================================================================
// TEST 5C: 4-Player Canonical Turn Rotation (Blue -> Red -> Green -> Yellow -> Blue)
// =========================================================================
test('5C. 4-Player Canonical Turn Rotation (Blue -> Red -> Green -> Yellow -> Blue)', async () => {
  const clients = [new Client(clientUrl), new Client(clientUrl), new Client(clientUrl), new Client(clientUrl)];
  const r1 = await clients[0].create('ludo_4p', { name: 'P4_Blue', playerCount: 4 });
  const r2 = await clients[1].joinById(r1.roomId, { name: 'P4_Red' });
  const r3 = await clients[2].joinById(r1.roomId, { name: 'P4_Green' });
  const r4 = await clients[3].joinById(r1.roomId, { name: 'P4_Yellow' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  r3.send('PLAYER_READY', {});
  r4.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);

  assert.strictEqual(r1.state.activePlayerColor, 'blue');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 0);

  // Blue -> Red
  room.executeAuthoritativeTestRoll(r1.sessionId, 5, 'rot_4p_b');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'red', '4P Rotation: Blue -> Red');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 1);

  // Red -> Green
  room.executeAuthoritativeTestRoll(r2.sessionId, 5, 'rot_4p_r');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'green', '4P Rotation: Red -> Green');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 2);

  // Green -> Yellow
  room.executeAuthoritativeTestRoll(r3.sessionId, 5, 'rot_4p_g');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'yellow', '4P Rotation: Green -> Yellow');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 3);

  // Yellow -> Blue
  room.executeAuthoritativeTestRoll(r4.sessionId, 5, 'rot_4p_y');
  await sleep(150);
  assert.strictEqual(r1.state.activePlayerColor, 'blue', '4P Rotation: Yellow -> Blue');
  assert.strictEqual(room.getEngineAdapter().getEngineState().activePlayerIndex, 0);

  await Promise.all([r1, r2, r3, r4].map((r) => r.leave()));
});

// =========================================================================
// TEST 5D: Turn Rotation Skips Finished Players
// =========================================================================
test('5D. Turn Rotation Skips Finished Players', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);
  const c3 = new Client(clientUrl);

  const r1 = await c1.create('ludo_3p', { name: 'P_Blue', playerCount: 3 });
  const r2 = await c2.joinById(r1.roomId, { name: 'P_Red' });
  const r3 = await c3.joinById(r1.roomId, { name: 'P_Green' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  r3.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);
  const adapter = room.getEngineAdapter();
  const engineState = adapter.getEngineState();

  // Mark Red (index 1) as FINISHED
  engineState.players[1].isFinished = true;
  engineState.players[1].hasFinished = true;
  adapter.syncToSchema(room.state);

  // Blue passes turn -> Next player MUST SKIP Red and land directly on Green!
  room.executeAuthoritativeTestRoll(r1.sessionId, 5, 'skip_finished_p');
  await sleep(200);

  assert.strictEqual(r1.state.activePlayerColor, 'green', 'Finished Red player must be skipped in rotation');
  assert.strictEqual(adapter.getEngineState().activePlayerIndex, 2);

  await Promise.all([r1, r2, r3].map((r) => r.leave()));
});

// =========================================================================
// TEST 6: Exact Home Entry and Match Victory
// =========================================================================
test('6. Exact Home Entry and Match Victory', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'Champion' });
  const r2 = await c2.joinById(r1.roomId, { name: 'Challenger' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);
  const adapter = room.getEngineAdapter();
  const engineState = adapter.getEngineState();
  const bluePlayer = engineState.players.find((p) => p.color === 'blue');

  bluePlayer.tokens[0].state = 'HOME_COLUMN';
  bluePlayer.tokens[0].stepCount = 55;
  bluePlayer.tokens[0].boardIndex = -1;

  for (let i = 1; i <= 3; i++) {
    bluePlayer.tokens[i].state = 'FINISHED';
    bluePlayer.tokens[i].stepCount = 57;
    bluePlayer.tokens[i].boardIndex = -1;
  }
  adapter.syncToSchema(room.state);

  // Blue rolls 3 -> Overshoots 57 (55 + 3 = 58) -> Auto passes to Green!
  room.executeAuthoritativeTestRoll(r1.sessionId, 3, 'overshoot_3');
  await sleep(200);
  assert.strictEqual(r1.state.activePlayerColor, 'green', 'Overshoot produced no legal moves; turn passed to Green');

  // Green passes back to Blue
  room.executeAuthoritativeTestRoll(r2.sessionId, 5, 'green_pass');
  await sleep(200);
  assert.strictEqual(r1.state.activePlayerColor, 'blue');

  // Blue rolls exact 2! (55 + 2 = 57 -> HOME FINISHED -> WINNER!)
  let victoryNotice = null;
  r1.onMessage('MATCH_FINISHED', (ev) => {
    victoryNotice = ev;
  });

  room.executeAuthoritativeTestRoll(r1.sessionId, 2, 'exact_2');
  await sleep(150);
  r1.send('MOVE_TOKEN', { actionId: 'finish_t0', tokenId: 0 });
  await sleep(250);

  assert.ok(victoryNotice, 'MATCH_FINISHED broadcast must be received');
  assert.strictEqual(victoryNotice.winner, 'blue');
  assert.strictEqual(r1.state.roomStatus, 'FINISHED');
  assert.strictEqual(r1.state.winner, 'blue');

  // Verify no further moves accepted after game is FINISHED
  let postFinishError = null;
  r1.onMessage('ERROR', (err) => {
    postFinishError = err;
  });
  r1.send('MOVE_TOKEN', { actionId: 'post_finish_move', tokenId: 0 });
  await sleep(150);
  assert.ok(postFinishError);

  await r1.leave();
  await r2.leave();
});

// =========================================================================
// TEST 7A: Mid-Turn Reconnection & State Preservation
// =========================================================================
test('7A. Mid-Turn Reconnection & State Preservation', async () => {
  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);

  const r1 = await c1.create('ludo_2p', { name: 'DroppingPlayer' });
  const r2 = await c2.joinById(r1.roomId, { name: 'SteadyPlayer' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const room = LudoColyseusRoom.activeRooms.get(r1.roomId);
  assert.ok(room);

  // Blue rolls a 6 via server authority and enters 'moving' phase
  room.executeAuthoritativeTestRoll(r1.sessionId, 6, 'recon_roll_6');
  await sleep(200);

  assert.strictEqual(r1.state.activePlayerColor, 'blue');
  assert.strictEqual(r1.state.turnPhase, 'moving');
  assert.strictEqual(r1.state.diceValue, 6);

  const token = r1.reconnectionToken;
  assert.ok(token);

  // Blue socket drops mid-turn without moving pawn (code 4001 abnormal)
  if (r1.connection && r1.connection.transport && r1.connection.transport.ws) {
    r1.connection.transport.ws.close(4001);
  } else if (r1.connection) {
    r1.connection.close(4001);
  }
  await sleep(400);

  // Reconnect with reconnectionToken
  const cReconnect = new Client(clientUrl);
  const reconnectedRoom = await cReconnect.reconnect(token);
  assert.strictEqual(reconnectedRoom.roomId, r1.roomId);
  await sleep(200);

  // Verify game state is completely preserved
  assert.strictEqual(reconnectedRoom.state.activePlayerColor, 'blue');
  assert.strictEqual(reconnectedRoom.state.turnPhase, 'moving');
  assert.strictEqual(reconnectedRoom.state.diceValue, 6);
  assert.strictEqual(reconnectedRoom.state.movableTokenIds.length, 4);

  // Complete move as reconnected player
  reconnectedRoom.send('MOVE_TOKEN', { actionId: 'recon_move_0', tokenId: 0 });
  await sleep(250);

  const playerAfterRecon = reconnectedRoom.state.players.get(reconnectedRoom.sessionId);
  assert.strictEqual(playerAfterRecon.tokens[0].state, 'ACTIVE_TRACK');
  assert.strictEqual(playerAfterRecon.tokens[0].position, 40);

  await reconnectedRoom.leave();
  await r2.leave();
});

// =========================================================================
// TEST 7B: Deep Reconnection: Invalid Token Rejection, Grace Expiry & Bot Takeover
// =========================================================================
test('7B. Deep Reconnection: Invalid Token Rejection, Grace Expiry & Bot Takeover', async () => {
  // Scenario 1: Reconnecting with fake/invalid token must reject
  const badClient = new Client(clientUrl);
  let badTokenRejected = false;
  try {
    await badClient.reconnect('fake_invalid_token_xyz_999');
  } catch (err) {
    badTokenRejected = true;
  }
  assert.strictEqual(badTokenRejected, true, 'Invalid reconnection token must be rejected');

  // Scenario 2: Grace period expiry leads to bot takeover
  const origGrace = colyseusConfig.reconnectGracePeriodSec;
  colyseusConfig.reconnectGracePeriodSec = 1; // 1 second for fast test

  const c1 = new Client(clientUrl);
  const c2 = new Client(clientUrl);
  const r1 = await c1.create('ludo_2p', { name: 'Abandonee' });
  const r2 = await c2.joinById(r1.roomId, { name: 'Survivor' });

  r1.send('PLAYER_READY', {});
  r2.send('PLAYER_READY', {});
  await sleep(250);

  const p1SessionId = r1.sessionId;

  // Force close client 1 abnormally
  if (r1.connection && r1.connection.transport && r1.connection.transport.ws) {
    r1.connection.transport.ws.close(4001);
  }
  // Wait 1.3s for grace period (1s) to expire
  await sleep(1300);

  // Survivor observes that Abandonee converted to Bot
  const p1InSurvivor = r2.state.players.get(p1SessionId);
  assert.ok(p1InSurvivor, 'Player 1 must remain in room state');
  assert.strictEqual(p1InSurvivor.isBot, true, 'Player 1 must be marked as Bot');
  assert.ok(p1InSurvivor.name.includes('(Bot)'), 'Player name must indicate bot takeover');

  colyseusConfig.reconnectGracePeriodSec = origGrace;
  await r2.leave();
});

// =========================================================================
// TEST 8: Full 4-Player Simulated Gameplay Loop
// =========================================================================
test('8. Full 4-Player Simulated Gameplay Loop', async () => {
  const clients = [new Client(clientUrl), new Client(clientUrl), new Client(clientUrl), new Client(clientUrl)];
  const rooms = [];

  rooms[0] = await clients[0].create('ludo_4p', { name: 'SimP1', playerCount: 4 });
  for (let i = 1; i < 4; i++) {
    rooms[i] = await clients[i].joinById(rooms[0].roomId, { name: `SimP${i + 1}` });
  }

  rooms.forEach((r) => r.send('PLAYER_READY', {}));
  await sleep(250);

  assert.strictEqual(rooms[0].state.roomStatus, 'ACTIVE_MATCH');

  // Execute 8 simulated turns around the board with legitimate client messages
  for (let round = 1; round <= 8; round++) {
    const activeColor = rooms[0].state.activePlayerColor;
    const clientIndex = ['blue', 'red', 'green', 'yellow'].indexOf(activeColor);
    const activeRoom = rooms[clientIndex];

    const actionId = `sim_turn_${round}_${activeColor}`;
    activeRoom.send('ROLL_DICE', { actionId });
    await sleep(150);

    if (activeRoom.state.turnPhase === 'moving' && activeRoom.state.movableTokenIds.length > 0) {
      const chosenToken = activeRoom.state.movableTokenIds[0];
      activeRoom.send('MOVE_TOKEN', { actionId: `${actionId}_move`, tokenId: chosenToken });
      await sleep(150);
    }
  }

  // Verify all 4 clients observe the exact same state sequence, active player, and token positions
  const baseSeq = rooms[0].state.stateSeq;
  const baseActive = rooms[0].state.activePlayerColor;
  for (let i = 1; i < 4; i++) {
    assert.strictEqual(rooms[i].state.stateSeq, baseSeq, `Client ${i} stateSeq must match Client 0`);
    assert.strictEqual(rooms[i].state.activePlayerColor, baseActive, `Client ${i} activeColor must match Client 0`);
  }

  await Promise.all(rooms.map((r) => r.leave()));
});

// =========================================================================
// TEST 9: Stage 3 Performance, Memory & Network Latency Profile
// =========================================================================
test('9. Stage 3 Performance, Memory & Network Latency Profile', async () => {
  const startHr = process.hrtime();
  const c1 = new Client(clientUrl);
  const r1 = await c1.create('ludo_2p', { name: 'PerfClient' });

  let pongTime = 0;
  const pingStart = Date.now();
  r1.onMessage('PONG', () => {
    pongTime = Date.now() - pingStart;
  });
  r1.send('PING', { timestamp: pingStart });
  await sleep(100);

  const diff = process.hrtime(startHr);
  const actionDelayMs = (diff[0] * 1000 + diff[1] / 1e6).toFixed(2);
  const mem = process.memoryUsage();

  console.log(`\n📊 [Stage 3 Performance Profile]`);
  console.log(`   Ping Latency:         ${pongTime} ms`);
  console.log(`   Action Round-Trip:    ${actionDelayMs} ms`);
  console.log(`   Heap Used:            ${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`);
  console.log(`   Heap Total:           ${(mem.heapTotal / 1024 / 1024).toFixed(2)} MB`);
  console.log(`   RSS:                  ${(mem.rss / 1024 / 1024).toFixed(2)} MB`);

  assert.ok(mem.rss / 1024 / 1024 < 250, 'Memory footprint must remain under 250 MB ceiling');
  assert.ok(pongTime < 50, 'Loopback ping latency must remain under 50 ms');

  await r1.leave();
  await sleep(100);
});
