import { Pool, PoolClient, QueryResult } from 'pg';
import { config } from '../config';

export interface DatabaseHealth {
  connected: boolean;
  type: 'postgres' | 'in-memory-fallback';
  latencyMs?: number;
  error?: string;
  activePoolClients?: number;
  idlePoolClients?: number;
  waitingPoolClients?: number;
}

class DatabaseManager {
  private pool: Pool | null = null;
  private isConnected: boolean = false;
  private isFallback: boolean = false;

  // In-Memory Fallback Tables for 100% zero-dependency local development and unit tests
  public memoryUsers = new Map<string, any>();
  public memoryProfiles = new Map<string, any>();
  public memorySessions = new Map<string, any>();
  public memoryRooms = new Map<string, any>();
  public memoryMatches = new Map<string, any>();
  public memoryMatchPlayers = new Map<string, any>();
  public memoryMatchResults = new Map<string, any>();
  public memoryStats = new Map<string, any>();
  public memoryAuditLogs: any[] = [];

  constructor() {
    if (config.databaseUrl) {
      try {
        this.pool = new Pool({
          connectionString: config.databaseUrl,
          ssl: (config.isProduction || Boolean(config.databaseUrl && (config.databaseUrl.includes('supabase') || config.databaseUrl.includes('pooler')))) ? { rejectUnauthorized: false } : undefined,
          max: 10, // Safe pool cap for Render + Supabase free tier connection budgets
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        });

        this.pool.on('error', (err) => {
          console.error('[DatabaseManager] Unexpected error on idle client:', err);
        });
      } catch (err) {
        console.warn('[DatabaseManager] Failed to initialize PostgreSQL pool. Using in-memory fallback.');
        this.isFallback = true;
      }
    } else {
      this.isFallback = true;
      if (config.isProduction) {
        console.error('🚨 [DatabaseManager] CRITICAL: DATABASE_URL is not set in production! In-memory fallback is volatile.');
      }
    }
  }

  public async init(): Promise<void> {
    if (this.pool && !this.isFallback) {
      try {
        const client = await this.pool.connect();
        await client.query('SELECT 1');
        client.release();
        this.isConnected = true;
        if (config.logEnabled) {
          console.log('✅ [DatabaseManager] Connected to PostgreSQL successfully.');
        }
      } catch (err: any) {
        console.warn(`⚠️ [DatabaseManager] PostgreSQL connection failed (${err.message}). Using resilient in-memory store.`);
        this.isConnected = false;
        this.isFallback = true;
      }
    } else {
      this.isFallback = true;
      if (config.logEnabled) {
        console.log('ℹ️ [DatabaseManager] Running with resilient in-memory database adapter (zero external dependencies).');
      }
    }
  }

  public async query(text: string, params?: any[]): Promise<QueryResult<any> | { rows: any[]; rowCount: number }> {
    if (this.pool && !this.isFallback && this.isConnected) {
      return this.pool.query(text, params);
    }

    if (config.isProduction) {
      throw new Error('DATABASE_UNAVAILABLE: Cannot execute database queries in production with volatile in-memory fallback.');
    }

    // Return empty mock result if falling back in non-production
    return { rows: [], rowCount: 0 };
  }

  public async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool || this.isFallback || !this.isConnected) {
      if (config.isProduction) {
        throw new Error('DATABASE_UNAVAILABLE: Cannot execute transaction in production without PostgreSQL connection.');
      }
      // In dev fallback, execute mock transaction
      const mockClient: any = {
        query: async (t: string, p?: any[]) => ({ rows: [], rowCount: 0 }),
        release: () => {},
      };
      return callback(mockClient);
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  public getPool(): Pool | null {
    return this.pool;
  }

  public getIsFallback(): boolean {
    return this.isFallback;
  }

  public isFallbackActive(): boolean {
    return this.isFallback;
  }

  public isPostgresConnected(): boolean {
    return this.isConnected && !this.isFallback;
  }

  public async checkHealth(): Promise<DatabaseHealth> {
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
      } catch (err: any) {
        return {
          connected: false,
          type: 'postgres',
          error: err.message,
        };
      }
    }

    // In production, fallback must NOT report healthy
    if (config.isProduction) {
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

  public async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.isConnected = false;
    }
  }
}

export const db = new DatabaseManager();
