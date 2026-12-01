export interface PlayerSessionRecord {
    playerId: string;
    sessionId: string;
    roomId: string;
    joinedAt: number;
}
export interface PrivateRoomRecord {
    roomCode: string;
    roomId: string;
    creatorSessionId: string;
    playerCount: number;
    createdAt: number;
}
export interface RateLimitRecord {
    attempts: number;
    lastAttemptAt: number;
}
export declare class ColyseusMatchmakerService {
    private static instance;
    private activePlayerSessions;
    private privateRooms;
    private roomCodeByRoomId;
    private lookupAttempts;
    private static readonly CODE_ALPHABET;
    private static readonly CODE_LENGTH;
    private static readonly RATE_LIMIT_MAX_ATTEMPTS;
    private static readonly RATE_LIMIT_WINDOW_MS;
    private constructor();
    static getInstance(): ColyseusMatchmakerService;
    /**
     * Generates a cryptographically secure, unpredictable 6-character room code (e.g., LK-7B9X2M).
     */
    generateUniqueRoomCode(): string;
    /**
     * Registers a private room mapping.
     */
    registerPrivateRoom(roomCode: string, roomId: string, creatorSessionId: string, playerCount: number): void;
    /**
     * Unregisters a private room when disposed or cancelled.
     */
    unregisterPrivateRoom(roomId: string): void;
    /**
     * Resolves a private room by room code with rate-limiting protection.
     */
    lookupPrivateRoom(roomCode: string, clientKey?: string): {
        success: boolean;
        roomId?: string;
        record?: PrivateRoomRecord;
        error?: string;
    };
    /**
     * Registers an active player session to prevent duplicate matchmaking and multiple room membership.
     */
    registerPlayerSession(playerId: string, sessionId: string, roomId: string): {
        allowed: boolean;
        error?: string;
    };
    /**
     * Unregisters an active player session when the player leaves or match is disposed.
     */
    unregisterPlayerSession(playerId: string, sessionId?: string): void;
    /**
     * Checks if a player is currently in an active room.
     */
    isPlayerActive(playerId: string): boolean;
    /**
     * Cleans up all state (for tests and shutdown).
     */
    clearAll(): void;
}
