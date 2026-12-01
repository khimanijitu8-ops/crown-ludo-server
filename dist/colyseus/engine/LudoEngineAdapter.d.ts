import { GameState, MoveResult, Player, PlayerColor, BotDifficulty } from '../../engine/types';
import { LudoRoomState } from '../schema/LudoRoomState';
export interface PlayerSetupConfig {
    sessionId: string;
    playerId: string;
    name: string;
    color: PlayerColor;
    isBot: boolean;
    botDifficulty?: BotDifficulty;
    avatarEmoji?: string;
    avatarId?: string;
}
export declare class LudoEngineAdapter {
    private engineState;
    private sessionIdToColor;
    private colorToSessionId;
    /**
     * Initializes the shared deterministic Ludo game engine with the given players.
     */
    initializeGame(players: PlayerSetupConfig[], initialColor?: PlayerColor): GameState;
    getEngineState(): GameState | null;
    getSessionIdForColor(color: PlayerColor): string | undefined;
    getColorForSessionId(sessionId: string): PlayerColor | undefined;
    getActivePlayer(): Player | null;
    getActivePlayerColor(): PlayerColor | null;
    getActivePlayerSessionId(): string | undefined;
    isPlayerTurn(sessionId: string): boolean;
    /**
     * Authoritative dice roll execution.
     * Client-provided dice rolls are never accepted; server uses cryptographically secure generator or controlled seed in test.
     */
    rollDice(sessionId: string, explicitRoll?: number): {
        success: boolean;
        roll: number;
        autoPassed: boolean;
        legalMoves: number[];
        penaltyApplied?: boolean;
        error?: string;
    };
    /**
     * Authoritative token move execution.
     */
    moveToken(sessionId: string, tokenId: number): {
        success: boolean;
        moveResult?: MoveResult;
        error?: string;
    };
    /**
     * Executes a full bot turn authoritatively (roll + move) if the active player is a bot.
     */
    executeBotTurn(explicitRoll?: number): {
        hasBotTurn: boolean;
        roll?: number;
        movedTokenId?: number;
        autoPassed?: boolean;
        penaltyApplied?: boolean;
        moveResult?: MoveResult;
        error?: string;
    };
    /**
     * Converts disconnected human player to a bot in the engine.
     */
    convertPlayerToBot(sessionId: string): boolean;
    /**
     * Synchronizes internal deterministic GameState to Colyseus Schema.
     */
    syncToSchema(roomState: LudoRoomState): void;
}
