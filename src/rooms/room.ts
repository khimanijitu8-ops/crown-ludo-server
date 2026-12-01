import WebSocket from 'ws';
import crypto from 'crypto';
import { GameState, Player, PlayerColor, MoveResult } from '../engine/types';
import * as ludoEngine from '../engine/ludoEngine';
import { DiceValidator } from '../engine/diceValidator';
import { config } from '../config';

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
  graceTimer?: NodeJS.Timeout | null;
  graceTimerSeq?: number;
  lastPing: number;
  isBot?: boolean;
}

export class GameRoom {
  public id: string;
  public roomCode: string;
  public playerCount: number;
  public isPrivate: boolean;
  public lifecycleState: 'LOBBY_WAITING' | 'ACTIVE_MATCH' | 'PLAYER_DISCONNECTED_GRACE' | 'FINISHED' = 'LOBBY_WAITING';
  public stateSeq: number = 0;
  public serverGameState: GameState | null = null;
  public clients: Map<string, RoomClient> = new Map(); // keyed by playerId
  public pendingRoll: { rollValue: number; legalMoves: number[]; playerColor: string; rolledAt: number } | null = null;
  public turnTimer: NodeJS.Timeout | null = null;
  public botTimer: NodeJS.Timeout | null = null;
  public turnDurationMs: number = config.turnTimeoutMs;
  public gracePeriodMs: number = config.gracePeriodMs;
  public createdAt: number = Date.now();
  public lastActivity: number = Date.now();
  public turnStartTime: number | null = null;
  public activeTurnDurationMs: number = config.turnTimeoutMs;
  public turnTimerRemainingMs: number | null = null;
  public turnTimerSeq: number = 0;
  public isTurnTimerPaused: boolean = false;

  constructor(id: string, roomCode: string, playerCount: number = 2, isPrivate: boolean = true) {
    this.id = id;
    this.roomCode = roomCode;
    this.playerCount = playerCount;
    this.isPrivate = isPrivate;
  }

  public nextSeq(): number {
    this.stateSeq += 1;
    this.lastActivity = Date.now();
    return this.stateSeq;
  }

  public addClient(ws: WebSocket, playerId: string, name: string, isHost: boolean = false, isBot: boolean = false): RoomClient {
    let reconnectToken = crypto.randomBytes(24).toString('hex');
    let sessionNonce = crypto.randomBytes(24).toString('hex');
    const client: RoomClient = {
      ws,
      playerId,
      name,
      isHost,
      reconnectToken,
      previousToken: null,
      previousExpiresAt: null,
      previousUsed: false,
      sessionNonce,
      connectionGen: (ws as any).connectionGen || 0,
      isDisconnected: false,
      lastPing: Date.now(),
      isBot,
    };
    this.clients.set(playerId, client);
    this.lastActivity = Date.now();
    return client;
  }

  public getClientBySocket(ws: WebSocket): RoomClient | null {
    for (const c of this.clients.values()) {
      if (c.ws === ws) return c;
    }
    return null;
  }

  public getClientByToken(token: string): { client: RoomClient; isPrevious: boolean } | null {
    if (!token || typeof token !== 'string') return null;
    const now = Date.now();
    for (const c of this.clients.values()) {
      if (c.reconnectToken === token) {
        return { client: c, isPrevious: false };
      }
      if (
        c.previousToken === token &&
        !c.previousUsed &&
        c.previousExpiresAt &&
        now < c.previousExpiresAt
      ) {
        return { client: c, isPrevious: true };
      }
    }
    return null;
  }

  public sealPreviousToken(client: RoomClient): void {
    client.previousToken = null;
    client.previousExpiresAt = null;
    client.previousUsed = true;
  }

