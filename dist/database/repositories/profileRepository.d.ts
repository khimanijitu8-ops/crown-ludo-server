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
export declare class ProfileRepository {
    private ensurePersistenceReady;
    getByUserId(userId: string): Promise<PlayerProfileEntity | null>;
    /**
     * Idempotent Profile Creation.
     * STRICT: Initial financial values are hardcoded server constants.
     * If a profile already exists for user_id, it is NOT overwritten.
     */
    createProfile(data: CreateProfileDTO): Promise<PlayerProfileEntity>;
    /**
     * Updates non-financial player profile metadata.
     * STRICT GUARANTEE: Never modifies or resets coins, xp, or level.
     */
    updateMetadata(userId: string, data: UpdateMetadataDTO): Promise<PlayerProfileEntity>;
    /**
     * Authoritative balance addition with strict input validation.
     * Rejects negative, NaN, non-integer, or zero amounts.
     */
    addCoins(userId: string, amount: number): Promise<number>;
    /**
     * Authoritative XP and Level Progression with strict validation.
     */
    addXPAndLevel(userId: string, xpGained: number, targetLevel?: number): Promise<{
        xp: number;
        level: number;
    }>;
    /**
     * @deprecated Retained strictly for backwards-compatibility during migration.
     * Delegates to createProfile or updateMetadata safely without wiping balances.
     */
    upsert(data: CreateProfileDTO): Promise<PlayerProfileEntity>;
}
export declare const profileRepository: ProfileRepository;
