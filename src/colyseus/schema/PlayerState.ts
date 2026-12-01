import { Schema, type, ArraySchema } from '@colyseus/schema';
import { TokenState } from './TokenState';

export class PlayerState extends Schema {
  @type('string') playerId: string = '';
  @type('string') sessionId: string = '';
  @type('string') name: string = 'Player';
  @type('string') color: string = 'blue';
  @type('number') seatIndex: number = 0;
  @type('boolean') isConnected: boolean = true;
  @type('boolean') isReady: boolean = false;
  @type('boolean') isBot: boolean = false;
  @type('boolean') isFinished: boolean = false;
  @type([TokenState]) tokens = new ArraySchema<TokenState>();

  constructor(
    playerId: string = '',
    sessionId: string = '',
    name: string = 'Player',
    color: string = 'blue',
    seatIndex: number = 0
  ) {
    super();
    this.playerId = playerId;
    this.sessionId = sessionId;
    this.name = name;
    this.color = color;
    this.seatIndex = seatIndex;
    this.isConnected = true;
    this.isReady = false;
    this.isBot = false;
    this.isFinished = false;

    // Initialize 4 imperial tokens in the yard (-1)
    for (let i = 0; i < 4; i++) {
      this.tokens.push(new TokenState(i, color));
    }
  }
}
