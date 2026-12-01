"use strict";
/**
 * 👑 CROWN LUDO 3D — MULTI-LAYER DEFENSIVE RATE LIMITER & PROXY TRUST MODULE
 * ==============================================================================
 * Task 13.3.2.2 Phase E: Five-Layer Defensive Rate Limiting & Right-Most Untrusted
 * Proxy Traversal. Eliminates IP spoofing and DoS flood attacks.
 * ==============================================================================
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.defensiveRateLimiter = exports.DefensiveRateLimiter = void 0;
class DefensiveRateLimiter {
    constructor() {
        // Layer 1: IP Admission Buckets (B=10, R=2/s)
        this.ipBuckets = new Map();
        // Layer 2: Seat Reconnect Buckets (B=3, R=1/3s)
        this.seatBuckets = new Map();
        // Layer 3: Failed Auth / Token Escalation
        this.failedAuthMap = new Map();
        // Layer 4: Socket Displacement Cooldown (5,000ms per Room+Seat)
        this.displacementMap = new Map();
        this.sweepTimer = null;
        this.MAX_REGISTRY_ENTRIES = 20000;
        this.sweepTimer = setInterval(() => {
            this.sweepIdleEntries();
        }, 60000);
        if (typeof this.sweepTimer.unref === 'function') {
            this.sweepTimer.unref();
        }
    }
    static getInstance() {
        if (!DefensiveRateLimiter.instance) {
            DefensiveRateLimiter.instance = new DefensiveRateLimiter();
        }
        return DefensiveRateLimiter.instance;
    }
    /**
     * Normalizes an IP address, aggregating IPv6 addresses into /64 subnets.
     */
    normalizeIp(ip) {
        const trimmed = ip.trim();
        if (!trimmed)
            return '127.0.0.1';
        // IPv4-mapped IPv6 (::ffff:192.0.2.128)
        if (trimmed.startsWith('::ffff:')) {
            return trimmed.substring(7);
        }
        // IPv6 subnet grouping (/64)
        if (trimmed.includes(':')) {
            const parts = trimmed.split(':');
            if (parts.length >= 4) {
                return `${parts.slice(0, 4).join(':')}::/64`;
            }
        }
        return trimmed;
    }
    /**
     * Resolves the verified client IP via right-most untrusted traversal.
     */
    resolveClientIp(req) {
        const peerIp = req.socket.remoteAddress || '127.0.0.1';
        const trustedConfig = process.env.TRUSTED_PROXY_IPS;
        if (!trustedConfig) {
            // Direct connection / untrusted environment: ignore headers completely
            return this.normalizeIp(peerIp);
        }
        const trustedProxies = new Set(trustedConfig.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
        const rawForwarded = req.headers['x-forwarded-for'];
        if (!rawForwarded || typeof rawForwarded !== 'string') {
            return this.normalizeIp(peerIp);
        }
        const chain = rawForwarded.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        if (chain.length === 0) {
            return this.normalizeIp(peerIp);
        }
        // Right-most untrusted traversal: walk from right (most recent proxy) to left
        for (let i = chain.length - 1; i >= 0; i--) {
            const candidate = chain[i];
            if (!trustedProxies.has(candidate)) {
                return this.normalizeIp(candidate);
            }
        }
        // If all are trusted, fall back to peer IP
        return this.normalizeIp(peerIp);
    }
    /**
     * Layer 1: Evaluates pre-auth IP admission bucket (B=10, R=2/s).
     * Enforced before reading or parsing payload/playerId.
     */
    checkIpAdmission(ip) {
        const normalized = this.normalizeIp(ip);
        // Check Layer 3 Ban
        if (this.isIpBanned(normalized)) {
            return false;
        }
        let bucket = this.ipBuckets.get(normalized);
        const now = Date.now();
        if (!bucket) {
            this.ensureCapacity(this.ipBuckets);
            bucket = {
                tokens: 10,
                lastRefill: now,
                capacity: 10,
                refillRate: 2 / 1000, // 2 tokens per sec
            };
            this.ipBuckets.set(normalized, bucket);
        }
        else {
            const elapsed = Math.max(0, now - bucket.lastRefill);
            bucket.tokens = Math.min(bucket.capacity, bucket.tokens + elapsed * bucket.refillRate);
            bucket.lastRefill = now;
        }
        if (bucket.tokens >= 1) {
            bucket.tokens -= 1;
            return true;
        }
        return false;
    }
    /**
     * Layer 2: Evaluates seat reconnect throttling (B=3, R=1/3s).
     */
    checkSeatReconnect(ip, roomId, seatId) {
        const normalized = this.normalizeIp(ip);
        const key = `${normalized}:${roomId}:${seatId}`;
        const now = Date.now();
        let bucket = this.seatBuckets.get(key);
        if (!bucket) {
            this.ensureCapacity(this.seatBuckets);
            bucket = {
                tokens: 3,
                lastRefill: now,
                capacity: 3,
                refillRate: 1 / 3000, // 1 token per 3 seconds
            };
            this.seatBuckets.set(key, bucket);
        }
        else {
            const elapsed = Math.max(0, now - bucket.lastRefill);
            bucket.tokens = Math.min(bucket.capacity, bucket.tokens + elapsed * bucket.refillRate);
            bucket.lastRefill = now;
        }
        if (bucket.tokens >= 1) {
            bucket.tokens -= 1;
            return true;
        }
        return false;
    }
    /**
     * Layer 3: Records failed auth / token guess attempt. Escalates to 15-minute temporary ban after 5 failures in 60s.
     */
    recordAuthFailure(ip) {
        const normalized = this.normalizeIp(ip);
        const now = Date.now();
        let record = this.failedAuthMap.get(normalized);
        if (!record || now - record.firstFailedAt > 60000) {
            this.ensureCapacity(this.failedAuthMap);
            record = { count: 1, firstFailedAt: now };
            this.failedAuthMap.set(normalized, record);
        }
        else {
            record.count += 1;
            if (record.count >= 5) {
                // Ban for 15 minutes
                record.bannedUntil = now + 15 * 60 * 1000;
            }
        }
    }
    isIpBanned(ip) {
        const normalized = this.normalizeIp(ip);
        const record = this.failedAuthMap.get(normalized);
        if (!record || !record.bannedUntil)
            return false;
        if (Date.now() < record.bannedUntil) {
            return true;
        }
        // Ban expired
        this.failedAuthMap.delete(normalized);
        return false;
    }
    /**
     * Layer 4: Enforces 5,000ms minimum cooldown between socket swaps for the same seat.
     */
    checkDisplacementCooldown(roomId, seatId) {
        const key = `${roomId}:${seatId}`;
        const now = Date.now();
        const lastDisplacement = this.displacementMap.get(key) || 0;
        if (now - lastDisplacement < 5000) {
            return false; // Displacement too fast
        }
        this.ensureCapacity(this.displacementMap);
        this.displacementMap.set(key, now);
        return true;
    }
    ensureCapacity(map) {
        if (map.size >= this.MAX_REGISTRY_ENTRIES) {
            // Emergency prune: drop oldest 20%
            const keysToDrop = Array.from(map.keys()).slice(0, Math.floor(this.MAX_REGISTRY_ENTRIES * 0.2));
            for (const k of keysToDrop) {
                map.delete(k);
            }
        }
    }
    sweepIdleEntries() {
        const now = Date.now();
        // Sweep IP buckets idle > 60s
        for (const [ip, b] of this.ipBuckets.entries()) {
            if (now - b.lastRefill > 60000 && b.tokens >= b.capacity) {
                this.ipBuckets.delete(ip);
            }
        }
        // Sweep Seat buckets idle > 60s
        for (const [k, b] of this.seatBuckets.entries()) {
            if (now - b.lastRefill > 60000 && b.tokens >= b.capacity) {
                this.seatBuckets.delete(k);
            }
        }
        // Sweep expired auth bans
        for (const [ip, rec] of this.failedAuthMap.entries()) {
            if (rec.bannedUntil && now >= rec.bannedUntil) {
                this.failedAuthMap.delete(ip);
            }
            else if (!rec.bannedUntil && now - rec.firstFailedAt > 60000) {
                this.failedAuthMap.delete(ip);
            }
        }
        // Sweep displacement timestamps > 60s
        for (const [k, ts] of this.displacementMap.entries()) {
            if (now - ts > 60000) {
                this.displacementMap.delete(k);
            }
        }
    }
    destroy() {
        if (this.sweepTimer) {
            clearInterval(this.sweepTimer);
            this.sweepTimer = null;
        }
        this.ipBuckets.clear();
        this.seatBuckets.clear();
        this.failedAuthMap.clear();
        this.displacementMap.clear();
    }
}
exports.DefensiveRateLimiter = DefensiveRateLimiter;
exports.defensiveRateLimiter = DefensiveRateLimiter.getInstance();
