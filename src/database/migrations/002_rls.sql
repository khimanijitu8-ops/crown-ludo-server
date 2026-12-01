-- ==============================================================================
-- 👑 CROWN LUDO 3D — MIGRATION 002: ROW LEVEL SECURITY & POLICIES
-- ==============================================================================

-- Enable Row Level Security across all core tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE leaderboards ENABLE ROW LEVEL SECURITY;
ALTER TABLE rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. USERS POLICIES
DROP POLICY IF EXISTS "Users can view own record" ON users;
CREATE POLICY "Users can view own record" ON users
    FOR SELECT USING ((auth.uid())::text = id);

DROP POLICY IF EXISTS "Users can update own record" ON users;
CREATE POLICY "Users can update own record" ON users
    FOR UPDATE USING ((auth.uid())::text = id);

-- 2. PLAYER PROFILES POLICIES
DROP POLICY IF EXISTS "Allow public read of player profiles" ON player_profiles;
DROP POLICY IF EXISTS "Users can view own player profile" ON player_profiles;
CREATE POLICY "Users can view own player profile" ON player_profiles
    FOR SELECT USING ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can update own player profile" ON player_profiles;
CREATE POLICY "Users can update own player profile" ON player_profiles
    FOR UPDATE USING ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can insert own player profile" ON player_profiles;
CREATE POLICY "Users can insert own player profile" ON player_profiles
    FOR INSERT WITH CHECK ((auth.uid())::text = user_id);

-- Sanitized Public Profile View
CREATE OR REPLACE VIEW public_profiles AS
SELECT 
    user_id,
    display_name,
    avatar_id,
    avatar_emoji,
    level
FROM player_profiles;

GRANT SELECT ON public_profiles TO anon, authenticated;

-- 3. PLAYER SESSIONS POLICIES
DROP POLICY IF EXISTS "Users can view own active sessions" ON player_sessions;
CREATE POLICY "Users can view own active sessions" ON player_sessions
    FOR SELECT USING ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can insert own session" ON player_sessions;
CREATE POLICY "Users can insert own session" ON player_sessions
    FOR INSERT WITH CHECK ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can update own session" ON player_sessions;
CREATE POLICY "Users can update own session" ON player_sessions
    FOR UPDATE USING ((auth.uid())::text = user_id);

DROP POLICY IF EXISTS "Users can delete own session" ON player_sessions;
CREATE POLICY "Users can delete own session" ON player_sessions
    FOR DELETE USING ((auth.uid())::text = user_id);

-- 4. GAME ROOMS POLICIES
DROP POLICY IF EXISTS "Allow read of public or host game rooms" ON game_rooms;
CREATE POLICY "Allow read of public or host game rooms" ON game_rooms
    FOR SELECT USING (is_private = false OR host_user_id = (auth.uid())::text);

-- 5. GAME MATCHES & PARTICIPANTS POLICIES
DROP POLICY IF EXISTS "Players can view matches they participated in" ON game_matches;
CREATE POLICY "Players can view matches they participated in" ON game_matches
    FOR SELECT USING (
        id IN (SELECT match_id FROM match_players WHERE user_id = (auth.uid())::text)
    );

DROP POLICY IF EXISTS "Players can view match participants" ON match_players;
CREATE POLICY "Players can view match participants" ON match_players
    FOR SELECT USING (
        match_id IN (SELECT match_id FROM match_players mp_sub WHERE mp_sub.user_id = (auth.uid())::text)
    );

-- 6. MATCH RESULTS POLICIES
DROP POLICY IF EXISTS "Allow public read on completed match results" ON match_results;
CREATE POLICY "Allow public read on completed match results" ON match_results
    FOR SELECT USING (true);

-- 7. PLAYER STATISTICS POLICIES
DROP POLICY IF EXISTS "Allow public read of player statistics" ON player_statistics;
CREATE POLICY "Allow public read of player statistics" ON player_statistics
    FOR SELECT USING (true);

-- 8. LEADERBOARDS POLICIES
DROP POLICY IF EXISTS "Allow public read on leaderboards" ON leaderboards;
CREATE POLICY "Allow public read on leaderboards" ON leaderboards
    FOR SELECT USING (true);

-- 9. REWARDS POLICIES
DROP POLICY IF EXISTS "Users can view own rewards" ON rewards;
CREATE POLICY "Users can view own rewards" ON rewards
    FOR SELECT USING ((auth.uid())::text = user_id);
