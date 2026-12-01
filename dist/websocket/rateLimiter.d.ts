/**
 * 👑 CROWN LUDO 3D — MULTI-LAYER DEFENSIVE RATE LIMITER & PROXY TRUST MODULE
 * ==============================================================================
 * Task 13.3.2.2 Phase E: Five-Layer Defensive Rate Limiting & Right-Most Untrusted
 * Proxy Traversal. Eliminates IP spoofing and DoS flood attacks.
 * ==============================================================================
 */
import http from 'http';
export declare class DefensiveRateLimiter {
    private static instance;
    private ipBuckets;
    private seatBuckets;
    private failedAuthMap;
    private displacementMap;
    private sweepTimer;
    private readonly MAX_REGISTRY_ENTRIES;
    private constructor();
    static getInstance(): DefensiveRateLimiter;
    /**
     * Normalizes an IP address, aggregating IPv6 addresses into /64 subnets.
     */
    normalizeIp(ip: string): string;
    /**
     * Resolves the verified client IP via right-most untrusted traversal.
     */
    resolveClientIp(req: http.IncomingMessage): string;
    /**
     * Layer 1: Evaluates pre-auth IP admission bucket (B=10, R=2/s).
     * Enforced before reading or parsing payload/playerId.
     */
    checkIpAdmission(ip: string): boolean;
    /**
     * Layer 2: Evaluates seat reconnect throttling (B=3, R=1/3s).
     */
    checkSeatReconnect(ip: string, roomId: string, seatId: string): boolean;
    /**
     * Layer 3: Records failed auth / token guess attempt. Escalates to 15-minute temporary ban after 5 failures in 60s.
     */
    recordAuthFailure(ip: string): void;
    isIpBanned(ip: string): boolean;
    /**
     * Layer 4: Enforces 5,000ms minimum cooldown between socket swaps for the same seat.
     */
    checkDisplacementCooldown(roomId: string, seatId: string): boolean;
    private ensureCapacity;
    sweepIdleEntries(): void;
    destroy(): void;
}
export declare const defensiveRateLimiter: DefensiveRateLimiter;
