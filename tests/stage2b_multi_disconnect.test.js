const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { GameRoom } = require('../dist/rooms/room');

function createMockSocket() {
  const sent = [];
  return {
    readyState: 1, // WebSocket.OPEN
    sent,
    send(msg) {
      sent.push(JSON.parse(msg));
    },
    close() {},
  };
}

function setupStartedRoom(playerCount = 2, gracePeriodMs = 80, turnDurationMs = 5000) {
  const room = new GameRoom(`room_${Date.now()}_${Math.random()}`, 'CODE12', playerCount, false);
  room.gracePeriodMs = gracePeriodMs;
  room.turnDurationMs = turnDurationMs;
  const clients = [];
  for (let i = 0; i < playerCount; i++) {
    const ws = createMockSocket();
    const c = room.addClient(ws, `player_${i + 1}`, `P${i + 1}`, i === 0);
    clients.push(c);
  }
  room.startGame();
  // Clear initial GAME_START messages
  for (const c of clients) c.ws.sent.length = 0;
  return { room, clients };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Stage 2B: Per-Client Grace Timers & Multi-Disconnect Recovery', () => {
  test('A. Two simultaneous disconnects receive independent timers', () => {
    const { room, clients } = setupStartedRoom(2, 200);
    try {
      room.handleDisconnect(clients[0]);
      room.handleDisconnect(clients[1]);

      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.ok(clients[0].graceTimer, 'Player A must have an independent graceTimer');
      assert.ok(clients[1].graceTimer, 'Player B must have an independent graceTimer');
      assert.notStrictEqual(clients[0].graceTimer, clients[1].graceTimer);
      assert.equal(room.isTurnTimerPaused, true);
    } finally {
      room.closeRoom();
    }
  });

  test('B. A reconnects while B remains disconnected', () => {
    const { room, clients } = setupStartedRoom(2, 200);
    try {
      room.handleDisconnect(clients[0]);
      room.handleDisconnect(clients[1]);
      const bTimerBefore = clients[1].graceTimer;

      const wsA2 = createMockSocket();
      room.handleReconnect(wsA2, clients[0]);

      assert.equal(clients[0].isDisconnected, false);
      assert.equal(clients[0].graceTimer, null);
      assert.equal(clients[1].isDisconnected, true);
      assert.strictEqual(clients[1].graceTimer, bTimerBefore, 'Player B graceTimer must remain untouched');
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.equal(room.isTurnTimerPaused, true);
    } finally {
      room.closeRoom();
    }
  });

  test('C. B reconnects before A', () => {
    const { room, clients } = setupStartedRoom(2, 200);
    try {
      room.handleDisconnect(clients[0]);
      room.handleDisconnect(clients[1]);
      const aTimerBefore = clients[0].graceTimer;

      const wsB2 = createMockSocket();
      room.handleReconnect(wsB2, clients[1]);

      assert.equal(clients[1].isDisconnected, false);
      assert.equal(clients[1].graceTimer, null);
      assert.equal(clients[0].isDisconnected, true);
      assert.strictEqual(clients[0].graceTimer, aTimerBefore, 'Player A graceTimer must remain untouched');
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.equal(room.isTurnTimerPaused, true);
    } finally {
      room.closeRoom();
    }
  });

  test('D. One grace expires while another remains active', async () => {
    const { room, clients } = setupStartedRoom(2, 60);
    try {
      room.handleDisconnect(clients[0]);
      await wait(35);
      // Re-arm B with a longer timer by temporarily adjusting gracePeriodMs before B disconnects
      room.gracePeriodMs = 250;
      room.handleDisconnect(clients[1]);

      // Wait for A's 60ms grace to expire while B's 250ms is still active
      await wait(55);

      assert.equal(clients[0].isBot, true, 'Expired A must convert to bot');
      assert.equal(clients[0].reconnectToken, null);
      assert.equal(clients[1].isDisconnected, true, 'B must remain disconnected');
      assert.equal(clients[1].isBot, false, 'B must NOT be converted to bot');
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.equal(room.isTurnTimerPaused, true);
    } finally {
      room.closeRoom();
    }
  });

  test('E. Both reconnect before expiry and resume ACTIVE_MATCH', () => {
    const { room, clients } = setupStartedRoom(2, 200);
    try {
      room.handleDisconnect(clients[0]);
      room.handleDisconnect(clients[1]);

      room.handleReconnect(createMockSocket(), clients[0]);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.equal(room.isTurnTimerPaused, true);

      room.handleReconnect(createMockSocket(), clients[1]);
      assert.equal(room.lifecycleState, 'ACTIVE_MATCH');
      assert.equal(room.isTurnTimerPaused, false);
      assert.ok(room.turnTimer, 'Turn timer must resume once both humans reconnect');
    } finally {
      room.closeRoom();
    }
  });

  test('F. Four-player match with two disconnected players', () => {
    const { room, clients } = setupStartedRoom(4, 200);
    try {
      room.handleDisconnect(clients[0]);
      room.handleDisconnect(clients[2]);

      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.ok(clients[0].graceTimer);
      assert.ok(clients[2].graceTimer);
      assert.equal(clients[1].isDisconnected, false);
      assert.equal(clients[3].isDisconnected, false);

      room.handleReconnect(createMockSocket(), clients[0]);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.equal(room.isTurnTimerPaused, true);

      room.handleReconnect(createMockSocket(), clients[2]);
      assert.equal(room.lifecycleState, 'ACTIVE_MATCH');
      assert.equal(room.isTurnTimerPaused, false);
    } finally {
      room.closeRoom();
    }
  });

  test('G. Four-player match with three disconnected players', () => {
    const { room, clients } = setupStartedRoom(4, 200);
    try {
      room.handleDisconnect(clients[0]);
      room.handleDisconnect(clients[1]);
      room.handleDisconnect(clients[2]);

      assert.ok(clients[0].graceTimer);
      assert.ok(clients[1].graceTimer);
      assert.ok(clients[2].graceTimer);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');

      room.handleReconnect(createMockSocket(), clients[0]);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      room.handleReconnect(createMockSocket(), clients[1]);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      room.handleReconnect(createMockSocket(), clients[2]);
      assert.equal(room.lifecycleState, 'ACTIVE_MATCH');
      assert.equal(room.isTurnTimerPaused, false);
    } finally {
      room.closeRoom();
    }
  });

  test('H. A reconnects after B becomes a bot', async () => {
    const { room, clients } = setupStartedRoom(2, 50);
    try {
      room.handleDisconnect(clients[1]);
      await wait(80); // B expires and becomes bot
      assert.equal(clients[1].isBot, true);
      assert.equal(room.lifecycleState, 'ACTIVE_MATCH');

      room.handleDisconnect(clients[0]);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');

      room.handleReconnect(createMockSocket(), clients[0]);
      assert.equal(room.lifecycleState, 'ACTIVE_MATCH');
      assert.equal(clients[0].isBot, false);
      assert.equal(clients[1].isBot, true, 'B must remain a bot');
    } finally {
      room.closeRoom();
    }
  });

  test('I. Bot backfill and exactly-once bot turn scheduling', async () => {
    const { room, clients } = setupStartedRoom(2, 40);
    try {
      let scheduleCalls = 0;
      const origSchedule = room.checkAndScheduleBotTurn.bind(room);
      room.checkAndScheduleBotTurn = () => {
        scheduleCalls++;
        return origSchedule();
      };

      // Active player (P1 / blue) disconnects and expires -> converts to bot
      room.handleDisconnect(clients[0]);
      await wait(70);

      assert.equal(clients[0].isBot, true);
      assert.equal(room.lifecycleState, 'ACTIVE_MATCH');
      assert.equal(scheduleCalls, 1, 'Bot turn must be scheduled exactly once upon active-seat expiry');
    } finally {
      room.closeRoom();
    }
  });

  test('J. Room cleanup clears all grace timers', () => {
    const { room, clients } = setupStartedRoom(4, 200);
    room.handleDisconnect(clients[0]);
    room.handleDisconnect(clients[1]);
    room.handleDisconnect(clients[2]);

    room.cleanup();

    assert.equal(room.lifecycleState, 'FINISHED');
    assert.equal(clients[0].graceTimer, null);
    assert.equal(clients[1].graceTimer, null);
    assert.equal(clients[2].graceTimer, null);
    assert.equal(room.turnTimer, null);
    assert.equal(room.botTimer, null);
  });

  test('K. Turn timer never resumes prematurely while any human remains in grace', () => {
    const { room, clients } = setupStartedRoom(3, 200, 5000);
    try {
      room.handleDisconnect(clients[0]);
      const seqAfterPause = room.turnTimerSeq;
      room.handleDisconnect(clients[1]);
      room.handleReconnect(createMockSocket(), clients[0]);

      assert.equal(room.isTurnTimerPaused, true);
      assert.equal(room.turnTimer, null);
      assert.equal(room.turnTimerSeq, seqAfterPause, 'Turn timer sequence must not advance prematurely');
    } finally {
      room.closeRoom();
    }
  });

  // --- 6 Additional Mandatory Regression Checks ---

  test('REG-1: Reconnect after grace expiration has reconnectToken invalidated', async () => {
    const { room, clients } = setupStartedRoom(2, 40);
    try {
      const oldToken = clients[0].reconnectToken;
      assert.ok(oldToken);
      room.handleDisconnect(clients[0]);
      await wait(70);

      assert.equal(clients[0].reconnectToken, null);
      assert.equal(clients[0].previousToken, null);
      assert.equal(clients[0].sessionNonce, null);
    } finally {
      room.closeRoom();
    }
  });

  test('REG-2: Duplicate handleDisconnect() does not create duplicate timers', () => {
    const { room, clients } = setupStartedRoom(2, 200);
    try {
      room.handleDisconnect(clients[0]);
      const firstTimer = clients[0].graceTimer;
      const firstSeq = clients[0].graceTimerSeq;

      room.handleDisconnect(clients[0]);

      assert.strictEqual(clients[0].graceTimer, firstTimer);
      assert.equal(clients[0].graceTimerSeq, firstSeq);
    } finally {
      room.closeRoom();
    }
  });

  test('REG-3: Stale grace timer callback cannot convert a reconnected player into a bot', () => {
    const { room, clients } = setupStartedRoom(2, 200);
    try {
      room.handleDisconnect(clients[0]);
      const staleSeq = clients[0].graceTimerSeq;
      room.handleReconnect(createMockSocket(), clients[0]);

      // Simulate stale callback firing with old sequence
      room.handleGracePeriodExpiration(clients[0], staleSeq);

      assert.equal(clients[0].isBot, false);
      assert.equal(clients[0].isDisconnected, false);
      assert.ok(clients[0].reconnectToken);
    } finally {
      room.closeRoom();
    }
  });

  test('REG-4: RECONNECT_SUCCESS.remainingTurnTimeMs is accurate during another player grace period', async () => {
    const { room, clients } = setupStartedRoom(3, 300, 10000);
    try {
      room.handleDisconnect(clients[0]);
      const preservedRemaining = room.turnTimerRemainingMs;
      assert.ok(preservedRemaining > 9000);

      room.handleDisconnect(clients[1]);
      await wait(80);

      const wsA2 = createMockSocket();
      room.handleReconnect(wsA2, clients[0]);
      const msg = wsA2.sent.find((m) => m.event === 'RECONNECT_SUCCESS');
      assert.ok(msg, 'RECONNECT_SUCCESS must be sent');
      assert.equal(msg.payload.remainingTurnTimeMs, preservedRemaining);
    } finally {
      room.closeRoom();
    }
  });

  test('REG-5: Bot scheduling is blocked while any human remains disconnected', async () => {
    const { room, clients } = setupStartedRoom(3, 40);
    try {
      room.handleDisconnect(clients[0]); // P1 (active)
      room.gracePeriodMs = 250;
      room.handleDisconnect(clients[1]); // P2 (still disconnected)

      await wait(70); // P1 expires to bot, P2 still disconnected
      assert.equal(clients[0].isBot, true);
      assert.equal(room.lifecycleState, 'PLAYER_DISCONNECTED_GRACE');
      assert.equal(room.botTimer, null, 'Bot timer must NOT be scheduled while P2 is in grace');
    } finally {
      room.closeRoom();
    }
  });

  test('REG-6: closeRoom() during multiple active grace periods produces zero late callbacks', async () => {
    const { room, clients } = setupStartedRoom(4, 50);
    room.handleDisconnect(clients[0]);
    room.handleDisconnect(clients[1]);
    room.handleDisconnect(clients[2]);

    room.closeRoom();
    await wait(90);

    assert.equal(room.lifecycleState, 'FINISHED');
    assert.equal(clients[0].isBot, false);
    assert.equal(clients[1].isBot, false);
    assert.equal(clients[2].isBot, false);
  });
});
