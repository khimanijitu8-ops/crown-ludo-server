import http from 'http';
import { Server } from 'colyseus';
export interface ColyseusServerInstance {
    httpServer: http.Server;
    gameServer: Server;
    port: number;
    close: () => Promise<void>;
}
export declare function createColyseusServer(customPort?: number): ColyseusServerInstance;
export declare function startColyseusServer(customPort?: number): Promise<ColyseusServerInstance>;
