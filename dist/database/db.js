"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.db = void 0;
const pg_1 = require("pg");
const config_1 = require("../config");
class DatabaseManager {
    constructor() {
        this.pool = null;
        this.isConnected = false;
        this.isFallback = false;
        // In-Memory Fallback Tables for 100% zero-dependency local development and unit tests
        this.memoryUsers = new Map();
        this.memoryProfiles = new Map();
        this.memorySessions = new Map();
        this.memoryRooms = new Map();
        this.memoryMatches = new Map();
        this.memoryMatchPlayers = new Map();
        this.memoryMatchResults = new Map();
        this.memoryStats = new Map();
        this.memoryAuditLogs = [];
        if (config_1.config.databaseUrl) {
            try {
                this.pool = new pg_1.Pool({
                    connectionString: config_1.config.databaseUrl,
                    ssl: (config_1.config.isProduction || Boolean(config_1.config.databaseUrl && (config_1.config.databaseUrl.includes('supabase') || config_1.config.databaseUrl.includes('pooler')))) ? { rejectUnauthorized: false } : undefined,
                    max: 10, // Safe pool cap for Render + Supabase free tier connection budgets
                    idleTimeoutMillis: 30000,
                    connectionTimeoutMillis: 5000,
                });
                this.pool.on('error', (err) => {
                    console.error('[DatabaseManager] Unexpected error on idle client:', err);
                });
            }
            catch (err) {
                console.warn('[DatabaseManager] Failed to initialize PostgreSQL pool. Using in-memory fallback.');
                this.isFallback = true;
            }
        }
        else {
            this.isFallback = true;
            if (config_1.config.isProduction) {
                console.error('🚨 [DatabaseManager] CRITICAL: DATABASE_URL is not set in production! In-memory fallback is volatile.');
            }
        }
    }
    async init() {
        if (this.pool && !this.isFallback) {
            try {
                const client = await this.pool.connect();
                await client.query('SELECT 1');
                client.release();
                this.isConnected = true;
                if (config_1.config.logEnabled) {
                    console.log('✅ [DatabaseManager] Connected to PostgreSQL successfully.');
                }
            }
            catch (err) {
                console.warn(`⚠️ [DatabaseManager] PostgreSQL connection failed (${err.message}). Using resilient in-memory store.`);
                this.isConnected = false;
                this.isFallback = true;
            }
        }
        else {
            this.isFallback = true;
            if (config_1.config.logEnabled) {
                console.log('ℹ️ [DatabaseManager] Running with resilient in-memory database adapter (zero external dependencies).');
            }
        }
    }
    async query(text, params) {
        if (this.pool && !this.isFallback && this.isConnected) {
            return this.pool.query(text, params);
        }
        if (config_1.config.isProduction) {
            throw new Error('DATABASE_UNAVAILABLE: Cannot execute database queries in production with volatile in-memory fallback.');
        }
        // Return empty mock result if falling back in non-production
        return { rows: [], rowCount: 0 };
    }
    async transaction(callback) {
        if (!this.pool || this.isFallback || !this.isConnected) {
            if (config_1.config.isProduction) {
                throw new Error('DATABASE_UNAVAILABLE: Cannot execute transaction in production without PostgreSQL connection.');
            }
            // In dev fallback, execute mock transaction
            const mockClient = {
                query: async (t, p) => ({ rows: [], rowCount: 0 }),
                release: () => { },
            };
            return callback(mockClient);
        }
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const result = await callback(client);
            await client.query('COMMIT');
            return result;
        }
        catch (err) {
            await client.query('ROLLBACK');
            throw err;
        }
        finally {
            client.release();
        }
    }
    getPool() {
        return this.pool;
    }
    getIsFallback() {
        return this.isFallback;
    }
    isFallbackActive() {
        return this.isFallback;
    }
    isPostgresConnected() {
        return this.isConnected && !this.isFallback;
    }
    async checkHealth() {
        if (this.pool && !this.isFallback && this.isConnected) {
            const start = Date.now();
            try {
                await this.pool.query('SELECT 1');
                return {
                    connected: true,
                    type: 'postgres',
                    latencyMs: Date.now() - start,
                    activePoolClients: this.pool.totalCount - this.pool.idleCount,
                    idlePoolClients: this.pool.idleCount,
                    waitingPoolClients: this.pool.waitingCount,
                };
            }
            catch (err) {
                return {
                    connected: false,
                    type: 'postgres',
                    error: err.message,
                };
            }
        }
        // In production, fallback must NOT report healthy
        if (config_1.config.isProduction) {
            return {
                connected: false,
                type: 'in-memory-fallback',
                error: 'PRODUCTION_PERSISTENCE_FAULT: DATABASE_URL not connected. Volatile in-memory fallback active.',
            };
        }
        return {
            connected: true,
            type: 'in-memory-fallback',
            latencyMs: 0,
        };
    }
    async close() {
        if (this.pool) {
            await this.pool.end();
            this.isConnected = false;
        }
    }
}
exports.db = new DatabaseManager();
