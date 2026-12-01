import { Schema, ArraySchema } from '@colyseus/schema';
import { TokenState } from './TokenState';
export declare class PlayerState extends Schema {
    playerId: string;
    sessionId: string;
    name: string;
    color: string;
    seatIndex: number;
    isConnected: boolean;
    isReady: boolean;
    isBot: boolean;
    isFinished: boolean;
    tokens: ArraySchema<TokenState>;
    constructor(playerId?: string, sessionId?: string, name?: string, color?: string, seatIndex?: number);
}
