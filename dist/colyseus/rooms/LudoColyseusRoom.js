"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LudoColyseusRoom = void 0;
const colyseus_1 = require("colyseus");
const LudoRoomState_1 = require("../schema/LudoRoomState");
const PlayerState_1 = require("../schema/PlayerState");
const ActionValidator_1 = require("../handlers/ActionValidator");
const colyseusConfig_1 = require("../config/colyseusConfig");
const LudoEngineAdapter_1 = require("../engine/LudoEngineAdapter");
const ColyseusMatchmakerService_1 = require("../matchmaking/ColyseusMatchmakerService");
class LudoColyseusRoom extends colyseus_1.Room {
    constructor() {
        super(...arguments);
        this.engineAdapter = new LudoEngineAdapter_1.LudoEngineAdapter();
        this.isStartingMatch = false;
    }
    static { this.activeRooms = new Map(); }
    static { this.CANONICAL_COLORS_4P = ['blue', 'red', 'green', 'yellow']; }
    static { this.CANONICAL_COLORS_3P = ['blue', 'red', 'green']; }
    static { this.CANONICAL_COLORS_2P = ['blue', 'green']; }
    getEngineAdapter() {
        return this.engineAdapter;
    }
    /**
     * Server-side test helper to inject an authoritative roll for deterministic integration tests.
     * Can ONLY be invoked in-process by automated test harnesses, NEVER reachable via WebSocket client messages.
     */
    executeAuthoritativeTestRoll(sessionId, explicitRoll, actionId = `test_roll_${Date.now()}`) {
        const rollingPlayer = this.state.players.get(sessionId);
        const rollingColor = rollingPlayer?.color || this.state.activePlayerColor;
        const rollRes = this.engineAdapter.rollDice(sessionId, explicitRoll);
        if (rollRes.success) {
            this.engineAdapter.syncToSchema(this.state);
            this.broadcast('DICE_ROLLED', {
                actionId,
                color: rollingColor,
                roll: rollRes.roll,
                legalMoves: rollRes.legalMoves,
                autoPassed: rollRes.autoPassed,
                penaltyApplied: rollRes.penaltyApplied,
                stateSeq: this.state.stateSeq,
            });
            if (rollRes.autoPassed) {
                this.checkAndTriggerBotTurn();
            }
        }
        return rollRes;
    }
    onCreate(options = {}) {
        // 0. Free-to-Play & Anti-Gambling Invariant Enforcement
        if (options?.entryFee !== undefined && options.entryFee !== 0) {
            throw new Error('REAL_MONEY_WAGERING_FORBIDDEN: Entry fee must be 0.');
        }
        if (options?.prizePool !== undefined && options.prizePool !== 0) {
            throw new Error('REAL_MONEY_WAGERING_FORBIDDEN: Prize pool must be 0.');
        }
        if (options?.isCashGame === true || options?.wagering === true) {
            throw new Error('REAL_MONEY_WAGERING_FORBIDDEN: Cash wagering is prohibited.');
        }
        // 0b. Server Capacity Governor (Render Free-Tier 512MB RAM ceiling protection)
        const MAX_CONCURRENT_ROOMS = 35;
        if (LudoColyseusRoom.activeRooms.size >= MAX_CONCURRENT_ROOMS) {
            console.warn(`⚠️ [LudoColyseusRoom] Capacity limit reached (${LudoColyseusRoom.activeRooms.size}/${MAX_CONCURRENT_ROOMS} rooms). Throttling creation.`);
            throw new Error('SERVER_CAPACITY_LIMIT_REACHED: System at maximum concurrent capacity.');
        }
        const pCount = [2, 3, 4].includes(options.playerCount || 4) ? options.playerCount : 4;
        this.maxClients = pCount;
        const state = new LudoRoomState_1.LudoRoomState();
        state.roomId = this.roomId;
        state.isPrivate = !!options.isPrivate;
        state.maxPlayers = pCount;
        state.requiredPlayers = pCount;
        state.currentPlayers = 0;
        state.readyPlayers = 0;
        state.roomStatus = 'LOBBY_WAITING'; // 'LOBBY_WAITING' maps to WAITING_FOR_PLAYERS in formal FSM
        state.activePlayerColor = 'blue';
        state.turnPhase = 'rolling';
        state.stateSeq = 1;
        // Generate or assign room code
        if (state.isPrivate) {
            state.roomCode =
                options.roomCode || ColyseusMatchmakerService_1.ColyseusMatchmakerService.getInstance().generateUniqueRoomCode();
            ColyseusMatchmakerService_1.ColyseusMatchmakerService.getInstance().registerPrivateRoom(state.roomCode, this.roomId, '', pCount);
        }
        else {
            state.roomCode = options.roomCode || `LK-${Math.floor(100000 + Math.random() * 900000)}`;
        }
        this.setState(state);
        this.setMetadata({
            roomCode: state.roomCode,
            isPrivate: state.isPrivate,
            playerCount: pCount,
        });
        this.registerMessageHandlers();
        LudoColyseusRoom.activeRooms.set(this.roomId, this);
        console.log(`🏰 [LudoColyseusRoom] Room created: ${this.roomId} (Code: ${state.roomCode}, Capacity: ${pCount}, Private: ${state.isPrivate})`);
    }
    async onAuth(client, options) {
        // 0. Free-to-Play & Anti-Gambling Invariant Enforcement
        if (options?.entryFee !== undefined && options.entryFee !== 0) {
            throw new Error('REAL_MONEY_WAGERING_FORBIDDEN: Entry fee must be 0.');
        }
        if (options?.prizePool !== undefined && options.prizePool !== 0) {
            throw new Error('REAL_MONEY_WAGERING_FORBIDDEN: Prize pool must be 0.');
        }
        if (options?.isCashGame === true || options?.wagering === true) {
            throw new Error('REAL_MONEY_WAGERING_FORBIDDEN: Cash wagering is prohibited.');
        }
        // 1. Lifecycle state validation: reject joins after game start, during disposal, or cancellation
        if (this.state.roomStatus !== 'CREATING' &&
            this.state.roomStatus !== 'LOBBY_WAITING' &&
            this.state.roomStatus !== 'WAITING_FOR_PLAYERS' &&
            this.state.roomStatus !== 'READY' &&
            this.state.roomStatus !== 'WAITING_FOR_READY') {
            throw new Error(`ROOM_CLOSED: Cannot join room in state ${this.state.roomStatus}`);
        }
        // 2. Room capacity validation
        if (this.state.currentPlayers >= this.maxClients) {
            throw new Error('ROOM_FULL: Maximum capacity reached.');
        }
        // 3. Private room security validation
        if (this.state.isPrivate) {
            // First player is room creator; subsequent players MUST supply valid room code
            if (this.state.currentPlayers > 0) {
                const providedCode = (options?.roomCode || '').toUpperCase().trim();
                const expectedCode = this.state.roomCode.toUpperCase().trim();
                if (!providedCode || providedCode !== expectedCode) {
                    throw new Error('INVALID_ROOM_CODE: Incorrect or missing private room code.');
                }
            }
        }
        // 4. Duplicate player prevention
        const playerId = options?.playerId;
        if (playerId) {
            // Check in this room
            for (const [_, existingPlayer] of this.state.players) {
                if (existingPlayer.playerId === playerId && existingPlayer.isConnected) {
                    throw new Error('DUPLICATE_PLAYER_IN_ROOM: Player is already connected to this room.');
                }
            }
            // Check across all active Colyseus matches
            const regCheck = ColyseusMatchmakerService_1.ColyseusMatchmakerService.getInstance().registerPlayerSession(playerId, client.sessionId, this.roomId);
            if (!regCheck.allowed) {
                throw new Error(regCheck.error);
            }
        }
        return true;
    }
    onJoin(client, options = {}) {
        const seatIndex = this.state.currentPlayers;
        if (seatIndex >= this.maxClients) {
            throw new Error('ROOM_FULL: Maximum capacity reached.');
        }
        let availablePalette;
        if (this.maxClients === 2) {
            availablePalette = LudoColyseusRoom.CANONICAL_COLORS_2P;
        }
        else if (this.maxClients === 3) {
            availablePalette = LudoColyseusRoom.CANONICAL_COLORS_3P;
        }
        else {
            availablePalette = LudoColyseusRoom.CANONICAL_COLORS_4P;
        }
        const assignedColor = availablePalette[seatIndex] || 'blue';
        const playerId = options.playerId || `p_${client.sessionId}`;
        const name = options.name || `Player ${seatIndex + 1}`;
        // First player is the creator
        if (seatIndex === 0) {
            this.state.creatorSessionId = client.sessionId;
        }
        const player = new PlayerState_1.PlayerState(playerId, client.sessionId, name, assignedColor, seatIndex);
        this.state.players.set(client.sessionId, player);
        this.state.currentPlayers += 1;
        this.state.nextSeq();
        // If room is full, transition to READY (WAITING_FOR_READY in FSM) and lock room
        if (this.state.currentPlayers === this.maxClients) {
            this.state.roomStatus = 'READY';
            this.state.nextSeq();
            this.lock().catch(() => { });
        }
        console.log(`👤 [LudoColyseusRoom] Player joined: ${name} (${assignedColor}) in room ${this.roomId} [Seat: ${seatIndex}]`);
    }
    registerMessageHandlers() {
        // 1. PING message
        this.onMessage('PING', (client, payload) => {
            client.send('PONG', {
                timestamp: payload?.timestamp || Date.now(),
                serverTime: Date.now(),
                sessionId: client.sessionId,
            });
        });
        // 2. GET_ROOM_INFO message
        this.onMessage('GET_ROOM_INFO', (client) => {
            client.send('ROOM_INFO', {
                roomId: this.state.roomId,
                roomCode: this.state.roomCode,
                isPrivate: this.state.isPrivate,
                creatorSessionId: this.state.creatorSessionId,
                currentPlayers: this.state.currentPlayers,
                maxPlayers: this.state.maxPlayers,
                readyPlayers: this.state.readyPlayers,
                roomStatus: this.state.roomStatus,
                activePlayerColor: this.state.activePlayerColor,
                turnPhase: this.state.turnPhase,
                diceValue: this.state.diceValue,
                winner: this.state.winner,
                stateSeq: this.state.stateSeq,
            });
        });
        // 3. PLAYER_READY message (Authoritative readiness)
        this.onMessage('PLAYER_READY', (client, payload) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) {
                client.send('ERROR', { code: 'UNAUTHORIZED', message: 'Player not found in room.' });
                return;
            }
            if (this.state.roomStatus === 'ACTIVE_MATCH' || this.state.roomStatus === 'STARTING') {
                return; // Match already started
            }
            // Idempotent: if already ready, ignore without error
            if (!player.isReady) {
                player.isReady = true;
                let readyCount = 0;
                this.state.players.forEach((p) => {
                    if (p.isReady || p.isBot)
                        readyCount++;
                });
                this.state.readyPlayers = readyCount;
                this.state.nextSeq();
                this.broadcast('PLAYER_READY_CHANGED', {
                    sessionId: client.sessionId,
                    playerId: player.playerId,
                    isReady: true,
                    readyPlayers: readyCount,
                    requiredPlayers: this.maxClients,
                    stateSeq: this.state.stateSeq,
                });
            }
            // Check if all joined players are ready and room is at capacity
            if (this.state.currentPlayers === this.maxClients) {
                let allReady = true;
                this.state.players.forEach((p) => {
                    if (!p.isReady && !p.isBot)
                        allReady = false;
                });
                if (allReady && this.state.roomStatus !== 'ACTIVE_MATCH' && !this.isStartingMatch) {
                    this.startMatch();
                }
            }
        });
        // 3b. GAME_START message (Authoritative Host Start)
        this.onMessage('GAME_START', (client) => {
            if (this.state.creatorSessionId !== client.sessionId) {
                client.send('ERROR', { code: 'UNAUTHORIZED', message: 'Only room host can start the match.' });
                return;
            }
            if (this.state.currentPlayers < 2) {
                client.send('ERROR', { code: 'NOT_ENOUGH_PLAYERS', message: 'At least 2 players are required to start.' });
                return;
            }
            if (this.state.roomStatus !== 'ACTIVE_MATCH' && !this.isStartingMatch) {
                this.startMatch();
            }
        });
        // 4. PLAYER_UNREADY message (Authoritative unreadiness)
        this.onMessage('PLAYER_UNREADY', (client, payload) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) {
                client.send('ERROR', { code: 'UNAUTHORIZED', message: 'Player not found in room.' });
                return;
            }
            if (this.state.roomStatus === 'ACTIVE_MATCH' || this.state.roomStatus === 'STARTING') {
                client.send('ERROR', { code: 'CANNOT_UNREADY', message: 'Match has already started.' });
                return;
            }
            if (player.isReady) {
                player.isReady = false;
                let readyCount = 0;
                this.state.players.forEach((p) => {
                    if (p.isReady || p.isBot)
                        readyCount++;
                });
                this.state.readyPlayers = readyCount;
                this.state.nextSeq();
                this.broadcast('PLAYER_READY_CHANGED', {
                    sessionId: client.sessionId,
                    playerId: player.playerId,
                    isReady: false,
                    readyPlayers: readyCount,
                    requiredPlayers: this.maxClients,
                    stateSeq: this.state.stateSeq,
                });
            }
        });
        // 5. CANCEL_MATCH message (Safe lobby cancellation)
        this.onMessage('CANCEL_MATCH', (client, payload) => {
            const player = this.state.players.get(client.sessionId);
            if (!player) {
                client.send('ERROR', { code: 'UNAUTHORIZED', message: 'Player not found in room.' });
                return;
            }
            if (this.state.roomStatus === 'ACTIVE_MATCH' || this.state.roomStatus === 'STARTING') {
                client.send('ERROR', { code: 'CANNOT_CANCEL', message: 'Active match cannot be cancelled.' });
                return;
            }
            console.log(`🚫 [LudoColyseusRoom] Match cancelled by ${player.name} in room ${this.roomId}`);
            this.state.roomStatus = 'CANCELLED';
            this.state.nextSeq();
            this.broadcast('MATCH_CANCELLED', {
                roomId: this.state.roomId,
                cancelledBy: client.sessionId,
                reason: payload?.reason || 'PLAYER_CANCELLED',
                stateSeq: this.state.stateSeq,
            });
            this.clock.setTimeout(() => {
                this.disconnect().catch(() => { });
            }, 250);
        });
        // 6. ROLL_DICE message (Authoritative)
        this.onMessage('ROLL_DICE', (client, payload) => {
            const payloadValidation = ActionValidator_1.ActionValidator.validateDicePayload(payload);
            if (!payloadValidation.valid) {
                client.send('ERROR', { code: 'SECURITY_VIOLATION', message: payloadValidation.error });
                return;
            }
            const actionIdValidation = ActionValidator_1.ActionValidator.validateActionId(client.sessionId, payload?.actionId);
            if (!actionIdValidation.valid) {
                client.send('ERROR', { code: 'ACTION_REJECTED', message: actionIdValidation.error });
                return;
            }
            // Server-authoritative dice generation only: client cannot specify dice value
            const rollingPlayer = this.state.players.get(client.sessionId);
            const rollingColor = rollingPlayer?.color || this.state.activePlayerColor;
            const rollRes = this.engineAdapter.rollDice(client.sessionId);
            if (!rollRes.success) {
                client.send('ERROR', { code: 'DICE_ROLL_FAILED', message: rollRes.error });
                return;
            }
            // Synchronize authoritative state to schema
            this.engineAdapter.syncToSchema(this.state);
            // Broadcast transient animation event
            this.broadcast('DICE_ROLLED', {
                actionId: payload.actionId,
                color: rollingColor,
                roll: rollRes.roll,
                legalMoves: rollRes.legalMoves,
                autoPassed: rollRes.autoPassed,
                penaltyApplied: rollRes.penaltyApplied,
                stateSeq: this.state.stateSeq,
            });
            if (rollRes.autoPassed) {
                this.checkAndTriggerBotTurn();
            }
        });
        // 7. MOVE_TOKEN message (Authoritative)
        this.onMessage('MOVE_TOKEN', (client, payload) => {
            const payloadValidation = ActionValidator_1.ActionValidator.validatePayload(payload);
            if (!payloadValidation.valid) {
                client.send('ERROR', { code: 'INVALID_PAYLOAD', message: payloadValidation.error });
                return;
            }
            const actionIdValidation = ActionValidator_1.ActionValidator.validateActionId(client.sessionId, payload.actionId);
            if (!actionIdValidation.valid) {
                client.send('ERROR', { code: 'ACTION_REJECTED', message: actionIdValidation.error });
                return;
            }
            if (typeof payload.tokenId !== 'number') {
                client.send('ERROR', { code: 'INVALID_TOKEN_ID', message: 'Token ID must be a number.' });
                return;
            }
            const movingPlayer = this.state.players.get(client.sessionId);
            const movingColor = movingPlayer?.color || this.state.activePlayerColor;
            const moveRes = this.engineAdapter.moveToken(client.sessionId, payload.tokenId);
            if (!moveRes.success) {
                client.send('ERROR', { code: 'MOVE_FAILED', message: moveRes.error });
                return;
            }
            // Synchronize authoritative state to schema
            this.engineAdapter.syncToSchema(this.state);
            // Broadcast transient animation event
            this.broadcast('TOKEN_MOVED', {
                actionId: payload.actionId,
                color: movingColor,
                tokenId: payload.tokenId,
                hasKilled: moveRes.moveResult?.hasKilled,
                reachedHome: moveRes.moveResult?.reachedHome,
                extraTurn: moveRes.moveResult?.extraTurn,
                killedInfo: moveRes.moveResult?.killedInfo,
                stateSeq: this.state.stateSeq,
            });
            if (this.state.roomStatus === 'FINISHED') {
                this.broadcast('MATCH_FINISHED', {
                    winner: this.state.winner,
                    stateSeq: this.state.stateSeq,
                });
            }
            else {
                this.checkAndTriggerBotTurn();
            }
        });
        // 8. PLAYER_ACTION_TEST message (validates payload structure and action idempotency)
        this.onMessage('PLAYER_ACTION_TEST', (client, payload) => {
            const payloadValidation = ActionValidator_1.ActionValidator.validatePayload(payload);
            if (!payloadValidation.valid) {
                client.send('ERROR', { code: 'INVALID_PAYLOAD', message: payloadValidation.error });
                return;
            }
            const player = this.state.players.get(client.sessionId);
            if (!player) {
                client.send('ERROR', { code: 'UNAUTHORIZED', message: 'Unauthorized session.' });
                return;
            }
            const actionIdValidation = ActionValidator_1.ActionValidator.validateActionId(client.sessionId, payload.actionId);
            if (!actionIdValidation.valid) {
                client.send('ERROR', { code: 'ACTION_REJECTED', message: actionIdValidation.error });
                return;
            }
            this.state.nextSeq();
            client.send('ACTION_ACK', {
                actionId: payload.actionId,
                stateSeq: this.state.stateSeq,
                processedAt: Date.now(),
            });
        });
    }
    startMatch() {
        if (this.isStartingMatch)
            return;
        this.isStartingMatch = true;
        this.state.roomStatus = 'STARTING';
        this.lock().catch(() => { });
        const playerConfigs = [];
        this.state.players.forEach((p) => {
            playerConfigs.push({
                sessionId: p.sessionId,
                playerId: p.playerId,
                name: p.name,
                color: p.color,
                isBot: p.isBot,
            });
        });
        this.engineAdapter.initializeGame(playerConfigs, 'blue');
        this.engineAdapter.syncToSchema(this.state);
        this.state.roomStatus = 'ACTIVE_MATCH';
        this.state.nextSeq();
        this.broadcast('MATCH_STARTED', {
            roomId: this.state.roomId,
            activePlayerColor: this.state.activePlayerColor,
            turnPhase: this.state.turnPhase,
            stateSeq: this.state.stateSeq,
        });
        this.checkAndTriggerBotTurn();
    }
    checkAndTriggerBotTurn() {
        if (this.state.roomStatus !== 'ACTIVE_MATCH')
            return;
        const activePlayer = this.engineAdapter.getActivePlayer();
        if (!activePlayer || !activePlayer.isBot)
            return;
        const delayMs = 150;
        this.clock.setTimeout(() => {
            if (this.state.roomStatus !== 'ACTIVE_MATCH')
                return;
            const botRes = this.engineAdapter.executeBotTurn();
            if (botRes.hasBotTurn) {
                this.engineAdapter.syncToSchema(this.state);
                this.broadcast('BOT_TURN_EXECUTED', {
                    color: activePlayer.color,
                    roll: botRes.roll,
                    movedTokenId: botRes.movedTokenId,
                    autoPassed: botRes.autoPassed,
                    penaltyApplied: botRes.penaltyApplied,
                    stateSeq: this.state.stateSeq,
                });
                if (this.state.roomStatus === 'FINISHED') {
                    this.broadcast('MATCH_FINISHED', {
                        winner: this.state.winner,
                        stateSeq: this.state.stateSeq,
                    });
                }
                else {
                    this.checkAndTriggerBotTurn();
                }
            }
        }, delayMs);
    }
    async onDrop(client, code) {
        const player = this.state.players.get(client.sessionId);
        if (!player)
            return;
        console.log(`⚠️ [LudoColyseusRoom] Unexpected drop: ${player.name} (${client.sessionId}). Grace period started.`);
        player.isConnected = false;
        const previousStatus = this.state.roomStatus;
        this.state.roomStatus = 'PLAYER_DISCONNECTED_GRACE';
        this.state.nextSeq();
        try {
            // Allow reconnection within configured grace period (30s)
            await this.allowReconnection(client, colyseusConfig_1.colyseusConfig.reconnectGracePeriodSec);
            // Reconnection succeeded
            player.isConnected = true;
            this.state.roomStatus = previousStatus;
            this.state.nextSeq();
            console.log(`✅ [LudoColyseusRoom] Player reconnected in onDrop: ${player.name} (${client.sessionId})`);
        }
        catch (err) {
            // Grace period expired: convert disconnected player to bot
            console.log(`⏳ [LudoColyseusRoom] Grace period expired for ${player.name}. Converting to Bot.`);
            player.isBot = true;
            player.name = `${player.name} (Bot)`;
            player.isConnected = true;
            this.state.roomStatus = previousStatus === 'PLAYER_DISCONNECTED_GRACE' ? 'ACTIVE_MATCH' : previousStatus;
            this.engineAdapter.convertPlayerToBot(client.sessionId);
            this.engineAdapter.syncToSchema(this.state);
            this.checkAndTriggerBotTurn();
        }
    }
    onReconnect(client) {
        const player = this.state.players.get(client.sessionId);
        if (player) {
            player.isConnected = true;
            console.log(`🔄 [LudoColyseusRoom] onReconnect fired for: ${player.name} (${client.sessionId})`);
        }
    }
    onLeave(client, code) {
        const player = this.state.players.get(client.sessionId);
        if (!player)
            return;
        ActionValidator_1.ActionValidator.clearSession(client.sessionId);
        if (player.playerId) {
            ColyseusMatchmakerService_1.ColyseusMatchmakerService.getInstance().unregisterPlayerSession(player.playerId, client.sessionId);
        }
        console.log(`👋 [LudoColyseusRoom] Player left: ${player.name} (${client.sessionId})`);
        // In lobby state (before match starts):
        if (!player.isBot &&
            (this.state.roomStatus === 'LOBBY_WAITING' ||
                this.state.roomStatus === 'WAITING_FOR_PLAYERS' ||
                this.state.roomStatus === 'READY' ||
                this.state.roomStatus === 'WAITING_FOR_READY')) {
            this.state.players.delete(client.sessionId);
            this.state.currentPlayers = Math.max(0, this.state.currentPlayers - 1);
            // If private room creator leaves before match start, cancel room
            if (this.state.isPrivate && this.state.creatorSessionId === client.sessionId) {
                console.log(`🏰 [LudoColyseusRoom] Private room creator left lobby: cancelling room ${this.roomId}`);
                this.state.roomStatus = 'CANCELLED';
                this.state.nextSeq();
                this.broadcast('MATCH_CANCELLED', {
                    roomId: this.state.roomId,
                    reason: 'CREATOR_LEFT_ROOM',
                    stateSeq: this.state.stateSeq,
                });
                this.clock.setTimeout(() => {
                    this.disconnect().catch(() => { });
                }, 250);
                return;
            }
            // Unlock room if previously locked
            if (this.state.currentPlayers < this.maxClients) {
                this.state.roomStatus = 'LOBBY_WAITING';
                this.unlock().catch(() => { });
            }
            // Recalculate ready players
            let readyCount = 0;
            this.state.players.forEach((p) => {
                if (p.isReady || p.isBot)
                    readyCount++;
            });
            this.state.readyPlayers = readyCount;
            this.state.nextSeq();
            this.broadcast('PLAYER_LEFT_LOBBY', {
                sessionId: client.sessionId,
                playerId: player.playerId,
                name: player.name,
                currentPlayers: this.state.currentPlayers,
                maxPlayers: this.maxClients,
                roomStatus: this.state.roomStatus,
                stateSeq: this.state.stateSeq,
            });
            return;
        }
        // If player converted to bot due to disconnect timeout, retain player in room
        if (!player.isBot) {
            this.state.players.delete(client.sessionId);
            this.state.currentPlayers = Math.max(0, this.state.currentPlayers - 1);
            this.state.nextSeq();
        }
    }
    onDispose() {
        LudoColyseusRoom.activeRooms.delete(this.roomId);
        ColyseusMatchmakerService_1.ColyseusMatchmakerService.getInstance().unregisterPrivateRoom(this.roomId);
        if (this.state) {
            this.state.roomStatus = 'DISPOSED';
            if (this.state.players) {
                this.state.players.clear();
            }
        }
        console.log(`🧹 [LudoColyseusRoom] Room disposed: ${this.roomId}`);
    }
}
exports.LudoColyseusRoom = LudoColyseusRoom;
