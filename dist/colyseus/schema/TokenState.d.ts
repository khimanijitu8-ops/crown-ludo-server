import { Schema } from '@colyseus/schema';
export declare class TokenState extends Schema {
    tokenId: number;
    playerColor: string;
    stepCount: number;
    position: number;
    isHome: boolean;
    state: string;
    constructor(tokenId?: number, playerColor?: string);
}
