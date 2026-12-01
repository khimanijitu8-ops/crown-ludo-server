"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.colyseusConfig = void 0;
exports.colyseusConfig = {
    port: parseInt(process.env.COLYSEUS_PORT || '2567', 10),
    host: process.env.COLYSEUS_HOST || '0.0.0.0',
    reconnectGracePeriodSec: parseInt(process.env.COLYSEUS_RECONNECT_GRACE_SEC || '30', 10),
    turnTimeoutSec: parseInt(process.env.COLYSEUS_TURN_TIMEOUT_SEC || '15', 10),
    maxClientsPerRoom: 4,
    pingIntervalMs: 5000,
};
