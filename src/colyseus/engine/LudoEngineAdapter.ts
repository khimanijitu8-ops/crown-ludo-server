import { GameState, MoveResult, Player, PlayerColor, BotDifficulty } from '../../engine/types';
import {
  createInitialGame,
  handleDiceRoll,
  executeMove,
  selectBestBotToken,
} from '../../engine/ludoEngine';
import { DiceValidator } from '../../engine/diceValidator';
import { LudoRoomState } from '../schema/LudoRoomState';
import { PlayerState } from '../schema/PlayerState';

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

export class LudoEngineAdapter {
  private engineState: GameState | null = null;
  private sessionIdToColor = new Map<string, PlayerColor>();
  private colorToSessionId = new Map<PlayerColor, string>();

  /**
   * Initializes the shared deterministic Ludo game engine with the given players.
   */
  public initializeGame(players: PlayerSetupConfig[], initialColor: PlayerColor = 'blue'): GameState {
    this.sessionIdToColor.clear();
    this.colorToSessionId.clear();

    const playerConfigs = players.map((p) => {
      this.sessionIdToColor.set(p.sessionId, p.color);
      this.colorToSessionId.set(p.color, p.sessionId);
      return {
        name: p.name,
        color: p.color,
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
        avatarEmoji: p.avatarEmoji,
        avatarId: p.avatarId,
      };
    });

    this.engineState = createInitialGame('online_multiplayer', playerConfigs, initialColor);
    return this.engineState;
  }

  public getEngineState(): GameState | null {
    return this.engineState;
  }

  public getSessionIdForColor(color: PlayerColor): string | undefined {
    return this.colorToSessionId.get(color);
  }

  public getColorForSessionId(sessionId: string): PlayerColor | undefined {
    return this.sessionIdToColor.get(sessionId);
  }

  public getActivePlayer(): Player | null {
    if (!this.engineState) return null;
    return this.engineState.players[this.engineState.activePlayerIndex] || null;
  }

  public getActivePlayerColor(): PlayerColor | null {
    const active = this.getActivePlayer();
    return active ? active.color : null;
  }

  public getActivePlayerSessionId(): string | undefined {
    const color = this.getActivePlayerColor();
    return color ? this.getSessionIdForColor(color) : undefined;
  }

  public isPlayerTurn(sessionId: string): boolean {
    const activeSessionId = this.getActivePlayerSessionId();
    return activeSessionId !== undefined && activeSessionId === sessionId;
  }

  /**
   * Authoritative dice roll execution.
   * Client-provided dice rolls are never accepted; server uses cryptographically secure generator or controlled seed in test.
   */
  public rollDice(
    sessionId: string,
    explicitRoll?: number
  ): {
    success: boolean;
    roll: number;
    autoPassed: boolean;
    legalMoves: number[];
    penaltyApplied?: boolean;
    error?: string;
  } {
    if (!this.engineState) {
      return { success: false, roll: 0, autoPassed: false, legalMoves: [], error: 'GAME_NOT_INITIALIZED' };
    }

    if (this.engineState.gameStatus === 'FINISHED') {
      return { success: false, roll: 0, autoPassed: false, legalMoves: [], error: 'GAME_ALREADY_FINISHED' };
    }

    if (!this.isPlayerTurn(sessionId)) {
      return { success: false, roll: 0, autoPassed: false, legalMoves: [], error: 'NOT_PLAYER_TURN' };
    }

    if (this.engineState.turnPhase !== 'rolling' && this.engineState.turnPhase !== 'bot_thinking') {
      return { success: false, roll: 0, autoPassed: false, legalMoves: [], error: 'INVALID_TURN_PHASE' };
    }

    // Generate authoritative roll (or use explicit roll for deterministic unit testing)
    const roll = explicitRoll ?? DiceValidator.generateAuthoritativeRoll();
    if (roll < 1 || roll > 6) {
      return { success: false, roll: 0, autoPassed: false, legalMoves: [], error: 'INVALID_DICE_VALUE' };
    }

    const rollResult = handleDiceRoll(this.engineState, roll);
    this.engineState = rollResult.nextState;

    return {
      success: true,
      roll,
      autoPassed: rollResult.autoPassed,
      legalMoves: rollResult.legalMoves,
      penaltyApplied: rollResult.penaltyApplied,
    };
  }

  /**
   * Authoritative token move execution.
   */
  public moveToken(
    sessionId: string,
    tokenId: number
  ): {
    success: boolean;
    moveResult?: MoveResult;
    error?: string;
  } {
    if (!this.engineState) {
      return { success: false, error: 'GAME_NOT_INITIALIZED' };
    }

    if (this.engineState.gameStatus === 'FINISHED') {
      return { success: false, error: 'GAME_ALREADY_FINISHED' };
    }

    if (!this.isPlayerTurn(sessionId)) {
      return { success: false, error: 'NOT_PLAYER_TURN' };
    }

    if (this.engineState.turnPhase !== 'moving') {
      return { success: false, error: 'INVALID_TURN_PHASE_FOR_MOVE' };
    }

    if (!this.engineState.movableTokenIds.includes(tokenId)) {
      return { success: false, error: 'ILLEGAL_TOKEN_MOVE' };
    }

    const moveResult = executeMove(this.engineState, tokenId);
    this.engineState = moveResult.nextState;

    return {
      success: true,
      moveResult,
    };
  }

