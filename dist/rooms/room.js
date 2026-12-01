"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GameRoom = void 0;
const ws_1 = __importDefault(require("ws"));
const crypto_1 = __importDefault(require("crypto"));
const ludoEngine = __importStar(require("../engine/ludoEngine"));
const diceValidator_1 = require("../engine/diceValidator");
const config_1 = require("../config");
class GameRoom {
    constructor(id, roomCode, playerCount = 2, isPrivate = true) {
        this.lifecycleState = 'LOBBY_WAITING';
        this.stateSeq = 0;
        this.serverGameState = null;
        this.clients = new Map(); // keyed by playerId
        this.pendingRoll = null;
        this.turnTimer = null;
        this.botTimer = null;
        this.turnDurationMs = config_1.config.turnTimeoutMs;
        this.gracePeriodMs = config_1.config.gracePeriodMs;
        this.createdAt = Date.now();
        this.lastActivity = Date.now();
        this.turnStartTime = null;
        this.activeTurnDurationMs = config_1.config.turnTimeoutMs;
        this.turnTimerRemainingMs = null;
        this.turnTimerSeq = 0;
        this.isTurnTimerPaused = false;
        this.id = id;
        this.roomCode = roomCode;
        this.playerCount = playerCount;
        this.isPrivate = isPrivate;
    }
    nextSeq() {
        this.stateSeq += 1;
        this.lastActivity = Date.now();
        return this.stateSeq;
    }
    addClient(ws, playerId, name, isHost = false, isBot = false) {
        let reconnectToken = crypto_1.default.randomBytes(24).toString('hex');
        let sessionNonce = crypto_1.default.randomBytes(24).toString('hex');
        const client = {
            ws,
            playerId,
            name,
            isHost,
            reconnectToken,
            previousToken: null,
            previousExpiresAt: null,
            previousUsed: false,
            sessionNonce,
            connectionGen: ws.connectionGen || 0,
            isDisconnected: false,
            lastPing: Date.now(),
            isBot,
        };
        this.clients.set(playerId, client);
        this.lastActivity = Date.now();
        return client;
    }
    getClientBySocket(ws) {
        for (const c of this.clients.values()) {
            if (c.ws === ws)
                return c;
        }
        return null;
    }
    getClientByToken(token) {
        if (!token || typeof token !== 'string')
            return null;
        const now = Date.now();
        for (const c of this.clients.values()) {
            if (c.reconnectToken === token) {
                return { client: c, isPrevious: false };
            }
            if (c.previousToken === token &&
                !c.previousUsed &&
                c.previousExpiresAt &&
                now < c.previousExpiresAt) {
                return { client: c, isPrevious: true };
            }
        }
        return null;
    }
    sealPreviousToken(client) {
        client.previousToken = null;
        client.previousExpiresAt = null;
        client.previousUsed = true;
    }
    broadcast(type, payload, excludeWs = null) {
        const message = JSON.stringify({
            event: type,
            type,
            payload,
            stateSeq: this.stateSeq,
        });
        for (const client of this.clients.values()) {
            if (client.isBot)
                continue; // Bots don't need wire payloads
            if (!client.isDisconnected && client.ws !== excludeWs && client.ws.readyState === ws_1.default.OPEN) {
                try {
                    client.ws.send(message);
                }
                catch {
                    // Socket failure will be caught by ws.on('close')
                }
            }
        }
    }
    assignColors() {
        const colors = this.playerCount === 2
            ? ['blue', 'green']
            : this.playerCount === 3
                ? ['blue', 'red', 'green']
                : ['blue', 'red', 'green', 'yellow'];
        let idx = 0;
        for (const client of this.clients.values()) {
            client.playerColor = colors[idx % colors.length];
            idx++;
        }
    }
    startGame() {
        this.assignColors();
        if (this.playerCount === 2) {
            this.serverGameState = ludoEngine.initialize2PlayerMatch('online_multiplayer', 'DIAGONAL', 'blue');
        }
        else if (this.playerCount === 3) {
            this.serverGameState = ludoEngine.initialize3PlayerMatch('online_multiplayer', 'blue');
        }
        else {
            this.serverGameState = ludoEngine.initialize4PlayerMatch('online_multiplayer', 'blue');
        }
        // Bind real player names and IDs to the GameState
        for (const client of this.clients.values()) {
            const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
            if (p) {
                p.id = client.playerId;
                p.name = client.name;
                p.isBot = Boolean(client.isBot);
            }
        }
        this.lifecycleState = 'ACTIVE_MATCH';
        this.nextSeq();
        this.startTurnTimer();
        this.checkAndScheduleBotTurn();
        return this.serverGameState;
    }
    startTurnTimer(durationMs) {
        this.clearTurnTimer();
        this.isTurnTimerPaused = false;
        this.turnTimerRemainingMs = null;
        const duration = durationMs !== undefined ? durationMs : this.turnDurationMs;
        this.activeTurnDurationMs = duration;
        this.turnStartTime = Date.now();
        const timerSeq = ++this.turnTimerSeq;
        this.turnTimer = setTimeout(() => {
            if (this.turnTimerSeq !== timerSeq || this.lifecycleState !== 'ACTIVE_MATCH' || this.isTurnTimerPaused) {
                return;
            }
            this.handleTurnTimeout();
        }, duration);
        if (typeof this.turnTimer.unref === 'function') {
            this.turnTimer.unref();
        }
    }
    pauseTurnTimer() {
        if (this.isTurnTimerPaused)
            return;
        if (!this.turnStartTime)
            return;
        const elapsed = Date.now() - this.turnStartTime;
        const totalDuration = this.activeTurnDurationMs || this.turnDurationMs;
        const remaining = Math.max(500, totalDuration - elapsed);
        this.turnTimerRemainingMs = remaining;
        this.isTurnTimerPaused = true;
        this.turnTimerSeq++; // Invalidate pending callback
        if (this.turnTimer) {
            clearTimeout(this.turnTimer);
            this.turnTimer = null;
        }
        this.clearBotTimer();
    }
    resumeTurnTimer() {
        if (!this.isTurnTimerPaused || this.turnTimerRemainingMs === null)
            return;
        const remaining = this.turnTimerRemainingMs;
        this.isTurnTimerPaused = false;
        this.turnTimerRemainingMs = null;
        this.startTurnTimer(remaining);
        // If active player is a bot, resume bot schedule
        if (this.serverGameState) {
            const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
            if (activePlayer && activePlayer.isBot) {
                this.checkAndScheduleBotTurn();
            }
        }
    }
    clearTurnTimer() {
        this.turnTimerSeq++;
        if (this.turnTimer) {
            clearTimeout(this.turnTimer);
            this.turnTimer = null;
        }
        this.isTurnTimerPaused = false;
        this.turnTimerRemainingMs = null;
        this.turnStartTime = null;
    }
    clearBotTimer() {
        if (this.botTimer) {
            clearTimeout(this.botTimer);
            this.botTimer = null;
        }
    }
    checkAndScheduleBotTurn() {
        this.clearBotTimer();
        if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH')
            return;
        const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
        if (!activePlayer || !activePlayer.isBot)
            return;
        // Schedule proactive bot roll in 800-1200ms
        const rollDelay = 800 + Math.floor(Math.random() * 400);
        this.botTimer = setTimeout(() => {
            this.botTimer = null;
            if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH')
                return;
            const currentActive = this.serverGameState.players[this.serverGameState.activePlayerIndex];
            if (!currentActive || !currentActive.isBot || currentActive.color !== activePlayer.color)
                return;
            if (!this.pendingRoll) {
                const rollResult = this.rollDiceAuthoritative(true);
                if (!rollResult || rollResult.legalMoves.length === 0) {
                    // Auto-passed or turn shifted; next turn handled by checkAndScheduleBotTurn
                    return;
                }
                // Schedule proactive bot move in 800-1200ms
                const moveDelay = 800 + Math.floor(Math.random() * 400);
                this.botTimer = setTimeout(() => {
                    this.botTimer = null;
                    if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH' || !this.pendingRoll)
                        return;
                    const bestTokenId = ludoEngine.selectBestBotToken(this.serverGameState, this.pendingRoll.rollValue, this.pendingRoll.legalMoves);
                    this.executeMoveAuthoritative(bestTokenId, true);
                }, moveDelay);
                if (typeof this.botTimer.unref === 'function') {
                    this.botTimer.unref();
                }
            }
        }, rollDelay);
        if (typeof this.botTimer.unref === 'function') {
            this.botTimer.unref();
        }
    }
    handleTurnTimeout() {
        if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH')
            return;
        if (this.pendingRoll) {
            // Auto move the best legal token
            const botTokenId = ludoEngine.selectBestBotToken(this.serverGameState, this.pendingRoll.rollValue, this.pendingRoll.legalMoves);
            this.executeMoveAuthoritative(botTokenId, true);
        }
        else {
            // Auto roll
            this.rollDiceAuthoritative(true);
        }
    }
    rollDiceAuthoritative(isAuto = false) {
        if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH')
            return null;
        const rollValue = diceValidator_1.DiceValidator.generateAuthoritativeRoll();
        const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
        if (!activePlayer)
            return null;
        // First action seals previous token grace
        const activeClient = Array.from(this.clients.values()).find(c => c.playerColor === activePlayer.color);
        if (activeClient) {
            this.sealPreviousToken(activeClient);
        }
        const rollResult = ludoEngine.handleDiceRoll(this.serverGameState, rollValue);
        this.serverGameState = rollResult.nextState;
        const seq = this.nextSeq();
        if (rollResult.autoPassed) {
            this.pendingRoll = null;
            const nextColor = this.serverGameState.players[this.serverGameState.activePlayerIndex]?.color;
            const diceSeq = this.nextSeq();
            this.broadcast('DICE_ROLLED', {
                playerColor: activePlayer.color,
                rollValue,
                rolledValue: rollValue,
                legalMoves: [],
                movableTokenIds: [],
                remainingTurnTimeMs: 0,
                stateSeq: diceSeq,
                autoPassed: true,
                isAutoPass: true,
                nextColor,
            });
            const passSeq = this.nextSeq();
            this.broadcast('TURN_CHANGED', {
                currentTurn: nextColor,
                nextColor,
                turnDurationMs: this.turnDurationMs,
                stateSeq: passSeq,
            });
            this.broadcast('TURN_PASSED', {
                currentTurn: nextColor,
                nextColor,
                turnDurationMs: this.turnDurationMs,
                stateSeq: passSeq,
            });
            this.startTurnTimer();
            this.checkAndScheduleBotTurn();
            return { rollValue, legalMoves: [] };
        }
        const legalMoves = ludoEngine.getLegalMoves(activePlayer, rollValue);
        this.pendingRoll = {
            rollValue,
            legalMoves,
            playerColor: activePlayer.color,
            rolledAt: Date.now(),
        };
        this.broadcast('DICE_ROLLED', {
            playerColor: activePlayer.color,
            rollValue,
            rolledValue: rollValue,
            legalMoves,
            movableTokenIds: legalMoves,
            remainingTurnTimeMs: this.turnDurationMs,
            stateSeq: seq,
            autoPassed: false,
            isAutoPass: false,
        });
        this.startTurnTimer();
        return { rollValue, legalMoves };
    }
    executeMoveAuthoritative(tokenId, isAuto = false) {
        if (!this.serverGameState || !this.pendingRoll)
            return null;
        const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
        if (!activePlayer)
            return null;
        const activeClient = Array.from(this.clients.values()).find(c => c.playerColor === activePlayer.color);
        if (activeClient) {
            this.sealPreviousToken(activeClient);
        }
        const moveResult = ludoEngine.executeMove(this.serverGameState, tokenId);
        this.serverGameState = moveResult.nextState;
        const rolledVal = this.pendingRoll.rollValue;
        this.pendingRoll = null;
        const seq = this.nextSeq();
        this.broadcast('TOKEN_MOVED', {
            playerColor: activePlayer.color,
            tokenId,
            diceValue: rolledVal,
            captured: moveResult.hasKilled,
            extraTurn: moveResult.extraTurn,
            reachedHome: moveResult.reachedHome,
            killedInfo: moveResult.killedInfo,
            serverGameState: this.serverGameState,
            currentGameState: this.serverGameState,
            stateSeq: seq,
        });
        if (this.serverGameState.gameStatus === 'FINISHED') {
            this.lifecycleState = 'FINISHED';
            this.clearTurnTimer();
            this.clearBotTimer();
            this.broadcast('MATCH_FINISHED', {
                winnerColor: this.serverGameState.winners[0],
                winnerName: this.serverGameState.players.find((p) => p.color === this.serverGameState?.winners[0])?.name || 'Winner',
                finalScores: this.serverGameState.players.map((p) => ({
                    color: p.color,
                    name: p.name,
                    rank: p.finishRank || 0,
                })),
                stateSeq: seq,
            });
            return moveResult;
        }
        const nextColor = this.serverGameState.players[this.serverGameState.activePlayerIndex]?.color;
        const passSeq = this.nextSeq();
        this.broadcast('TURN_CHANGED', {
            currentTurn: nextColor,
            nextColor,
            turnDurationMs: this.turnDurationMs,
            stateSeq: passSeq,
        });
        this.broadcast('TURN_PASSED', {
            currentTurn: nextColor,
            nextColor,
            turnDurationMs: this.turnDurationMs,
            stateSeq: passSeq,
        });
        this.startTurnTimer();
        this.checkAndScheduleBotTurn();
        return moveResult;
    }
    clearClientGraceTimer(client) {
        client.graceTimerSeq = (client.graceTimerSeq || 0) + 1;
        if (client.graceTimer) {
            clearTimeout(client.graceTimer);
            client.graceTimer = null;
        }
    }
    hasAnyDisconnectedHuman() {
        for (const c of this.clients.values()) {
            if (!c.isBot && c.isDisconnected) {
                return true;
            }
        }
        return false;
    }
    handleDisconnect(client) {
        if (client.isBot ||
            client.isDisconnected ||
            this.lifecycleState === 'FINISHED' ||
            this.lifecycleState === 'LOBBY_WAITING') {
            return;
        }
        client.isDisconnected = true;
        client.disconnectedAt = Date.now();
        this.clearClientGraceTimer(client);
        this.broadcast('PLAYER_DISCONNECTED_GRACE', {
            playerId: client.playerId,
            name: client.name,
            playerColor: client.playerColor,
            gracePeriodMs: this.gracePeriodMs,
            stateSeq: this.nextSeq(),
        });
        if (this.lifecycleState === 'ACTIVE_MATCH') {
            this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
            this.pauseTurnTimer();
        }
        if (this.lifecycleState === 'PLAYER_DISCONNECTED_GRACE') {
            const seq = (client.graceTimerSeq = (client.graceTimerSeq || 0) + 1);
            client.graceTimer = setTimeout(() => {
                this.handleGracePeriodExpiration(client, seq);
            }, this.gracePeriodMs);
            if (typeof client.graceTimer.unref === 'function') {
                client.graceTimer.unref();
            }
        }
    }
    handleGracePeriodExpiration(client, expectedSeq) {
        if (this.lifecycleState === 'FINISHED' || !client.isDisconnected)
            return;
        if (expectedSeq !== undefined && client.graceTimerSeq !== expectedSeq)
            return;
        this.clearClientGraceTimer(client);
        client.isDisconnected = false;
        client.isBot = true;
        const baseName = client.name.endsWith(' (Bot)') ? client.name : `${client.name} (Bot)`;
        client.name = baseName;
        // Convert only this disconnected player to bot
        if (this.serverGameState) {
            const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
            if (p) {
                p.isBot = true;
                p.name = baseName;
            }
        }
        // Invalidate server-side credentials permanently for this player only
        client.reconnectToken = null;
        client.previousToken = null;
        client.previousExpiresAt = null;
        client.sessionNonce = null;
        client.previousUsed = true;
        this.broadcast('PLAYER_LEFT_PERMANENT', {
            playerId: client.playerId,
            playerColor: client.playerColor,
            convertedToBot: true,
            stateSeq: this.nextSeq(),
        });
        if (this.hasAnyDisconnectedHuman()) {
            // Keep PLAYER_DISCONNECTED_GRACE and paused turn timer while another human remains disconnected
            this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
            return;
        }
        this.lifecycleState = 'ACTIVE_MATCH';
        if (this.isTurnTimerPaused && this.turnTimerRemainingMs !== null) {
            this.resumeTurnTimer();
        }
        else {
            this.isTurnTimerPaused = false;
            this.turnTimerRemainingMs = null;
            this.startTurnTimer();
            this.checkAndScheduleBotTurn();
        }
    }
    handleLeaveRoom(client) {
        this.clearClientGraceTimer(client);
        client.isDisconnected = false;
        client.reconnectToken = null;
        client.previousToken = null;
        client.previousExpiresAt = null;
        client.sessionNonce = null;
        client.previousUsed = true;
        client.isBot = true;
        client.name = client.name.endsWith(' (Bot)') ? client.name : `${client.name} (Bot)`;
        if (this.serverGameState) {
            const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
            if (p) {
                p.isBot = true;
                p.name = client.name;
            }
        }
        const seq = this.nextSeq();
        this.broadcast('PLAYER_LEFT_PERMANENT', {
            playerId: client.playerId,
            playerColor: client.playerColor,
            convertedToBot: true,
            stateSeq: seq,
        });
        if (this.lifecycleState === 'FINISHED')
            return;
        if (this.hasAnyDisconnectedHuman()) {
            this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
            return;
        }
        if (this.lifecycleState === 'PLAYER_DISCONNECTED_GRACE') {
            this.lifecycleState = 'ACTIVE_MATCH';
            if (this.isTurnTimerPaused && this.turnTimerRemainingMs !== null) {
                this.resumeTurnTimer();
            }
            else {
                this.startTurnTimer();
                this.checkAndScheduleBotTurn();
            }
        }
        else if (this.lifecycleState === 'ACTIVE_MATCH' &&
            this.serverGameState?.players[this.serverGameState.activePlayerIndex]?.color === client.playerColor) {
            this.checkAndScheduleBotTurn();
        }
    }
    acknowledgeReconnect(client, token) {
        if (client.reconnectToken === token) {
            this.sealPreviousToken(client);
            return true;
        }
        return false;
    }
    handleReconnect(ws, client, isPreviousToken = false) {
        if (client.ws && client.ws !== ws && client.ws.readyState === ws_1.default.OPEN) {
            try {
                client.ws.close(4001, 'SUPERSEDED_BY_RECONNECT');
            }
            catch { }
        }
        client.ws = ws;
        client.connectionGen = ws.connectionGen || 0;
        client.isDisconnected = false;
        client.disconnectedAt = undefined;
        // Cryptographic 24-byte token rotation and 10-second grace window
        const newToken = crypto_1.default.randomBytes(24).toString('hex');
        const oldToken = client.reconnectToken;
        client.previousToken = oldToken;
        client.previousExpiresAt = Date.now() + 10000;
        client.previousUsed = isPreviousToken ? true : false;
        client.reconnectToken = newToken;
        client.sessionNonce = crypto_1.default.randomBytes(24).toString('hex');
        this.clearClientGraceTimer(client);
        if (this.serverGameState) {
            const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
            if (p) {
                p.isBot = false;
                p.name = client.name;
            }
        }
        if (this.hasAnyDisconnectedHuman()) {
            this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
        }
        else {
            this.lifecycleState = 'ACTIVE_MATCH';
            this.resumeTurnTimer();
        }
        const seq = this.nextSeq();
        // Calculate actual remaining milliseconds from the active turn timer (or preserved paused duration)
        const elapsedTurnMs = this.turnStartTime ? Math.max(0, Date.now() - this.turnStartTime) : 0;
        const totalTurnMs = this.activeTurnDurationMs || this.turnDurationMs;
        const remainingTurnTimeMs = this.isTurnTimerPaused && this.turnTimerRemainingMs !== null
            ? this.turnTimerRemainingMs
            : Math.max(0, totalTurnMs - elapsedTurnMs);
        const activeIndex = this.serverGameState?.activePlayerIndex ?? 0;
        const activePlayer = this.serverGameState?.players[activeIndex];
        const activeColor = activePlayer?.color || 'blue';
        // Send full symmetric snapshot directly to reconnected client with NEW rotated token
        const snapshot = {
            roomId: this.id,
            playerColor: client.playerColor,
            reconnectToken: newToken,
            sessionNonce: client.sessionNonce,
            activePlayerColor: activeColor,
            currentTurn: activeColor,
            serverGameState: this.serverGameState,
            gameStateSnapshot: this.serverGameState,
            players: Array.from(this.clients.values()).map(c => ({
                playerId: c.playerId,
                name: c.name,
                color: c.playerColor,
                isHost: c.isHost,
                isBot: c.isBot,
            })),
            stateSeq: seq,
            reconnected: true,
            pendingRoll: this.pendingRoll,
            remainingTurnTimeMs,
            turnDurationMs: this.turnDurationMs,
        };
        if (ws.readyState === ws_1.default.OPEN) {
            try {
                ws.send(JSON.stringify({ event: 'RECONNECT_SUCCESS', type: 'RECONNECT_SUCCESS', payload: snapshot, stateSeq: seq }));
            }
            catch { }
        }
        // Notify other players
        this.broadcast('PLAYER_RECONNECTED', {
            playerId: client.playerId,
            playerColor: client.playerColor,
            stateSeq: seq,
        }, ws);
    }
    cleanup() {
        this.closeRoom();
    }
    closeRoom() {
        this.clearTurnTimer();
        this.clearBotTimer();
        for (const client of this.clients.values()) {
            this.clearClientGraceTimer(client);
        }
        this.lifecycleState = 'FINISHED';
    }
}
exports.GameRoom = GameRoom;