  public broadcast(type: string, payload: any, excludeWs: WebSocket | null = null): void {
    const message = JSON.stringify({
      event: type,
      type,
      payload,
      stateSeq: this.stateSeq,
    });

    for (const client of this.clients.values()) {
      if (client.isBot) continue; // Bots don't need wire payloads
      if (!client.isDisconnected && client.ws !== excludeWs && client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.send(message);
        } catch {
          // Socket failure will be caught by ws.on('close')
        }
      }
    }
  }

  public assignColors(): void {
    const colors: PlayerColor[] =
      this.playerCount === 2
        ? ['blue', 'green']
        : this.playerCount === 3
        ? ['blue', 'red', 'green']
        : ['blue', 'red', 'green', 'yellow'];

    let idx = 0;
    for (const client of this.clients.values()) {
      client.playerColor = colors[idx % colors.length];
      idx++;
    }
  }

  public startGame(): GameState {
    this.assignColors();

    if (this.playerCount === 2) {
      this.serverGameState = ludoEngine.initialize2PlayerMatch('online_multiplayer', 'DIAGONAL', 'blue');
    } else if (this.playerCount === 3) {
      this.serverGameState = ludoEngine.initialize3PlayerMatch('online_multiplayer', 'blue');
    } else {
      this.serverGameState = ludoEngine.initialize4PlayerMatch('online_multiplayer', 'blue');
    }

    // Bind real player names and IDs to the GameState
    for (const client of this.clients.values()) {
      const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
      if (p) {
        p.id = client.playerId;
        p.name = client.name;
        p.isBot = Boolean(client.isBot);
      }
    }

    this.lifecycleState = 'ACTIVE_MATCH';
    this.nextSeq();
    this.startTurnTimer();
    this.checkAndScheduleBotTurn();
    return this.serverGameState;
  }

  public startTurnTimer(durationMs?: number): void {
    this.clearTurnTimer();
    this.isTurnTimerPaused = false;
    this.turnTimerRemainingMs = null;

    const duration = durationMs !== undefined ? durationMs : this.turnDurationMs;
    this.activeTurnDurationMs = duration;
    this.turnStartTime = Date.now();
    const timerSeq = ++this.turnTimerSeq;

    this.turnTimer = setTimeout(() => {
      if (this.turnTimerSeq !== timerSeq || this.lifecycleState !== 'ACTIVE_MATCH' || this.isTurnTimerPaused) {
        return;
      }
      this.handleTurnTimeout();
    }, duration);

    if (typeof this.turnTimer.unref === 'function') {
      this.turnTimer.unref();
    }
  }

  public pauseTurnTimer(): void {
    if (this.isTurnTimerPaused) return;
    if (!this.turnStartTime) return;

    const elapsed = Date.now() - this.turnStartTime;
    const totalDuration = this.activeTurnDurationMs || this.turnDurationMs;
    const remaining = Math.max(500, totalDuration - elapsed);

    this.turnTimerRemainingMs = remaining;
    this.isTurnTimerPaused = true;
    this.turnTimerSeq++; // Invalidate pending callback

    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    this.clearBotTimer();
  }

  public resumeTurnTimer(): void {
    if (!this.isTurnTimerPaused || this.turnTimerRemainingMs === null) return;

    const remaining = this.turnTimerRemainingMs;
    this.isTurnTimerPaused = false;
    this.turnTimerRemainingMs = null;

    this.startTurnTimer(remaining);

    // If active player is a bot, resume bot schedule
    if (this.serverGameState) {
      const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
      if (activePlayer && activePlayer.isBot) {
        this.checkAndScheduleBotTurn();
      }
    }
  }

  public clearTurnTimer(): void {
    this.turnTimerSeq++;
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    this.isTurnTimerPaused = false;
    this.turnTimerRemainingMs = null;
    this.turnStartTime = null;
  }

  public clearBotTimer(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
  }

  public checkAndScheduleBotTurn(): void {
    this.clearBotTimer();
    if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH') return;

    const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
    if (!activePlayer || !activePlayer.isBot) return;

    // Schedule proactive bot roll in 800-1200ms
    const rollDelay = 800 + Math.floor(Math.random() * 400);
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH') return;
      const currentActive = this.serverGameState.players[this.serverGameState.activePlayerIndex];
      if (!currentActive || !currentActive.isBot || currentActive.color !== activePlayer.color) return;

      if (!this.pendingRoll) {
        const rollResult = this.rollDiceAuthoritative(true);
        if (!rollResult || rollResult.legalMoves.length === 0) {
          // Auto-passed or turn shifted; next turn handled by checkAndScheduleBotTurn
          return;
        }

        // Schedule proactive bot move in 800-1200ms
        const moveDelay = 800 + Math.floor(Math.random() * 400);
        this.botTimer = setTimeout(() => {
          this.botTimer = null;
          if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH' || !this.pendingRoll) return;
          const bestTokenId = ludoEngine.selectBestBotToken(
            this.serverGameState,
            this.pendingRoll.rollValue,
            this.pendingRoll.legalMoves
          );
          this.executeMoveAuthoritative(bestTokenId, true);
        }, moveDelay);
        if (typeof this.botTimer.unref === 'function') {
          this.botTimer.unref();
        }
      }
    }, rollDelay);
    if (typeof this.botTimer.unref === 'function') {
      this.botTimer.unref();
    }
  }

  public handleTurnTimeout(): void {
    if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH') return;

    if (this.pendingRoll) {
      // Auto move the best legal token
      const botTokenId = ludoEngine.selectBestBotToken(
        this.serverGameState,
        this.pendingRoll.rollValue,
        this.pendingRoll.legalMoves
      );
      this.executeMoveAuthoritative(botTokenId, true);
    } else {
      // Auto roll
      this.rollDiceAuthoritative(true);
    }
  }

  public rollDiceAuthoritative(isAuto: boolean = false): { rollValue: number; legalMoves: number[] } | null {
    if (!this.serverGameState || this.lifecycleState !== 'ACTIVE_MATCH') return null;

    const rollValue = DiceValidator.generateAuthoritativeRoll();
    const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
    if (!activePlayer) return null;

    // First action seals previous token grace
    const activeClient = Array.from(this.clients.values()).find(c => c.playerColor === activePlayer.color);
    if (activeClient) {
      this.sealPreviousToken(activeClient);
    }

    const rollResult = ludoEngine.handleDiceRoll(this.serverGameState, rollValue);
    this.serverGameState = rollResult.nextState;
    const seq = this.nextSeq();

    if (rollResult.autoPassed) {
      this.pendingRoll = null;
      const nextColor = this.serverGameState.players[this.serverGameState.activePlayerIndex]?.color;
      const diceSeq = this.nextSeq();
      this.broadcast('DICE_ROLLED', {
        playerColor: activePlayer.color,
        rollValue,
        rolledValue: rollValue,
        legalMoves: [],
        movableTokenIds: [],
        remainingTurnTimeMs: 0,
        stateSeq: diceSeq,
        autoPassed: true,
        isAutoPass: true,
        nextColor,
      });

      const passSeq = this.nextSeq();
      this.broadcast('TURN_CHANGED', {
        currentTurn: nextColor,
        nextColor,
        turnDurationMs: this.turnDurationMs,
        stateSeq: passSeq,
      });

      this.broadcast('TURN_PASSED', {
        currentTurn: nextColor,
        nextColor,
        turnDurationMs: this.turnDurationMs,
        stateSeq: passSeq,
      });

      this.startTurnTimer();
      this.checkAndScheduleBotTurn();
      return { rollValue, legalMoves: [] };
    }

    const legalMoves = ludoEngine.getLegalMoves(activePlayer, rollValue);
    this.pendingRoll = {
      rollValue,
      legalMoves,
      playerColor: activePlayer.color,
      rolledAt: Date.now(),
    };

    this.broadcast('DICE_ROLLED', {
      playerColor: activePlayer.color,
      rollValue,
      rolledValue: rollValue,
      legalMoves,
      movableTokenIds: legalMoves,
      remainingTurnTimeMs: this.turnDurationMs,
      stateSeq: seq,
      autoPassed: false,
      isAutoPass: false,
    });

    this.startTurnTimer();
    return { rollValue, legalMoves };
  }

  public executeMoveAuthoritative(tokenId: number, isAuto: boolean = false): MoveResult | null {
    if (!this.serverGameState || !this.pendingRoll) return null;

    const activePlayer = this.serverGameState.players[this.serverGameState.activePlayerIndex];
    if (!activePlayer) return null;

    const activeClient = Array.from(this.clients.values()).find(c => c.playerColor === activePlayer.color);
    if (activeClient) {
      this.sealPreviousToken(activeClient);
    }

    const moveResult = ludoEngine.executeMove(this.serverGameState, tokenId);
    this.serverGameState = moveResult.nextState;
    const rolledVal = this.pendingRoll.rollValue;
    this.pendingRoll = null;
    const seq = this.nextSeq();

    this.broadcast('TOKEN_MOVED', {
      playerColor: activePlayer.color,
      tokenId,
      diceValue: rolledVal,
      captured: moveResult.hasKilled,
      extraTurn: moveResult.extraTurn,
      reachedHome: moveResult.reachedHome,
      killedInfo: moveResult.killedInfo,
      serverGameState: this.serverGameState,
      currentGameState: this.serverGameState,
      stateSeq: seq,
    });

    if (this.serverGameState.gameStatus === 'FINISHED') {
      this.lifecycleState = 'FINISHED';
      this.clearTurnTimer();
      this.clearBotTimer();
      this.broadcast('MATCH_FINISHED', {
        winnerColor: this.serverGameState.winners[0],
        winnerName: this.serverGameState.players.find((p) => p.color === this.serverGameState?.winners[0])?.name || 'Winner',
        finalScores: this.serverGameState.players.map((p) => ({
          color: p.color,
          name: p.name,
          rank: p.finishRank || 0,
        })),
        stateSeq: seq,
      });
      return moveResult;
    }

    const nextColor = this.serverGameState.players[this.serverGameState.activePlayerIndex]?.color;
    const passSeq = this.nextSeq();
    this.broadcast('TURN_CHANGED', {
      currentTurn: nextColor,
      nextColor,
      turnDurationMs: this.turnDurationMs,
      stateSeq: passSeq,
    });
    this.broadcast('TURN_PASSED', {
      currentTurn: nextColor,
      nextColor,
      turnDurationMs: this.turnDurationMs,
      stateSeq: passSeq,
    });

    this.startTurnTimer();
    this.checkAndScheduleBotTurn();
    return moveResult;
  }

  private clearClientGraceTimer(client: RoomClient): void {
    client.graceTimerSeq = (client.graceTimerSeq || 0) + 1;
    if (client.graceTimer) {
      clearTimeout(client.graceTimer);
      client.graceTimer = null;
    }
  }

  private hasAnyDisconnectedHuman(): boolean {
    for (const c of this.clients.values()) {
      if (!c.isBot && c.isDisconnected) {
        return true;
      }
    }
    return false;
  }

  public handleDisconnect(client: RoomClient): void {
    if (
      client.isBot ||
      client.isDisconnected ||
      this.lifecycleState === 'FINISHED' ||
      this.lifecycleState === 'LOBBY_WAITING'
    ) {
      return;
    }

    client.isDisconnected = true;
    client.disconnectedAt = Date.now();
    this.clearClientGraceTimer(client);

    this.broadcast('PLAYER_DISCONNECTED_GRACE', {
      playerId: client.playerId,
      name: client.name,
      playerColor: client.playerColor,
      gracePeriodMs: this.gracePeriodMs,
      stateSeq: this.nextSeq(),
    });

    if (this.lifecycleState === 'ACTIVE_MATCH') {
      this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
      this.pauseTurnTimer();
    }

    if (this.lifecycleState === 'PLAYER_DISCONNECTED_GRACE') {
      const seq = (client.graceTimerSeq = (client.graceTimerSeq || 0) + 1);
      client.graceTimer = setTimeout(() => {
        this.handleGracePeriodExpiration(client, seq);
      }, this.gracePeriodMs);
      if (typeof client.graceTimer.unref === 'function') {
        client.graceTimer.unref();
      }
    }
  }

  public handleGracePeriodExpiration(client: RoomClient, expectedSeq?: number): void {
    if (this.lifecycleState === 'FINISHED' || !client.isDisconnected) return;
    if (expectedSeq !== undefined && client.graceTimerSeq !== expectedSeq) return;

    this.clearClientGraceTimer(client);
    client.isDisconnected = false;
    client.isBot = true;
    const baseName = client.name.endsWith(' (Bot)') ? client.name : `${client.name} (Bot)`;
    client.name = baseName;

    // Convert only this disconnected player to bot
    if (this.serverGameState) {
      const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
      if (p) {
        p.isBot = true;
        p.name = baseName;
      }
    }

    // Invalidate server-side credentials permanently for this player only
    client.reconnectToken = null;
    client.previousToken = null;
    client.previousExpiresAt = null;
    client.sessionNonce = null;
    client.previousUsed = true;

    this.broadcast('PLAYER_LEFT_PERMANENT', {
      playerId: client.playerId,
      playerColor: client.playerColor,
      convertedToBot: true,
      stateSeq: this.nextSeq(),
    });

    if (this.hasAnyDisconnectedHuman()) {
      // Keep PLAYER_DISCONNECTED_GRACE and paused turn timer while another human remains disconnected
      this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
      return;
    }

    this.lifecycleState = 'ACTIVE_MATCH';
    if (this.isTurnTimerPaused && this.turnTimerRemainingMs !== null) {
      this.resumeTurnTimer();
    } else {
      this.isTurnTimerPaused = false;
      this.turnTimerRemainingMs = null;
      this.startTurnTimer();
      this.checkAndScheduleBotTurn();
    }
  }

  public handleLeaveRoom(client: RoomClient): void {
    this.clearClientGraceTimer(client);
    client.isDisconnected = false;
    client.reconnectToken = null;
    client.previousToken = null;
    client.previousExpiresAt = null;
    client.sessionNonce = null;
    client.previousUsed = true;
    client.isBot = true;
    client.name = client.name.endsWith(' (Bot)') ? client.name : `${client.name} (Bot)`;

    if (this.serverGameState) {
      const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
      if (p) {
        p.isBot = true;
        p.name = client.name;
      }
    }

    const seq = this.nextSeq();
    this.broadcast('PLAYER_LEFT_PERMANENT', {
      playerId: client.playerId,
      playerColor: client.playerColor,
      convertedToBot: true,
      stateSeq: seq,
    });

    if (this.lifecycleState === 'FINISHED') return;

    if (this.hasAnyDisconnectedHuman()) {
      this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
      return;
    }

    if (this.lifecycleState === 'PLAYER_DISCONNECTED_GRACE') {
      this.lifecycleState = 'ACTIVE_MATCH';
      if (this.isTurnTimerPaused && this.turnTimerRemainingMs !== null) {
        this.resumeTurnTimer();
      } else {
        this.startTurnTimer();
        this.checkAndScheduleBotTurn();
      }
    } else if (
      this.lifecycleState === 'ACTIVE_MATCH' &&
      this.serverGameState?.players[this.serverGameState.activePlayerIndex]?.color === client.playerColor
    ) {
      this.checkAndScheduleBotTurn();
    }
  }

  public acknowledgeReconnect(client: RoomClient, token: string): boolean {
    if (client.reconnectToken === token) {
      this.sealPreviousToken(client);
      return true;
    }
    return false;
  }

  public handleReconnect(ws: WebSocket, client: RoomClient, isPreviousToken: boolean = false): void {
    if (client.ws && client.ws !== ws && client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.close(4001, 'SUPERSEDED_BY_RECONNECT');
      } catch {}
    }
    client.ws = ws;
    client.connectionGen = (ws as any).connectionGen || 0;
    client.isDisconnected = false;
    client.disconnectedAt = undefined;

    // Cryptographic 24-byte token rotation and 10-second grace window
    const newToken = crypto.randomBytes(24).toString('hex');
    const oldToken = client.reconnectToken;
    client.previousToken = oldToken;
    client.previousExpiresAt = Date.now() + 10000;
    client.previousUsed = isPreviousToken ? true : false;
    client.reconnectToken = newToken;
    client.sessionNonce = crypto.randomBytes(24).toString('hex');

    this.clearClientGraceTimer(client);

    if (this.serverGameState) {
      const p = this.serverGameState.players.find((pl) => pl.color === client.playerColor);
      if (p) {
        p.isBot = false;
        p.name = client.name;
      }
    }

    if (this.hasAnyDisconnectedHuman()) {
      this.lifecycleState = 'PLAYER_DISCONNECTED_GRACE';
    } else {
      this.lifecycleState = 'ACTIVE_MATCH';
      this.resumeTurnTimer();
    }
    const seq = this.nextSeq();

    // Calculate actual remaining milliseconds from the active turn timer (or preserved paused duration)
    const elapsedTurnMs = this.turnStartTime ? Math.max(0, Date.now() - this.turnStartTime) : 0;
    const totalTurnMs = this.activeTurnDurationMs || this.turnDurationMs;
    const remainingTurnTimeMs =
      this.isTurnTimerPaused && this.turnTimerRemainingMs !== null
        ? this.turnTimerRemainingMs
        : Math.max(0, totalTurnMs - elapsedTurnMs);
    const activeIndex = this.serverGameState?.activePlayerIndex ?? 0;
    const activePlayer = this.serverGameState?.players[activeIndex];
    const activeColor = activePlayer?.color || 'blue';

    // Send full symmetric snapshot directly to reconnected client with NEW rotated token
    const snapshot = {
      roomId: this.id,
      playerColor: client.playerColor,
      reconnectToken: newToken,
      sessionNonce: client.sessionNonce,
      activePlayerColor: activeColor,
      currentTurn: activeColor,
      serverGameState: this.serverGameState,
      gameStateSnapshot: this.serverGameState,
      players: Array.from(this.clients.values()).map(c => ({
        playerId: c.playerId,
        name: c.name,
        color: c.playerColor,
        isHost: c.isHost,
        isBot: c.isBot,
      })),
      stateSeq: seq,
      reconnected: true,
      pendingRoll: this.pendingRoll,
      remainingTurnTimeMs,
      turnDurationMs: this.turnDurationMs,
    };

    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ event: 'RECONNECT_SUCCESS', type: 'RECONNECT_SUCCESS', payload: snapshot, stateSeq: seq }));
      } catch {}
    }

    // Notify other players
    this.broadcast('PLAYER_RECONNECTED', {
      playerId: client.playerId,
      playerColor: client.playerColor,
      stateSeq: seq,
    }, ws);
  }

  public cleanup(): void {
    this.closeRoom();
  }

  public closeRoom(): void {
    this.clearTurnTimer();
    this.clearBotTimer();
    for (const client of this.clients.values()) {
      this.clearClientGraceTimer(client);
    }
    this.lifecycleState = 'FINISHED';
  }
}
