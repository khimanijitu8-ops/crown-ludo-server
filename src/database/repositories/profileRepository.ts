import { db } from '../db';
import { config } from '../../config';

export interface PlayerProfileEntity {
  user_id: string;
  display_name: string;
  avatar_id: string;
  avatar_emoji: string;
  level: number;
  xp: number;
  coins: number;
  country_code: string;
  created_at: Date;
  updated_at: Date;
}

/**
 * STRICT SECURITY INVARIANT (SEC-01 v3.1):
 * CreateProfileDTO accepts ONLY non-financial identity metadata.
 * initial_coins, initial_xp, and initial_level are completely removed.
 */
export interface CreateProfileDTO {
  user_id: string;
  display_name: string;
  avatar_id?: string;
  avatar_emoji?: string;
  country_code?: string;
}

export interface UpdateMetadataDTO {
  display_name?: string;
  avatar_id?: string;
  avatar_emoji?: string;
  country_code?: string;
}

// Authoritative Server Initialization Constants (Controlled strictly by server)
const SERVER_INITIAL_COINS = 1000;
const SERVER_INITIAL_LEVEL = 1;
const SERVER_INITIAL_XP = 0;

export class ProfileRepository {
  private ensurePersistenceReady(): void {
    if (config.isProduction && db.getIsFallback()) {
      throw new Error('DATABASE_UNAVAILABLE: Cannot perform profile repository operations in production with in-memory fallback.');
    }
  }

  public async getByUserId(userId: string): Promise<PlayerProfileEntity | null> {
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      return null;
    }
    this.ensurePersistenceReady();

    if (db.getIsFallback()) {
      return db.memoryProfiles.get(userId.trim()) || null;
    }

