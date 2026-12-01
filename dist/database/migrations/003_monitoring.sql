-- ==============================================================================
-- 👑 CROWN LUDO 3D — MIGRATION 003: OPERATIONAL MONITORING & METRICS
-- ==============================================================================

-- 1. APP CONFIGURATION TABLE
CREATE TABLE IF NOT EXISTS app_config (
    key VARCHAR(64) PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- Seed default configuration
INSERT INTO app_config (key, value, description)
VALUES 
    ('maintenance_mode', '{"enabled": false, "message": "Server under maintenance"}', 'Maintenance mode gate'),
    ('feature_flags', '{"colyseus_multiplayer": true, "bot_matchmaking": true}', 'Runtime feature flags'),
    ('version_policy', '{"min_app_version": "1.0.0", "latest_app_version": "2.0.0"}', 'Client version policy')
ON CONFLICT (key) DO NOTHING;

-- 2. SYSTEM HEALTH METRICS TABLE
CREATE TABLE IF NOT EXISTS system_health_metrics (
    id SERIAL PRIMARY KEY,
    server_id VARCHAR(64) NOT NULL,
    cpu_usage_percent NUMERIC(5, 2),
    memory_used_mb NUMERIC(8, 2),
    active_rooms INT DEFAULT 0,
    total_connections INT DEFAULT 0,
    db_latency_ms NUMERIC(8, 2),
    recorded_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_system_health_recorded_at ON system_health_metrics(recorded_at DESC);

-- 3. SERVER ALERTS TABLE
CREATE TABLE IF NOT EXISTS server_alerts (
    id SERIAL PRIMARY KEY,
    severity VARCHAR(16) NOT NULL, -- INFO, WARNING, CRITICAL
    category VARCHAR(32) NOT NULL,
    message TEXT NOT NULL,
    metadata JSONB,
    resolved BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_server_alerts_severity ON server_alerts(severity);
CREATE INDEX IF NOT EXISTS idx_server_alerts_resolved ON server_alerts(resolved);

-- Enable RLS (Internal Backend Only)
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_health_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE server_alerts ENABLE ROW LEVEL SECURITY;
