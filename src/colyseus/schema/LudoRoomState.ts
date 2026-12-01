import { Schema, type, MapSchema, ArraySchema } from '@colyseus/schema';
import { PlayerState } from './PlayerState';

export type RoomLifecycleStatus =
  | 'CREATING'
  | 'WAITING_FOR_PLAYERS'
  | 'WAITING_FOR_READY'
  | 'STARTING'
  | 'ACTIVE_MATCH'
  | 'PLAYER_DISCONNECTED_GRACE'
  | 'CANCELLED'
  | 'FINISHED'
  | 'DISPOSING'
  | 'DISPOSED';

export class LudoRoomState extends Schema {
  @type('string') roomId: string = '';
  @type('string') roomCode: string = '';
  @type('string') creatorSessionId: string = '';
  @type('boolean') isPrivate: boolean = false;
  @type('number') maxPlayers: number = 2;
  @type('number') requiredPlayers: number = 2;
  @type('number') currentPlayers: number = 0;
  @type('number') readyPlayers: number = 0;
  @type('string') roomStatus: string = 'CREATING';
  @type('string') activePlayerColor: string = 'blue';
  @type('string') turnPhase: string = 'rolling'; // 'rolling' | 'moving' | 'bot_thinking' | 'turn_transitioning' | 'game_over'
  @type('number') diceValue: number = 0;
  @type('number') consecutiveSixes: number = 0;
  @type('string') winner: string = '';
  @type('string') message: string = '';
  @type(['number']) movableTokenIds = new ArraySchema<number>();
  @type('number') stateSeq: number = 0;
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();

  public nextSeq(): number {
    this.stateSeq += 1;
    return this.stateSeq;
  }
}
