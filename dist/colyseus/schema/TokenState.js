"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TokenState = void 0;
const schema_1 = require("@colyseus/schema");
class TokenState extends schema_1.Schema {
    constructor(tokenId = 0, playerColor = 'blue') {
        super();
        this.tokenId = 0;
        this.playerColor = 'blue';
        this.stepCount = 0;
        this.position = -1; // -1 represents yard or home column/finished
        this.isHome = false;
        this.state = 'HOME_YARD'; // 'HOME_YARD' | 'ACTIVE_TRACK' | 'HOME_COLUMN' | 'FINISHED'
        this.tokenId = tokenId;
        this.playerColor = playerColor;
        this.stepCount = 0;
        this.position = -1;
        this.isHome = false;
        this.state = 'HOME_YARD';
    }
}
exports.TokenState = TokenState;
__decorate([
    (0, schema_1.type)('number')
], TokenState.prototype, "tokenId", void 0);
__decorate([
    (0, schema_1.type)('string')
], TokenState.prototype, "playerColor", void 0);
__decorate([
    (0, schema_1.type)('number')
], TokenState.prototype, "stepCount", void 0);
__decorate([
    (0, schema_1.type)('number')
], TokenState.prototype, "position", void 0);
__decorate([
    (0, schema_1.type)('boolean')
], TokenState.prototype, "isHome", void 0);
__decorate([
    (0, schema_1.type)('string')
], TokenState.prototype, "state", void 0);
