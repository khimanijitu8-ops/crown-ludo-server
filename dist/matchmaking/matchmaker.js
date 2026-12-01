"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchmaker = exports.Matchmaker = exports.MATCHMAKING_TIMEOUT_MS = void 0;
const ws_1 = __importDefault(require("ws"));
const roomManager_1 = require("../rooms/roomManager");
exports.MATCHMAKING_TIMEOUT_MS = 20000; // 20 seconds
class Matchmaker {
    constructor() {
        this.queues = {
            2: [],
            3: [],
            4: [],
        };
    }
    enqueue(ws, playerId, name, playerCount) {
        if (![2, 3, 4].includes(playerCount)) {
            throw new Error('INVALID_PLAYER_COUNT: Player count must be 2, 3, or 4.');
        }
        // Idempotency: If already in queue, update socket and return current state without creating duplicates
        for (const count of [2, 3, 4]) {
            const existing = this.queues[count].find((item) => item.playerId === playerId || item.ws === ws);
            if (existing) {
                existing.ws = ws;
                existing.name = name;
                return { queued: true };
            }
        }
        const queue = this.queues[playerCount];
        const entry = {
            ws,
            playerId,
            name,
            playerCount,
            queuedAt: Date.now(),
        };
        // Schedule 20-second timeout for human search fallback
        entry.timeoutTimer = setTimeout(() => {
            this.handleQueueTimeout(entry);
        }, exports.MATCHMAKING_TIMEOUT_MS);
        if (typeof entry.timeoutTimer.unref === 'function') {
            entry.timeoutTimer.unref();
        }
        queue.push(entry);
        // Check if enough players to form a room
        if (queue.length >= playerCount) {
            const matched = queue.splice(0, playerCount);
            matched.forEach((item) => {
                if (item.timeoutTimer) {
                    clearTimeout(item.timeoutTimer);
                    item.timeoutTimer = undefined;
                }
            });
            const room = roomManager_1.roomManager.createRoom(undefined, playerCount, false);
            matched.forEach((item, idx) => {
                room.addClient(item.ws, item.playerId, item.name, idx === 0, false);
            });
            // Start game immediately
            const gameState = room.startGame();
            // Notify all matched players
            matched.forEach((item) => {
                const client = room.clients.get(item.playerId);
                const joinPayload = {
                    roomId: room.id,
                    roomCode: room.roomCode,
                    playerColor: client?.playerColor,
                    reconnectToken: client?.reconnectToken,
                    isHost: client?.isHost,
                    players: Array.from(room.clients.values()).map((c) => ({
                        playerId: c.playerId,
                        name: c.name,
                        color: c.playerColor,
                        isHost: c.isHost,
                        isBot: Boolean(c.isBot),
                    })),
                    serverGameState: gameState,
                    stateSeq: room.stateSeq,
                };
                if (item.ws.readyState === ws_1.default.OPEN) {
                    try {
                        item.ws.send(JSON.stringify({ event: 'ROOM_JOINED', type: 'ROOM_JOINED', payload: joinPayload }));
                        item.ws.send(JSON.stringify({ event: 'GAME_START', type: 'GAME_START', payload: joinPayload }));
                    }
                    catch { }
                }
            });
            return { queued: true, matchedRoom: room };
        }
        return { queued: true };
    }
    handleQueueTimeout(entry) {
        // Check if entry is still in queue
        const queue = this.queues[entry.playerCount];
        if (!queue)
            return;
        const idx = queue.findIndex((item) => item.playerId === entry.playerId && item.ws === entry.ws);
        if (idx === -1)
            return;
        if (entry.ws.readyState === ws_1.default.OPEN) {
            try {
                entry.ws.send(JSON.stringify({
                    event: 'MATCHMAKING_TIMEOUT',
                    type: 'MATCHMAKING_TIMEOUT',
                    payload: {
                        message: 'No online players found.',
                        timeoutSeconds: 20,
                        canPlayWithBot: true,
                        playerId: entry.playerId,
                        playerCount: entry.playerCount,
                    },
                }));
            }
            catch { }
        }
    }
    keepSearching(ws, playerId) {
        for (const count of [2, 3, 4]) {
            const existing = this.queues[count].find((item) => item.playerId === playerId || item.ws === ws);
            if (existing) {
                existing.ws = ws;
                if (existing.timeoutTimer) {
                    clearTimeout(existing.timeoutTimer);
                }
                existing.timeoutTimer = setTimeout(() => {
                    this.handleQueueTimeout(existing);
                }, exports.MATCHMAKING_TIMEOUT_MS);
                if (typeof existing.timeoutTimer.unref === 'function') {
                    existing.timeoutTimer.unref();
                }
                if (ws.readyState === ws_1.default.OPEN) {
                    try {
                        ws.send(JSON.stringify({
                            event: 'QUICK_MATCH_QUEUED',
                            type: 'QUICK_MATCH_QUEUED',
                            payload: {
                                position: 1,
                                queueSize: this.queues[count].length,
                                playerCount: count,
                                keepSearching: true,
                            },
                        }));
                    }
                    catch { }
                }
                return true;
            }
        }
        return false;
    }
    matchWithBot(ws, playerId, playerName = 'Player') {
        // 1. Atomically remove from any queue
        this.dequeue(ws, playerId);
        // 2. Concurrency guard: Ensure socket not already bound to a room
        const currentRoom = roomManager_1.roomManager.findRoomBySocket(ws);
        if (currentRoom) {
            return { matchedRoom: currentRoom };
        }
        // 3. Create authoritative 2-Player room
        const room = roomManager_1.roomManager.createRoom(undefined, 2, false);
        // 4. Add human client
        room.addClient(ws, playerId, playerName, true, false);
        // 5. Add server-controlled Bot client
        const botId = `bot_crown_${Math.floor(1000 + Math.random() * 9000)}`;
        const botName = 'Crown Bot 🤖';
        const dummyBotWs = {
            readyState: ws_1.default.CLOSED,
            send: () => { },
            on: () => { },
            close: () => { },
        };
        room.addClient(dummyBotWs, botId, botName, false, true);
        // 6. Start game immediately
        const gameState = room.startGame();
        // 7. Notify human client
        const client = room.clients.get(playerId);
        const joinPayload = {
            roomId: room.id,
            roomCode: room.roomCode,
            playerColor: client?.playerColor || 'blue',
            reconnectToken: client?.reconnectToken,
            isHost: true,
            players: [
                {
                    playerId: client?.playerId,
                    name: client?.name,
                    color: client?.playerColor || 'blue',
                    isHost: true,
                    isBot: false,
                },
                {
                    playerId: botId,
                    name: botName,
                    color: 'green',
                    isHost: false,
                    isBot: true,
                },
            ],
            serverGameState: gameState,
            stateSeq: room.stateSeq,
        };
        if (ws.readyState === ws_1.default.OPEN) {
            try {
                ws.send(JSON.stringify({ event: 'ROOM_JOINED', type: 'ROOM_JOINED', payload: joinPayload }));
                ws.send(JSON.stringify({ event: 'GAME_START', type: 'GAME_START', payload: joinPayload }));
            }
            catch { }
        }
        return { matchedRoom: room };
    }
    dequeue(wsOrPlayerId, optPlayerId) {
        let removed = false;
        for (const count of [2, 3, 4]) {
            const idx = this.queues[count].findIndex((item) => {
                if (typeof wsOrPlayerId === 'string') {
                    return item.playerId === wsOrPlayerId;
                }
                return item.ws === wsOrPlayerId || (optPlayerId && item.playerId === optPlayerId);
            });
            if (idx !== -1) {
                const item = this.queues[count][idx];
                if (item.timeoutTimer) {
                    clearTimeout(item.timeoutTimer);
                    item.timeoutTimer = undefined;
                }
                this.queues[count].splice(idx, 1);
                removed = true;
            }
        }
        return removed;
    }
    isInQueue(ws, playerId) {
        for (const count of [2, 3, 4]) {
            if (this.queues[count].some((item) => item.ws === ws || item.playerId === playerId)) {
                return true;
            }
        }
        return false;
    }
    getQueueSizes() {
        return {
            2: this.queues[2].length,
            3: this.queues[3].length,
            4: this.queues[4].length,
        };
    }
}
exports.Matchmaker = Matchmaker;
exports.matchmaker = new Matchmaker();
