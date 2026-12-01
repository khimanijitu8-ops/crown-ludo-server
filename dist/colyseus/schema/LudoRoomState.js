"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LudoRoomState = void 0;
const schema_1 = require("@colyseus/schema");
const PlayerState_1 = require("./PlayerState");
class LudoRoomState extends schema_1.Schema {
    constructor() {
        super(...arguments);
        this.roomId = '';
        this.roomCode = '';
        this.creatorSessionId = '';
        this.isPrivate = false;
        this.maxPlayers = 2;
        this.requiredPlayers = 2;
        this.currentPlayers = 0;
        this.readyPlayers = 0;
        this.roomStatus = 'CREATING';
        this.activePlayerColor = 'blue';
        this.turnPhase = 'rolling'; // 'rolling' | 'moving' | 'bot_thinking' | 'turn_transitioning' | 'game_over'
        this.diceValue = 0;
        this.consecutiveSixes = 0;
        this.winner = '';
        this.message = '';
        this.movableTokenIds = new schema_1.ArraySchema();
        this.stateSeq = 0;
        this.players = new schema_1.MapSchema();
    }
    nextSeq() {
        this.stateSeq += 1;
        return this.stateSeq;
    }
}
exports.LudoRoomState = LudoRoomState;
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "roomId", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "roomCode", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "creatorSessionId", void 0);
__decorate([
    (0, schema_1.type)('boolean')
], LudoRoomState.prototype, "isPrivate", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "maxPlayers", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "requiredPlayers", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "currentPlayers", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "readyPlayers", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "roomStatus", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "activePlayerColor", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "turnPhase", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "diceValue", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "consecutiveSixes", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "winner", void 0);
__decorate([
    (0, schema_1.type)('string')
], LudoRoomState.prototype, "message", void 0);
__decorate([
    (0, schema_1.type)(['number'])
], LudoRoomState.prototype, "movableTokenIds", void 0);
__decorate([
    (0, schema_1.type)('number')
], LudoRoomState.prototype, "stateSeq", void 0);
__decorate([
    (0, schema_1.type)({ map: PlayerState_1.PlayerState })
], LudoRoomState.prototype, "players", void 0);
