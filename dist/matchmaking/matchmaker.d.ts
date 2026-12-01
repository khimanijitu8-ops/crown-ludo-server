import WebSocket from 'ws';
import { GameRoom } from '../rooms/room';
export interface QueueEntry {
    ws: WebSocket;
    playerId: string;
    name: string;
    playerCount: number;
    queuedAt: number;
    timeoutTimer?: NodeJS.Timeout;
}
export declare const MATCHMAKING_TIMEOUT_MS = 20000;
export declare class Matchmaker {
    queues: Record<number, QueueEntry[]>;
    enqueue(ws: WebSocket, playerId: string, name: string, playerCount: number): {
        queued: boolean;
        matchedRoom?: GameRoom;
    };
    private handleQueueTimeout;
    keepSearching(ws: WebSocket, playerId: string): boolean;
    matchWithBot(ws: WebSocket, playerId: string, playerName?: string): {
        matchedRoom?: GameRoom;
    };
    dequeue(wsOrPlayerId: WebSocket | string, optPlayerId?: string): boolean;
    isInQueue(ws: WebSocket, playerId: string): boolean;
    getQueueSizes(): Record<number, number>;
}
export declare const matchmaker: Matchmaker;
