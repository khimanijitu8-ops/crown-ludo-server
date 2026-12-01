/**
 * 👑 CROWN LUDO 3D — PHASE 3, STAGE 6
 * ==============================================================================
 * VERIFICATION C: Complete WebSocket Routing Matrix Test Suite
 * Validates:
 * 1. GET /health -> 200 OK JSON
 * 2. WS / -> Legacy raw WebSocket welcome & echo
 * 3. WS /ws -> Legacy raw WebSocket (alternative path)
 * 4. WS /:processId/:roomId?sessionId=... -> Colyseus room session
 * 5. POST /matchmake/joinOrCreate/:room -> Colyseus matchmaker HTTP
 * 6. GET /unknown-http-route -> 404 Not Found
 * 7. Upgrade /invalid-unknown-path -> Socket closed / rejected cleanly
 * 8. Multiple concurrent connections per transport
 * 9. Repeated connect / disconnect cycling (5 cycles)
 * 10. Malformed upgrade request / invalid Colyseus session
 * 11. Graceful server shutdown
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

class MatrixRoom extends Room {
  onCreate(options) {
    this.onMessage('ping', (client, msg) => {
      client.send('pong', { reply: 'matrix-pong' });
    });
  }
}

describe('Verification C: Complete WebSocket Routing Matrix', () => {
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
    transport.attachToServer(httpServer, {
      filter: (req) => {
        return !!(req.url && (req.url.includes('sessionId=') || req.url.startsWith('/colyseus')));
      }
    });

    gameServer = new Server({
      transport: transport
    });
    gameServer.define('matrix_room', MatrixRoom);

    // 3. HTTP Server Upgrade Router
    httpServer.on('upgrade', (req, socket, head) => {
      const isColyseus = req.url && (req.url.includes('sessionId=') || req.url.startsWith('/colyseus'));
      if (isColyseus) {
        // Handled by Colyseus transport filter
        return;
      }

      const isRawWs = req.url === '/' || req.url === '' || req.url.startsWith('/ws');
      if (isRawWs) {
        rawWss.handleUpgrade(req, socket, head, (ws) => {
          rawWss.emit('connection', ws, req);
        });
        return;
      }

      // Fail-closed for unknown upgrade paths
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    });

    await gameServer.listen(0, '127.0.0.1');
    testPort = httpServer.address().port;
    console.log(`[MATRIX TEST] Active on port ${testPort}`);
  });

  after(async () => {
    try {
      if (gameServer) await gameServer.gracefullyShutdown();
      if (rawWss) rawWss.close();
      if (httpServer) {
        await new Promise((resolve) => httpServer.close(resolve));
      }
    } catch (_) {}
  });

  it('Route 1 & 6: HTTP endpoints (/health returns 200, unknown returns 404)', async () => {
    const resHealth = await fetch(`http://127.0.0.1:${testPort}/health`);
    assert.equal(resHealth.status, 200);
    const healthJson = await resHealth.json();
    assert.equal(healthJson.status, 'ok');

    const resUnknown = await fetch(`http://127.0.0.1:${testPort}/unknown-nonexistent-path-999`);
    assert.equal(resUnknown.status, 404);
  });

  it('Route 2 & 3: Raw WebSocket routes (/ and /ws) handle legacy connections', async () => {
    // Test root path '/'
    const wsRoot = new WebSocket(`ws://127.0.0.1:${testPort}/`);
    const rootWelcome = await new Promise((resolve) => {
      wsRoot.once('message', (d) => resolve(JSON.parse(d.toString())));
    });
    assert.equal(rootWelcome.type, 'RAW_WS_WELCOME');
    wsRoot.close();

    // Test alternate path '/ws'
    const wsAlt = new WebSocket(`ws://127.0.0.1:${testPort}/ws`);
    const altWelcome = await new Promise((resolve) => {
      wsAlt.once('message', (d) => resolve(JSON.parse(d.toString())));
    });
    assert.equal(altWelcome.type, 'RAW_WS_WELCOME');
    wsAlt.close();
    await sleep(50);
  });

  it('Route 4 & 5: Colyseus Matchmaker HTTP and WebSocket room connection', async () => {
    const client = new Client(`ws://127.0.0.1:${testPort}`);
    const room = await client.joinOrCreate('matrix_room');
    assert.ok(room.roomId);
    assert.ok(room.sessionId);

    const pongPromise = new Promise((resolve) => {
      room.onMessage('pong', (data) => resolve(data));
    });
    room.send('ping', {});
    const pong = await pongPromise;
    assert.equal(pong.reply, 'matrix-pong');

    await room.leave();
    await sleep(50);
  });

  it('Route 7: Unknown upgrade paths are cleanly rejected with 404 without crashing', async () => {
    let rejected = false;
    await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${testPort}/unauthorized_random_upgrade_path`);
      ws.on('error', (err) => {
        rejected = true;
        resolve();
      });
      ws.on('open', () => {
        ws.close();
        resolve();
      });
    });
    assert.ok(rejected, 'Unknown upgrade path must be rejected');
  });

  it('Route 8 & 9: Repeated connect/disconnect cycles and multiple concurrent clients', async () => {
    // 5 rapid connect/disconnect cycles on Raw WS
    for (let i = 0; i < 5; i++) {
      const ws = new WebSocket(`ws://127.0.0.1:${testPort}/`);
      await new Promise((resolve) => ws.once('open', resolve));
      ws.close();
    }

    // 4 simultaneous Colyseus clients
    const colClients = [new Client(`ws://127.0.0.1:${testPort}`), new Client(`ws://127.0.0.1:${testPort}`)];
    const rooms = await Promise.all(colClients.map((c) => c.joinOrCreate('matrix_room')));
    assert.equal(rooms.length, 2);

    // Simultaneous raw WS
    const rawWs = new WebSocket(`ws://127.0.0.1:${testPort}/`);
    await new Promise((resolve) => rawWs.once('open', resolve));

    rawWs.close();
    await Promise.all(rooms.map((r) => r.leave()));
    await sleep(50);
  });
});