    const res = await db.query('SELECT * FROM player_profiles WHERE user_id = $1', [userId.trim()]);
    if (!res.rows[0]) return null;
    return {
      ...res.rows[0],
      coins: Number(res.rows[0].coins),
      xp: Number(res.rows[0].xp),
      level: Number(res.rows[0].level),
    };
  }

  /**
   * Idempotent Profile Creation.
   * STRICT: Initial financial values are hardcoded server constants.
   * If a profile already exists for user_id, it is NOT overwritten.
   */
  public async createProfile(data: CreateProfileDTO): Promise<PlayerProfileEntity> {
    if (!data.user_id || typeof data.user_id !== 'string' || data.user_id.trim() === '') {
      throw new Error('INVALID_INPUT: user_id is required');
    }
    this.ensurePersistenceReady();

    const cleanUserId = data.user_id.trim();
    const profile: PlayerProfileEntity = {
      user_id: cleanUserId,
      display_name: (data.display_name || 'Player').trim().slice(0, 48),
      avatar_id: (data.avatar_id || 'avatar_1').slice(0, 32),
      avatar_emoji: (data.avatar_emoji || '👑').slice(0, 8),
      level: SERVER_INITIAL_LEVEL,
      xp: SERVER_INITIAL_XP,
      coins: SERVER_INITIAL_COINS,
      country_code: (data.country_code || 'IN').slice(0, 4),
      created_at: new Date(),
      updated_at: new Date(),
    };

    if (db.getIsFallback()) {
      const existing = db.memoryProfiles.get(cleanUserId);
      if (existing) {
        return existing; // Idempotent: return existing untouched
      }
      db.memoryProfiles.set(cleanUserId, profile);
      return profile;
    }

    const res = await db.query(
      `INSERT INTO player_profiles (user_id, display_name, avatar_id, avatar_emoji, level, xp, coins, country_code, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING *`,
      [
        profile.user_id,
        profile.display_name,
        profile.avatar_id,
        profile.avatar_emoji,
        profile.level,
        profile.xp,
        profile.coins,
        profile.country_code,
        profile.created_at,
        profile.updated_at,
      ]
    );

    if (res.rows[0]) {
      return {
        ...res.rows[0],
        coins: Number(res.rows[0].coins),
        xp: Number(res.rows[0].xp),
        level: Number(res.rows[0].level),
      };
    }

    return (await this.getByUserId(cleanUserId))!;
  }

  /**
   * Updates non-financial player profile metadata.
   * STRICT GUARANTEE: Never modifies or resets coins, xp, or level.
   */
  public async updateMetadata(userId: string, data: UpdateMetadataDTO): Promise<PlayerProfileEntity> {
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      throw new Error('INVALID_INPUT: user_id is required');
    }
    this.ensurePersistenceReady();
    const cleanUserId = userId.trim();

    if (db.getIsFallback()) {
      let existing = db.memoryProfiles.get(cleanUserId);
      if (!existing) {
        existing = await this.createProfile({
          user_id: cleanUserId,
          display_name: data.display_name || 'Player',
        });
      }
      if (data.display_name !== undefined) existing.display_name = data.display_name.trim().slice(0, 48);
      if (data.avatar_id !== undefined) existing.avatar_id = data.avatar_id.slice(0, 32);
      if (data.avatar_emoji !== undefined) existing.avatar_emoji = data.avatar_emoji.slice(0, 8);
      if (data.country_code !== undefined) existing.country_code = data.country_code.slice(0, 4);
      existing.updated_at = new Date();
      // coins, xp, and level remain untouched
      return existing;
    }

    const res = await db.query(
      `UPDATE player_profiles
       SET display_name = COALESCE($1, display_name),
           avatar_id = COALESCE($2, avatar_id),
           avatar_emoji = COALESCE($3, avatar_emoji),
           country_code = COALESCE($4, country_code),
           updated_at = NOW()
       WHERE user_id = $5
       RETURNING *`,
      [
        data.display_name?.trim() ? data.display_name.trim().slice(0, 48) : null,
        data.avatar_id ? data.avatar_id.slice(0, 32) : null,
        data.avatar_emoji ? data.avatar_emoji.slice(0, 8) : null,
        data.country_code ? data.country_code.slice(0, 4) : null,
        cleanUserId,
      ]
    );

    if (!res.rows[0]) {
      return this.createProfile({
        user_id: cleanUserId,
        display_name: data.display_name || 'Player',
        avatar_id: data.avatar_id,
        avatar_emoji: data.avatar_emoji,
      });
    }

    return {
      ...res.rows[0],
      coins: Number(res.rows[0].coins),
      xp: Number(res.rows[0].xp),
      level: Number(res.rows[0].level),
    };
  }

  /**
   * Authoritative balance addition with strict input validation.
   * Rejects negative, NaN, non-integer, or zero amounts.
   */
  public async addCoins(userId: string, amount: number): Promise<number> {
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      throw new Error('INVALID_USER_ID');
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount) || amount === 0) {
      throw new Error('INVALID_COIN_AMOUNT: Amount must be a non-zero integer');
    }
    this.ensurePersistenceReady();
    const cleanUserId = userId.trim();

    if (db.getIsFallback()) {
      const profile = db.memoryProfiles.get(cleanUserId);
      if (profile) {
        if (amount < 0 && profile.coins + amount < 0) {
          throw new Error('INSUFFICIENT_BALANCE: Cannot deduct coins below zero');
        }
        profile.coins += amount;
        profile.updated_at = new Date();
        return profile.coins;
      }
      return 0;
    }

    const res = await db.query(
      `UPDATE player_profiles 
       SET coins = coins + $1, updated_at = NOW() 
       WHERE user_id = $2 AND (coins + $1 >= 0)
       RETURNING coins`,
      [amount, cleanUserId]
    );

    if (!res.rows[0]) {
      const exists = await this.getByUserId(cleanUserId);
      if (!exists) throw new Error('PLAYER_NOT_FOUND');
      throw new Error('INSUFFICIENT_BALANCE: Cannot deduct coins below zero');
    }

    return Number(res.rows[0].coins);
  }

  /**
   * Authoritative XP and Level Progression with strict validation.
   */
  public async addXPAndLevel(
    userId: string,
    xpGained: number,
    targetLevel?: number
  ): Promise<{ xp: number; level: number }> {
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      throw new Error('INVALID_USER_ID');
    }
    if (typeof xpGained !== 'number' || !Number.isFinite(xpGained) || !Number.isInteger(xpGained) || xpGained < 0) {
      throw new Error('INVALID_XP_AMOUNT: xpGained must be a non-negative integer');
    }
    if (targetLevel !== undefined && (!Number.isInteger(targetLevel) || targetLevel < 1)) {
      throw new Error('INVALID_LEVEL: targetLevel must be an integer >= 1');
    }
    this.ensurePersistenceReady();
    const cleanUserId = userId.trim();

    if (db.getIsFallback()) {
      const profile = db.memoryProfiles.get(cleanUserId);
      if (!profile) throw new Error('PLAYER_NOT_FOUND');
      profile.xp += xpGained;
      if (targetLevel !== undefined && targetLevel > profile.level) {
        profile.level = targetLevel;
      }
      profile.updated_at = new Date();
      return { xp: profile.xp, level: profile.level };
    }

    const res = await db.query(
      `UPDATE player_profiles
       SET xp = xp + $1,
           level = CASE WHEN $2::int IS NOT NULL AND $2::int > level THEN $2::int ELSE level END,
           updated_at = NOW()
       WHERE user_id = $3
       RETURNING xp, level`,
      [xpGained, targetLevel || null, cleanUserId]
    );

    if (!res.rows[0]) throw new Error('PLAYER_NOT_FOUND');
    return { xp: Number(res.rows[0].xp), level: Number(res.rows[0].level) };
  }

  /**
   * @deprecated Retained strictly for backwards-compatibility during migration.
   * Delegates to createProfile or updateMetadata safely without wiping balances.
   */
  public async upsert(data: CreateProfileDTO): Promise<PlayerProfileEntity> {
    const existing = await this.getByUserId(data.user_id);
    if (!existing) {
      return this.createProfile(data);
    }
    return this.updateMetadata(data.user_id, {
      display_name: data.display_name,
      avatar_id: data.avatar_id,
      avatar_emoji: data.avatar_emoji,
      country_code: data.country_code,
    });
  }
}

export const profileRepository = new ProfileRepository();
