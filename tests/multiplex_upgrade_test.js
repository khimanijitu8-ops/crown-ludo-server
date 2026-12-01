/**
 * 👑 CROWN LUDO 3D — PHASE 3, STAGE 6.1 & 6.2
 * ==============================================================================
 * Single-Port Multiplexing Proof-of-Concept Test Suite
 * Validates:
 * 1. Express + HTTP Server on a single ephemeral port
 * 2. Raw WebSocket (ws) handles '/' and non-colyseus upgrade paths
 * 3. Colyseus WebSocketTransport handles Colyseus room sessions ('sessionId=')
 * 4. Colyseus Client connects, joins room, exchanges messages on port P
 * 5. Raw ws client connects, exchanges messages on same port P
 * 6. Simultaneous concurrent operation with zero socket collisions
 * ==============================================================================
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const WebSocket = require('ws');
const { Server, Room } = require('colyseus');
const { WebSocketTransport } = require('@colyseus/ws-transport');
const { Client } = require('@colyseus/sdk');

class TestRoom extends Room {
  onCreate(options) {
    this.onMessage('ping', (client, message) => {
      client.send('pong', { reply: 'pong from colyseus' });
    });
  }
}

describe('Single-Port Multiplexing Architecture Test', () => {
  let httpServer;
  let testPort;
  let rawWss;
  let gameServer;
  let transport;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  before(async () => {
    const app = express();
    app.get('/health', (req, res) => res.json({ status: 'ok', server: 'crown-ludo' }));

    httpServer = http.createServer(app);

    // 1. Raw WebSocket Server (noServer mode)
    rawWss = new WebSocket.Server({ noServer: true });
    rawWss.on('connection', (ws) => {
      ws.send(JSON.stringify({ type: 'RAW_WS_WELCOME', protocol: 'legacy-ws' }));
      ws.on('message', (msg) => {
        ws.send(JSON.stringify({ type: 'RAW_WS_ECHO', data: msg.toString() }));
      });
    });

    // 2. Colyseus Transport with filter
    transport = new WebSocketTransport({
      noServer: true
    });
    
    // Attach Colyseus transport with filter matching Colyseus upgrades
    transport.attachToServer(httpServer, {
      filter: (req) => {
        return req.url && (req.url.includes('sessionId=') || req.url.startsWith('/colyseus'));
      }
    });

    gameServer = new Server({
      transport: transport
    });
    gameServer.define('test_multiplex_room', TestRoom);

    // 3. HTTP Server Upgrade Router:
    // If NOT matching Colyseus, route to rawWss
    httpServer.on('upgrade', (req, socket, head) => {
      const isColyseus = req.url && (req.url.includes('sessionId=') || req.url.startsWith('/colyseus'));
      if (!isColyseus) {
        rawWss.handleUpgrade(req, socket, head, (ws) => {
          rawWss.emit('connection', ws, req);
        });
      }
    });

    // Boot Colyseus matchmaker routes on the server
    await gameServer.listen(0, '127.0.0.1');
    testPort = httpServer.address().port;
    console.log(`[TEST SETUP] Multiplex Server active on port ${testPort}`);
  });

  after(async () => {
    try {
      if (gameServer) await gameServer.gracefullyShutdown();
    } catch (_) {}
    try {
      if (rawWss) rawWss.close();
    } catch (_) {}
    try {
      if (httpServer) {
        await new Promise((resolve) => httpServer.close(resolve));
      }
    } catch (_) {}
    console.log('[TEST CLEANUP] Multiplex Server shut down cleanly.');
    setTimeout(() => process.exit(0), 100);
  });

  it('1. HTTP health check responds on shared port', async () => {
    const res = await fetch(`http://127.0.0.1:${testPort}/health`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.status, 'ok');
    assert.equal(json.server, 'crown-ludo');
  });

  it('2. Raw WebSocket connects, receives welcome, and echoes messages', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${testPort}/`);
    
    const welcome = await new Promise((resolve) => {
      ws.on('message', (data) => {
        resolve(JSON.parse(data.toString()));
      });
    });
    assert.equal(welcome.type, 'RAW_WS_WELCOME');
    assert.equal(welcome.protocol, 'legacy-ws');

    ws.send('ping-raw');
    const echo = await new Promise((resolve) => {
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === 'RAW_WS_ECHO') resolve(parsed);
      });
    });
    assert.equal(echo.data, 'ping-raw');
    ws.close();
    await sleep(50);
  });

  it('3. Colyseus Client connects to the same port and joins room', async () => {
    const client = new Client(`ws://127.0.0.1:${testPort}`);
    const room = await client.joinOrCreate('test_multiplex_room');
    assert.ok(room.roomId, 'Room ID should exist');
    assert.ok(room.sessionId, 'Session ID should exist');

    const pongPromise = new Promise((resolve) => {
      room.onMessage('pong', (data) => resolve(data));
    });

    room.send('ping', { text: 'hello colyseus' });
    const pongMsg = await pongPromise;
    assert.equal(pongMsg.reply, 'pong from colyseus');

    // await room.leave();
    await sleep(50);
  });

  it('4. Simultaneous connections: Raw WS and Colyseus operate concurrently without interference', async () => {
    const rawWs = new WebSocket(`ws://127.0.0.1:${testPort}/`);
    const colyseusClient = new Client(`ws://127.0.0.1:${testPort}`);

    const rawReadyPromise = new Promise((resolve) => {
      rawWs.on('message', (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === 'RAW_WS_WELCOME') resolve(parsed);
      });
    });

    const room = await colyseusClient.joinOrCreate('test_multiplex_room');
    const rawWelcome = await rawReadyPromise;

    assert.equal(rawWelcome.type, 'RAW_WS_WELCOME');
    assert.ok(room.roomId);

    const rawEchoPromise = new Promise((resolve) => {
      rawWs.on('message', (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === 'RAW_WS_ECHO') resolve(parsed);
      });
    });

    const colyseusPongPromise = new Promise((resolve) => {
      room.onMessage('pong', (data) => resolve(data));
    });

    rawWs.send('concurrent-test');
    room.send('ping', {});

    const [rawEcho, colyseusPong] = await Promise.all([rawEchoPromise, colyseusPongPromise]);

    assert.equal(rawEcho.data, 'concurrent-test');
    assert.equal(colyseusPong.reply, 'pong from colyseus');

    rawWs.close();
    await room.leave();
    await sleep(50);
  });
});
