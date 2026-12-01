import { Schema, type } from '@colyseus/schema';

export class TokenState extends Schema {
  @type('number') tokenId: number = 0;
  @type('string') playerColor: string = 'blue';
  @type('number') stepCount: number = 0;
  @type('number') position: number = -1; // -1 represents yard or home column/finished
  @type('boolean') isHome: boolean = false;
  @type('string') state: string = 'HOME_YARD'; // 'HOME_YARD' | 'ACTIVE_TRACK' | 'HOME_COLUMN' | 'FINISHED'

  constructor(tokenId: number = 0, playerColor: string = 'blue') {
    super();
    this.tokenId = tokenId;
    this.playerColor = playerColor;
    this.stepCount = 0;
    this.position = -1;
    this.isHome = false;
    this.state = 'HOME_YARD';
  }
}
