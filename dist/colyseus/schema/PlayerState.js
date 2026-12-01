"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlayerState = void 0;
const schema_1 = require("@colyseus/schema");
const TokenState_1 = require("./TokenState");
class PlayerState extends schema_1.Schema {
    constructor(playerId = '', sessionId = '', name = 'Player', color = 'blue', seatIndex = 0) {
        super();
        this.playerId = '';
        this.sessionId = '';
        this.name = 'Player';
        this.color = 'blue';
        this.seatIndex = 0;
        this.isConnected = true;
        this.isReady = false;
        this.isBot = false;
        this.isFinished = false;
        this.tokens = new schema_1.ArraySchema();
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
            this.tokens.push(new TokenState_1.TokenState(i, color));
        }
    }
}
exports.PlayerState = PlayerState;
__decorate([
    (0, schema_1.type)('string')
], PlayerState.prototype, "playerId", void 0);
__decorate([
    (0, schema_1.type)('string')
], PlayerState.prototype, "sessionId", void 0);
__decorate([
    (0, schema_1.type)('string')
], PlayerState.prototype, "name", void 0);
__decorate([
    (0, schema_1.type)('string')
], PlayerState.prototype, "color", void 0);
__decorate([
    (0, schema_1.type)('number')
], PlayerState.prototype, "seatIndex", void 0);
__decorate([
    (0, schema_1.type)('boolean')
], PlayerState.prototype, "isConnected", void 0);
__decorate([
    (0, schema_1.type)('boolean')
], PlayerState.prototype, "isReady", void 0);
__decorate([
    (0, schema_1.type)('boolean')
], PlayerState.prototype, "isBot", void 0);
__decorate([
    (0, schema_1.type)('boolean')
], PlayerState.prototype, "isFinished", void 0);
__decorate([
    (0, schema_1.type)([TokenState_1.TokenState])
], PlayerState.prototype, "tokens", void 0);
