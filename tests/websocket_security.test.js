/**
 * 👑 CROWN LUDO 3D — WEBSOCKET SECURITY & MAXPAYLOAD REGRESSION TESTS
 * Validates SEC-01 remediation: 16KB maxPayload enforcement and legitimate message processing.
 */

const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('../node_modules/ws');
const { createGameServer } = require('../dist/index');
const { config } = require('../dist/config');

test('SEC-01 Regression: Oversized WebSocket Frame (>16KB) Terminated with Code 1009', async (t) => {
  const TEST_PORT = 8094;
  config.maxConnectionsPerIp = 50;
  const serverInstance = createGameServer({ port: TEST_PORT, authRequired: false, isProduction: false });

  await new Promise((resolve) => serverInstance.server.listen(TEST_PORT, '127.0.0.1', resolve));

  try {
    const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}`);
    let closedCode = null;

    await new Promise((resolve, reject) => {
      ws.on('open', () => {
        // Send oversized frame: 24KB
        const oversized = 'Z'.repeat(24 * 1024);
        ws.send(JSON.stringify({ action: 'CHAT_MESSAGE', payload: { text: oversized } }));
      });

      ws.on('close', (code) => {
        closedCode = code;
        resolve();
      });

      ws.on('error', () => {
        // Expected on client when server forcibly terminates with 1009
      });

      setTimeout(() => reject(new Error('Timeout waiting for socket termination')), 5000);
    });

    assert.strictEqual(closedCode, 1009, 'Server must terminate connection exceeding 16KB with code 1009 (Message Too Big)');
  } finally {
    await new Promise((resolve) => serverInstance.close(resolve));
  }
});

test('SEC-01 Regression: Valid Sized Frames (<16KB) Accepted and Processed Normal Flow', async (t) => {
  const TEST_PORT = 8095;
  config.maxConnectionsPerIp = 50;
  const serverInstance = createGameServer({ port: TEST_PORT, authRequired: false, isProduction: false });

  await new Promise((resolve) => serverInstance.server.listen(TEST_PORT, '127.0.0.1', resolve));

  try {
    const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}`);
    const receivedEvents = [];

    await new Promise((resolve, reject) => {
      ws.on('open', () => {
        // Send standard PING frame (~50 bytes)
        ws.send(JSON.stringify({ action: 'PING', payload: { timestamp: Date.now() } }));
      });

      ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
        receivedEvents.push(msg.event);
        if (msg.event === 'PONG') {
          // Send 2KB message (well within 16KB limit)
          const validChat = 'Hello Monarch! '.repeat(100);
          ws.send(JSON.stringify({ action: 'CHAT_MESSAGE', payload: { text: validChat } }));
          setTimeout(() => {
            ws.close();
            resolve();
          }, 300);
        }
      });

      ws.on('error', (err) => reject(err));
      setTimeout(() => reject(new Error('Timeout waiting for valid message processing')), 5000);
    });

    assert.ok(receivedEvents.includes('PONG'), 'Valid PING frame must receive PONG reply');
  } finally {
    await new Promise((resolve) => serverInstance.close(resolve));
  }
});

test('SEC-01 Regression: Complete Quick Match & Dice Roll under 16KB Payload Cap', async (t) => {
  const TEST_PORT = 8096;
  config.maxConnectionsPerIp = 50;
  const serverInstance = createGameServer({ port: TEST_PORT, authRequired: false, isProduction: false });

  await new Promise((resolve) => serverInstance.server.listen(TEST_PORT, '127.0.0.1', resolve));

  try {
    const ws1 = new WebSocket(`ws://127.0.0.1:${TEST_PORT}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${TEST_PORT}`);

    await Promise.all([
      new Promise(r => ws1.on('open', r)),
      new Promise(r => ws2.on('open', r))
    ]);

    let matchedRoomId = null;

    const waitFor = (ws, eventName) => new Promise((resolve) => {
      const handler = (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.event === eventName) {
          ws.removeListener('message', handler);
          resolve(msg);
        }
      };
      ws.on('message', handler);
    });

    // P1 & P2 enqueue
    ws1.send(JSON.stringify({ action: 'QUICK_MATCH', payload: { name: 'Player1', playerId: 'p1', playerCount: 2 } }));
    ws2.send(JSON.stringify({ action: 'QUICK_MATCH', payload: { name: 'Player2', playerId: 'p2', playerCount: 2 } }));

    const startEvt = await waitFor(ws1, 'GAME_START');
    matchedRoomId = startEvt.payload.roomId;
    assert.ok(matchedRoomId, 'Match must be created successfully');

    // P1 rolls dice
    ws1.send(JSON.stringify({ action: 'ROLL_DICE', payload: {} }));
    const rollEvt = await waitFor(ws1, 'DICE_ROLLED');
    assert.ok(rollEvt.payload.rolledValue >= 1 && rollEvt.payload.rolledValue <= 6);

    ws1.close();
    ws2.close();
  } finally {
    await new Promise((resolve) => serverInstance.close(resolve));
  }
});