  /**
   * Executes a full bot turn authoritatively (roll + move) if the active player is a bot.
   */
  public executeBotTurn(explicitRoll?: number): {
    hasBotTurn: boolean;
    roll?: number;
    movedTokenId?: number;
    autoPassed?: boolean;
    penaltyApplied?: boolean;
    moveResult?: MoveResult;
    error?: string;
  } {
    if (!this.engineState || this.engineState.gameStatus === 'FINISHED') {
      return { hasBotTurn: false };
    }

    const activePlayer = this.getActivePlayer();
    if (!activePlayer || !activePlayer.isBot) {
      return { hasBotTurn: false };
    }

    const activeSessionId = this.getActivePlayerSessionId();
    if (!activeSessionId) return { hasBotTurn: false };

    // 1. Roll dice for bot
    const rollRes = this.rollDice(activeSessionId, explicitRoll);
    if (!rollRes.success) {
      return { hasBotTurn: false, error: rollRes.error };
    }

    if (rollRes.autoPassed) {
      return {
        hasBotTurn: true,
        roll: rollRes.roll,
        autoPassed: true,
        penaltyApplied: rollRes.penaltyApplied,
      };
    }

    // 2. Select best token according to bot difficulty heuristics
    const bestToken = selectBestBotToken(
      this.engineState,
      rollRes.roll,
      rollRes.legalMoves,
      activePlayer.botDifficulty
    );

    if (bestToken === -1) {
      return { hasBotTurn: true, roll: rollRes.roll, autoPassed: true };
    }

    // 3. Execute move
    const moveRes = this.moveToken(activeSessionId, bestToken);
    return {
      hasBotTurn: true,
      roll: rollRes.roll,
      movedTokenId: bestToken,
      autoPassed: false,
      moveResult: moveRes.moveResult,
    };
  }

  /**
   * Converts disconnected human player to a bot in the engine.
   */
  public convertPlayerToBot(sessionId: string): boolean {
    if (!this.engineState) return false;
    const color = this.sessionIdToColor.get(sessionId);
    if (!color) return false;

    const player = this.engineState.players.find((p) => p.color === color);
    if (!player) return false;

    player.isBot = true;
    player.name = `${player.name} (Bot)`;
    player.botDifficulty = 'Medium';

    if (this.isPlayerTurn(sessionId) && this.engineState.turnPhase === 'rolling') {
      this.engineState.turnPhase = 'bot_thinking';
    }

    return true;
  }

  /**
   * Synchronizes internal deterministic GameState to Colyseus Schema.
   */
  public syncToSchema(roomState: LudoRoomState): void {
    if (!this.engineState) return;

    const activePlayer = this.getActivePlayer();
    if (activePlayer) {
      roomState.activePlayerColor = activePlayer.color;
    }

    roomState.turnPhase = this.engineState.turnPhase;
    roomState.diceValue = this.engineState.diceValue ?? this.engineState.diceRoll ?? 0;
    roomState.consecutiveSixes = this.engineState.consecutiveSixes;
    roomState.message = this.engineState.message;

    // Synchronize movableTokenIds
    roomState.movableTokenIds.clear();
    for (const tokenId of this.engineState.movableTokenIds) {
      roomState.movableTokenIds.push(tokenId);
    }

    // Synchronize player and token positions
    for (const enginePlayer of this.engineState.players) {
      const sessionId = this.colorToSessionId.get(enginePlayer.color);
      let schemaPlayer: PlayerState | undefined;

      if (sessionId) {
        schemaPlayer = roomState.players.get(sessionId);
      }

      // If schemaPlayer not found by sessionId (e.g. converted bot or reconnecting), search by color
      if (!schemaPlayer) {
        roomState.players.forEach((p) => {
          if (p.color === enginePlayer.color) {
            schemaPlayer = p;
          }
        });
      }

      if (schemaPlayer) {
        schemaPlayer.isFinished = enginePlayer.isFinished;
        schemaPlayer.isBot = enginePlayer.isBot;

        for (let i = 0; i < enginePlayer.tokens.length; i++) {
          const eToken = enginePlayer.tokens[i];
          const sToken = schemaPlayer.tokens[i];
          if (sToken && eToken) {
            sToken.stepCount = eToken.stepCount;
            sToken.position = eToken.boardIndex;
            sToken.state = eToken.state;
            sToken.isHome = eToken.state === 'FINISHED';
          }
        }
      }
    }

    // Match Status and Winners
    if (this.engineState.gameStatus === 'FINISHED') {
      roomState.roomStatus = 'FINISHED';
      roomState.winner = this.engineState.winners[0] || '';
    }

    if (typeof roomState.nextSeq === 'function') {
      roomState.nextSeq();
    } else {
      roomState.stateSeq = (roomState.stateSeq || 0) + 1;
    }
  }
}
