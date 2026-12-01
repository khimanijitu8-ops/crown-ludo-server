/**
 * 👑 CROWN LUDO 3D — PHASE 3, STAGE 6.4
 * ==============================================================================
 * SINGLE-PORT INTEGRATION TEST SUITE
 * Validates unified single-port createGameServer() from server/src/index.ts
 * ==============================================================================
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { Client } = require('@colyseus/sdk');
const { createGameServer } = require('../dist/index');

describe('Stage 6.4: Single-Port Server Multiplexing & Colyseus Integration', () => {
  let serverInstance;
  let testPort;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  before(async () => {
    // Instantiate unified single-port server on random ephemeral port
    serverInstance = createGameServer({
      port: 0,
      authRequired: false,
      isProduction: false,
    });

    await new Promise((resolve) => {
      serverInstance.server.listen(0, '127.0.0.1', () => {
        testPort = serverInstance.server.address().port;
        console.log(`[STAGE 6.4 TEST] Single-port server active on http://127.0.0.1:${testPort}`);
        resolve();
      });
    });
  });

  after(async () => {
    await sleep(150);
    if (serverInstance) {
      await new Promise((resolve) => {
        serverInstance.close(() => resolve());
      });
    }
  });

  it('1. HTTP /health returns 200 OK with server status', async () => {
    const res = await fetch(`http://127.0.0.1:${testPort}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.status === 'OK' || body.status === 'ok');
  });

  it('2. HTTP /api/config/multiplayer-mode exposes single-port engine flag', async () => {
    const res = await fetch(`http://127.0.0.1:${testPort}/api/config/multiplayer-mode`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.singlePort, true);
    assert.equal(body.activeEngine, 'COLYSEUS');
    assert.equal(body.fallbackEngine, 'LEGACY_WS');
    assert.equal(body.colyseusAvailable, true);
  });

  it('3. Colyseus Matchmaker HTTP endpoint creates room on same port', async () => {
    const res = await fetch(`http://127.0.0.1:${testPort}/matchmake/joinOrCreate/ludo_2p`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.roomId);
    assert.ok(body.sessionId);
    assert.equal(body.name, 'ludo_2p');
  });

  it('4. Colyseus WebSocket Client joins room and receives state on same port', async () => {
    const client = new Client(`ws://127.0.0.1:${testPort}`);
    const room = await client.joinOrCreate('ludo_2p', { name: 'Player Colyseus' });
    assert.ok(room.roomId);
    assert.ok(room.sessionId);

    // Verify ping/pong over Colyseus
    const pongPromise = new Promise((resolve) => {
      room.onMessage('PONG', (data) => resolve(data));
    });
    room.send('PING', { timestamp: Date.now() });
    const pong = await pongPromise;
    assert.ok(pong.serverTime);

    await room.leave();
    await sleep(50);
  });

  it('5. Legacy raw WebSocket connects on root / and /ws on same port', async () => {
    // Test root /
    const wsRoot = new WebSocket(`ws://127.0.0.1:${testPort}/`);
    await new Promise((resolve, reject) => {
      wsRoot.once('open', resolve);
      wsRoot.once('error', reject);
    });
    const pongRootPromise = new Promise((resolve) => {
      wsRoot.once('message', (d) => resolve(JSON.parse(d.toString())));
    });
    wsRoot.send(JSON.stringify({ type: 'PING', payload: { clientTime: Date.now() } }));
    const pongRoot = await pongRootPromise;
    assert.equal(pongRoot.type, 'PONG');
    wsRoot.close();

    // Test /ws
    const wsAlt = new WebSocket(`ws://127.0.0.1:${testPort}/ws`);
    await new Promise((resolve, reject) => {
      wsAlt.once('open', resolve);
      wsAlt.once('error', reject);
    });
    const pongAltPromise = new Promise((resolve) => {
      wsAlt.once('message', (d) => resolve(JSON.parse(d.toString())));
    });
    wsAlt.send(JSON.stringify({ type: 'PING', payload: { clientTime: Date.now() } }));
    const pongAlt = await pongAltPromise;
    assert.equal(pongAlt.type, 'PONG');
    wsAlt.close();
    await sleep(50);
  });

  it('6. Unknown WebSocket upgrade paths fail-closed with 404', async () => {
    let rejected = false;
    await new Promise((resolve) => {
      const client = new WebSocket(`ws://127.0.0.1:${testPort}/unauthorized-unknown-path`);
      client.on('error', (_err) => {
        rejected = true;
        try { client.terminate(); } catch (_) {}
        resolve();
      });
      client.on('open', () => {
        try { client.close(); } catch (_) {}
        resolve();
      });
    });
    assert.equal(rejected, true, 'Unknown upgrade path must be rejected with error');
    await sleep(50);
  });

  it('7. Free-to-Play Security: Non-zero entry fee is rejected with 400', async () => {
    const res = await fetch(`http://127.0.0.1:${testPort}/matchmake/create/ludo_2p`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryFee: 100 }), // Illegal cash entry fee
    });
    const errText = await res.text();
    assert.ok(res.status >= 400, `Expected status >= 400, got ${res.status} (${errText})`);
    await sleep(50);
  });
});
