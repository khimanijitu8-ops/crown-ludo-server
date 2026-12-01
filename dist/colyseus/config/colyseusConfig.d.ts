export interface ColyseusConfig {
    port: number;
    host: string;
    reconnectGracePeriodSec: number;
    turnTimeoutSec: number;
    maxClientsPerRoom: number;
    pingIntervalMs: number;
}
export declare const colyseusConfig: ColyseusConfig;
