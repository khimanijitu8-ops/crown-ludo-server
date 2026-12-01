-- ==============================================================================
-- 👑 CROWN LUDO 3D — MIGRATION 004: FINANCIAL PROTECTION (SEC-01) - v3.1
-- Scope: Least-Privilege Column Fencing (INSERT + UPDATE) & Role-Aware Trigger Guard
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. PURGE EXISTING PRIVILEGES (Table & Column Level Across All Roles)
-- ------------------------------------------------------------------------------
REVOKE ALL ON TABLE public.player_profiles FROM PUBLIC, anon, authenticated;

-- Explicitly revoke column-level privileges across all columns to eliminate inherited grants
REVOKE ALL (user_id, display_name, avatar_id, avatar_emoji, level, xp, coins, country_code, created_at, updated_at)
ON TABLE public.player_profiles FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. LEAST-PRIVILEGE COLUMN-LEVEL GRANTS
-- ------------------------------------------------------------------------------
-- SELECT: Authenticated users can read rows permitted by RLS
GRANT SELECT ON TABLE public.player_profiles TO authenticated;

-- INSERT: Authenticated users may ONLY supply non-financial identity metadata
-- coins, xp, level MUST rely on database DEFAULT values
GRANT INSERT (user_id, display_name, avatar_id, avatar_emoji, country_code)
ON TABLE public.player_profiles TO authenticated;

-- UPDATE: Authenticated users may ONLY update non-financial metadata
GRANT UPDATE (display_name, avatar_id, avatar_emoji, country_code, updated_at)
ON TABLE public.player_profiles TO authenticated;

-- Ensure service_role and postgres superuser retain full operational control
GRANT ALL ON TABLE public.player_profiles TO service_role;
GRANT ALL ON TABLE public.player_profiles TO postgres;

-- ------------------------------------------------------------------------------
-- 3. HARDENED TRIGGER (INSERT & UPDATE Semantic Immutability Guard)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_player_profiles_financial_columns()
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_session_user TEXT := SESSION_USER;
    v_jwt_role TEXT;
    v_guc_role TEXT;
    v_is_client BOOLEAN := FALSE;
BEGIN
    -- Read PostgREST JWT claim
    BEGIN
        v_jwt_role := NULLIF(current_setting('request.jwt.claim.role', true), '');
    EXCEPTION WHEN OTHERS THEN
        v_jwt_role := NULL;
    END;

    -- Read current GUC role (set via SET LOCAL ROLE)
    BEGIN
        v_guc_role := NULLIF(current_setting('role', true), '');
    EXCEPTION WHEN OTHERS THEN
        v_guc_role := NULL;
    END;

    -- Multi-factor client detection:
    -- If connection was opened via PostgREST authenticator OR active role is client
    IF v_session_user = 'authenticator'
       OR v_jwt_role IN ('authenticated', 'anon')
       OR v_guc_role IN ('authenticated', 'anon') THEN
        v_is_client := TRUE;
    END IF;

    -- If caller is an untrusted client:
    IF v_is_client THEN
        -- On INSERT: Clients are NEVER authorized to supply non-default financial fields
        IF TG_OP = 'INSERT' THEN
            IF NEW.coins IS DISTINCT FROM 1000 
               OR NEW.xp IS DISTINCT FROM 0 
               OR NEW.level IS DISTINCT FROM 1 THEN
                RAISE EXCEPTION 'UNAUTHORIZED_FINANCIAL_INSERT: Direct client specification of financial values is strictly prohibited.'
                    USING ERRCODE = '42501';
            END IF;
            -- Force exact canonical defaults
            NEW.coins := 1000;
            NEW.xp := 0;
            NEW.level := 1;
            NEW.created_at := NOW();
            NEW.updated_at := NOW();
        END IF;

        -- On UPDATE: Clients are NEVER authorized to modify financial fields or user_id
        IF TG_OP = 'UPDATE' THEN
            IF NEW.coins IS DISTINCT FROM OLD.coins THEN
                RAISE EXCEPTION 'UNAUTHORIZED_FINANCIAL_MUTATION: Direct client updates to coins are prohibited. Match settlements must occur via server.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.xp IS DISTINCT FROM OLD.xp THEN
                RAISE EXCEPTION 'UNAUTHORIZED_FINANCIAL_MUTATION: Direct client updates to xp are prohibited.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.level IS DISTINCT FROM OLD.level THEN
                RAISE EXCEPTION 'UNAUTHORIZED_FINANCIAL_MUTATION: Direct client updates to level are prohibited.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
                RAISE EXCEPTION 'IMMUTABLE_IDENTIFIER: user_id cannot be altered.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                NEW.created_at := OLD.created_at;
            END IF;
            NEW.updated_at := NOW();
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- Secure function ownership and execution permissions
ALTER FUNCTION public.protect_player_profiles_financial_columns() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.protect_player_profiles_financial_columns() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.protect_player_profiles_financial_columns() TO authenticated, anon, service_role;

-- Attach trigger for both INSERT and UPDATE
DROP TRIGGER IF EXISTS trg_protect_player_profiles_financial ON public.player_profiles;
CREATE TRIGGER trg_protect_player_profiles_financial
    BEFORE INSERT OR UPDATE ON public.player_profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_player_profiles_financial_columns();

-- ------------------------------------------------------------------------------
-- 4. HARDEN ROW-LEVEL SECURITY POLICIES
-- ------------------------------------------------------------------------------
ALTER TABLE public.player_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own player profile" ON public.player_profiles;
CREATE POLICY "Users can view own player profile" ON public.player_profiles
    FOR SELECT TO authenticated
    USING ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can insert own player profile" ON public.player_profiles;
CREATE POLICY "Users can insert own player profile" ON public.player_profiles
    FOR INSERT TO authenticated
    WITH CHECK ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can update own player profile" ON public.player_profiles;
CREATE POLICY "Users can update own player profile" ON public.player_profiles
    FOR UPDATE TO authenticated
    USING ((auth.uid())::text = user_id)
    WITH CHECK ((auth.uid())::text = user_id);

-- Synchronize PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
