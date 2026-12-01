-- ==============================================================================
-- 👑 CROWN LUDO 3D — ROLLBACK 004: FINANCIAL PROTECTION (SEC-01) - v3.1
-- Safety Rule: NEVER RESTORES UNRESTRICTED FINANCIAL ACCESS
-- ==============================================================================

BEGIN;

-- 1. Replace trigger with an unconditional fail-closed financial guard
CREATE OR REPLACE FUNCTION public.protect_player_profiles_financial_columns()
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.coins := 1000;
        NEW.xp := 0;
        NEW.level := 1;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.coins IS DISTINCT FROM OLD.coins OR NEW.xp IS DISTINCT FROM OLD.xp OR NEW.level IS DISTINCT FROM OLD.level THEN
            RAISE EXCEPTION 'FINANCIAL_UPDATE_REJECTED: Direct updates prohibited under rollback safety mode.'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 2. Verify column-level privileges remain strictly limited to non-financial fields
REVOKE ALL ON TABLE public.player_profiles FROM PUBLIC, anon;
REVOKE UPDATE, INSERT ON TABLE public.player_profiles FROM authenticated;

GRANT SELECT ON TABLE public.player_profiles TO authenticated;
GRANT INSERT (user_id, display_name, avatar_id, avatar_emoji, country_code) ON public.player_profiles TO authenticated;
GRANT UPDATE (display_name, avatar_id, avatar_emoji, country_code, updated_at) ON public.player_profiles TO authenticated;

-- 3. Synchronize PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
