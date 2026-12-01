import { Room, Client } from 'colyseus';
import { LudoRoomState } from '../schema/LudoRoomState';
import { LudoEngineAdapter } from '../engine/LudoEngineAdapter';
export interface RoomCreateOptions {
    playerCount?: number;
    roomCode?: string;
    isPrivate?: boolean;
    name?: string;
    playerId?: string;
}
export interface PlayerJoinOptions {
    playerId?: string;
    name?: string;
    authToken?: string;
    roomCode?: string;
}
export declare class LudoColyseusRoom extends Room<{
    state: LudoRoomState;
}> {
    static readonly activeRooms: Map<string, LudoColyseusRoom>;
    private static readonly CANONICAL_COLORS_4P;
    private static readonly CANONICAL_COLORS_3P;
    private static readonly CANONICAL_COLORS_2P;
    private engineAdapter;
    private isStartingMatch;
    getEngineAdapter(): LudoEngineAdapter;
    /**
     * Server-side test helper to inject an authoritative roll for deterministic integration tests.
     * Can ONLY be invoked in-process by automated test harnesses, NEVER reachable via WebSocket client messages.
     */
    executeAuthoritativeTestRoll(sessionId: string, explicitRoll: number, actionId?: string): {
        success: boolean;
        roll: number;
        autoPassed: boolean;
        legalMoves: number[];
        penaltyApplied?: boolean;
        error?: string;
    };
    onCreate(options?: RoomCreateOptions): void;
    onAuth(client: Client, options: any): Promise<boolean>;
    onJoin(client: Client, options?: PlayerJoinOptions): void;
    private registerMessageHandlers;
    startMatch(): void;
    checkAndTriggerBotTurn(): void;
    onDrop(client: Client, code?: number): Promise<void>;
    onReconnect(client: Client): void;
    onLeave(client: Client, code?: number): void;
    onDispose(): void;
}
