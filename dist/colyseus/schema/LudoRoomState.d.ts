import { Schema, MapSchema, ArraySchema } from '@colyseus/schema';
import { PlayerState } from './PlayerState';
export type RoomLifecycleStatus = 'CREATING' | 'WAITING_FOR_PLAYERS' | 'WAITING_FOR_READY' | 'STARTING' | 'ACTIVE_MATCH' | 'PLAYER_DISCONNECTED_GRACE' | 'CANCELLED' | 'FINISHED' | 'DISPOSING' | 'DISPOSED';
export declare class LudoRoomState extends Schema {
    roomId: string;
    roomCode: string;
    creatorSessionId: string;
    isPrivate: boolean;
    maxPlayers: number;
    requiredPlayers: number;
    currentPlayers: number;
    readyPlayers: number;
    roomStatus: string;
    activePlayerColor: string;
    turnPhase: string;
    diceValue: number;
    consecutiveSixes: number;
    winner: string;
    message: string;
    movableTokenIds: ArraySchema<number>;
    stateSeq: number;
    players: MapSchema<PlayerState, string>;
    nextSeq(): number;
}
