import { TOTAL_STEPS_TO_GOAL } from './boardCoordinates';
import { BOARD_SLOTS, BotDifficulty, GameState, MoveResult, Player, PlayerColor, Token, TokenState } from './types';
export { BOARD_SLOTS, TOTAL_STEPS_TO_GOAL };
export declare function initializeTokens(color: PlayerColor): Token[];
export declare function createInitialPlayer(id: string | number, name: string, color: PlayerColor, isBot: boolean, avatarEmoji?: string, avatarId?: string, botDifficulty?: BotDifficulty): Player;
export declare function createInitialGame(mode: GameState["mode"] | undefined, playerConfigs: {
    name: string;
    color: PlayerColor;
    isBot: boolean;
    avatarEmoji?: string;
    avatarId?: string;
    botDifficulty?: BotDifficulty;
}[], initialColor?: PlayerColor): GameState;
export declare function initialize2PlayerMatch(mode?: GameState['mode'], layout?: 'DIAGONAL' | 'OPPOSITE' | 'ADJACENT', humanColor?: PlayerColor): GameState;
export declare function initialize3PlayerMatch(mode?: GameState['mode'], humanColor?: PlayerColor): GameState;
export declare function initialize4PlayerMatch(mode?: GameState['mode'], humanColor?: PlayerColor): GameState;
export declare const applyTokenMove: (state: GameState, tokenId: number, _expectedColor?: PlayerColor) => MoveResult;
export declare const getMovableTokenIds: typeof getLegalMoves;
export declare function canTokenMove(token: Token, roll: number): boolean;
export declare function getLegalMoves(player: Player, roll: number): number[];
export declare function getNextActivePlayerIndex(players: Player[], currentIndex: number): number;
export declare function handleDiceRoll(state: GameState, roll: number): {
    nextState: GameState;
    autoPassed: boolean;
    legalMoves: number[];
    penaltyApplied?: boolean;
};
export declare function executeMove(state: GameState, tokenId: number): MoveResult;
export declare function calculateNextPosition(token: Token, diceValue: number): {
    stepCount: number;
    boardIndex: number;
    state: TokenState;
};
export declare function calculateBotMove(state: GameState, explicitDifficulty?: BotDifficulty, explicitRoll?: number, explicitLegalMoves?: number[]): number;
export declare function selectBestBotToken(state: GameState, roll: number, legalMoves: number[], explicitDifficulty?: string): number;
