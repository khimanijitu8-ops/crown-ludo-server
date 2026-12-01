"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ColyseusMatchmakerService = void 0;
const crypto_1 = __importDefault(require("crypto"));
class ColyseusMatchmakerService {
    // Unambiguous alphanumeric alphabet (excludes 0, O, 1, I)
    // 32 chars: 32^6 = 1,073,741,824 combinations
    static { this.CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; }
    static { this.CODE_LENGTH = 6; }
    static { this.RATE_LIMIT_MAX_ATTEMPTS = 5; }
    static { this.RATE_LIMIT_WINDOW_MS = 60000; } // 60 seconds
    constructor() {
        // Active player sessions across Colyseus rooms (playerId -> PlayerSessionRecord)
        this.activePlayerSessions = new Map();
        // Private rooms mapped by uppercase roomCode (roomCode -> PrivateRoomRecord)
        this.privateRooms = new Map();
        // Reverse mapping: roomId -> roomCode
        this.roomCodeByRoomId = new Map();
        // Failed code lookup attempts for anti-brute-force rate limiting (ip/clientKey -> RateLimitRecord)
        this.lookupAttempts = new Map();
    }
    static getInstance() {
        if (!ColyseusMatchmakerService.instance) {
            ColyseusMatchmakerService.instance = new ColyseusMatchmakerService();
        }
        return ColyseusMatchmakerService.instance;
    }
    /**
     * Generates a cryptographically secure, unpredictable 6-character room code (e.g., LK-7B9X2M).
     */
    generateUniqueRoomCode() {
        const maxTries = 50;
        for (let attempt = 0; attempt < maxTries; attempt++) {
            const bytes = crypto_1.default.randomBytes(ColyseusMatchmakerService.CODE_LENGTH);
            let code = 'LK-';
            for (let i = 0; i < ColyseusMatchmakerService.CODE_LENGTH; i++) {
                const index = bytes[i] % ColyseusMatchmakerService.CODE_ALPHABET.length;
                code += ColyseusMatchmakerService.CODE_ALPHABET[index];
            }
            if (!this.privateRooms.has(code)) {
                return code;
            }
        }
        // Fallback if alphabet collision occurs
        return `LK-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    }
    /**
     * Registers a private room mapping.
     */
    registerPrivateRoom(roomCode, roomId, creatorSessionId, playerCount) {
        const normalizedCode = roomCode.toUpperCase().trim();
        this.privateRooms.set(normalizedCode, {
            roomCode: normalizedCode,
            roomId,
            creatorSessionId,
            playerCount,
            createdAt: Date.now(),
        });
        this.roomCodeByRoomId.set(roomId, normalizedCode);
    }
    /**
     * Unregisters a private room when disposed or cancelled.
     */
    unregisterPrivateRoom(roomId) {
        const code = this.roomCodeByRoomId.get(roomId);
        if (code) {
            this.privateRooms.delete(code);
            this.roomCodeByRoomId.delete(roomId);
        }
    }
    /**
     * Resolves a private room by room code with rate-limiting protection.
     */
    lookupPrivateRoom(roomCode, clientKey = 'default') {
        // 1. Rate-limiting check
        const now = Date.now();
        const rateLimit = this.lookupAttempts.get(clientKey);
        if (rateLimit) {
            if (now - rateLimit.lastAttemptAt < ColyseusMatchmakerService.RATE_LIMIT_WINDOW_MS) {
                if (rateLimit.attempts >= ColyseusMatchmakerService.RATE_LIMIT_MAX_ATTEMPTS) {
                    return { success: false, error: 'RATE_LIMIT_EXCEEDED: Too many invalid attempts.' };
                }
            }
            else {
                // Reset window
                this.lookupAttempts.set(clientKey, { attempts: 0, lastAttemptAt: now });
            }
        }
        const normalizedCode = (roomCode || '').toUpperCase().trim();
        const record = this.privateRooms.get(normalizedCode);
        if (!record) {
            // Record failed attempt
            const current = this.lookupAttempts.get(clientKey) || { attempts: 0, lastAttemptAt: now };
            current.attempts += 1;
            current.lastAttemptAt = now;
            this.lookupAttempts.set(clientKey, current);
            return { success: false, error: 'INVALID_ROOM_CODE: Room code not found or expired.' };
        }
        // Success: reset attempts for this key
        this.lookupAttempts.delete(clientKey);
        return { success: true, roomId: record.roomId, record };
    }
    /**
     * Registers an active player session to prevent duplicate matchmaking and multiple room membership.
     */
    registerPlayerSession(playerId, sessionId, roomId) {
        if (!playerId) {
            return { allowed: true }; // Anonymous / test sessions allowed
        }
        const existing = this.activePlayerSessions.get(playerId);
        if (existing && existing.sessionId !== sessionId && existing.roomId !== roomId) {
            return {
                allowed: false,
                error: `PLAYER_ALREADY_IN_MATCH: Player ${playerId} is already active in room ${existing.roomId}`,
            };
        }
        this.activePlayerSessions.set(playerId, {
            playerId,
            sessionId,
            roomId,
            joinedAt: Date.now(),
        });
        return { allowed: true };
    }
    /**
     * Unregisters an active player session when the player leaves or match is disposed.
     */
    unregisterPlayerSession(playerId, sessionId) {
        if (!playerId)
            return;
        const existing = this.activePlayerSessions.get(playerId);
        if (existing && (!sessionId || existing.sessionId === sessionId)) {
            this.activePlayerSessions.delete(playerId);
        }
    }
    /**
     * Checks if a player is currently in an active room.
     */
    isPlayerActive(playerId) {
        return this.activePlayerSessions.has(playerId);
    }
    /**
     * Cleans up all state (for tests and shutdown).
     */
    clearAll() {
        this.activePlayerSessions.clear();
        this.privateRooms.clear();
        this.roomCodeByRoomId.clear();
        this.lookupAttempts.clear();
    }
}
exports.ColyseusMatchmakerService = ColyseusMatchmakerService;
