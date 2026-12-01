import WebSocket from 'ws';
import { GameState, PlayerColor, MoveResult } from '../engine/types';
export interface RoomClient {
    ws: WebSocket;
    playerId: string;
    name: string;
    playerColor?: PlayerColor;
    isHost: boolean;
    reconnectToken: string | null;
    previousToken?: string | null;
    previousExpiresAt?: number | null;
    previousUsed?: boolean;
    sessionNonce?: string | null;
    connectionGen?: number;
    isDisconnected: boolean;
    disconnectedAt?: number;
    lastPing: number;
    isBot?: boolean;
}
export declare class GameRoom {
    id: string;
    roomCode: string;
    playerCount: number;
    isPrivate: boolean;
    lifecycleState: 'LOBBY_WAITING' | 'ACTIVE_MATCH' | 'PLAYER_DISCONNECTED_GRACE' | 'FINISHED';
    stateSeq: number;
    serverGameState: GameState | null;
    clients: Map<string, RoomClient>;
    pendingRoll: {
        rollValue: number;
        legalMoves: number[];
        playerColor: string;
        rolledAt: number;
    } | null;
    turnTimer: NodeJS.Timeout | null;
    graceTimer: NodeJS.Timeout | null;
    botTimer: NodeJS.Timeout | null;
    turnDurationMs: number;
    gracePeriodMs: number;
    createdAt: number;
    lastActivity: number;
    turnStartTime: number | null;
    activeTurnDurationMs: number;
    turnTimerRemainingMs: number | null;
    turnTimerSeq: number;
    isTurnTimerPaused: boolean;
    constructor(id: string, roomCode: string, playerCount?: number, isPrivate?: boolean);
    nextSeq(): number;
    addClient(ws: WebSocket, playerId: string, name: string, isHost?: boolean, isBot?: boolean): RoomClient;
    getClientBySocket(ws: WebSocket): RoomClient | null;
    getClientByToken(token: string): {
        client: RoomClient;
        isPrevious: boolean;
    } | null;
    sealPreviousToken(client: RoomClient): void;
    broadcast(type: string, payload: any, excludeWs?: WebSocket | null): void;
    assignColors(): void;
    startGame(): GameState;
    startTurnTimer(durationMs?: number): void;
    pauseTurnTimer(): void;
    resumeTurnTimer(): void;
    clearTurnTimer(): void;
    clearBotTimer(): void;
    checkAndScheduleBotTurn(): void;
    handleTurnTimeout(): void;
    rollDiceAuthoritative(isAuto?: boolean): {
        rollValue: number;
        legalMoves: number[];
    } | null;
    executeMoveAuthoritative(tokenId: number, isAuto?: boolean): MoveResult | null;
    handleDisconnect(client: RoomClient): void;
    handleGracePeriodExpiration(client: RoomClient): void;
    handleLeaveRoom(client: RoomClient): void;
    acknowledgeReconnect(client: RoomClient, token: string): boolean;
    handleReconnect(ws: WebSocket, client: RoomClient, isPreviousToken?: boolean): void;
    cleanup(): void;
    closeRoom(): void;
}
