"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
const path_1 = __importDefault(require("path"));
// Load .env from server directory or project root
dotenv_1.default.config({ path: path_1.default.resolve(__dirname, '../../.env') });
dotenv_1.default.config();
const nodeEnv = (process.env.NODE_ENV || 'development');
const isProd = nodeEnv === 'production';
// Strict security rule: Production requires explicit, high-entropy secrets
const defaultDevSecret = 'dev_jwt_secret_royal_ludo_3d_insecure_only_for_local_testing_12345';
const defaultRefreshSecret = 'dev_refresh_secret_royal_ludo_3d_insecure_local_testing_67890';
const defaultAdminKey = 'rl_admin_default_sec_token_987654';
// Minimum entropy threshold for production secrets (32 characters / 256 bits)
const MIN_SECRET_LENGTH = 32;
function validateAndResolveSecret(name, value, fallbackDev, isProduction) {
    if (isProduction) {
        if (!value || typeof value !== 'string' || value.trim() === '') {
            throw new Error(`FATAL_SECURITY_CONFIG_ERROR: Mandatory production environment variable ${name} is missing.`);
        }
        const trimmed = value.trim();
        if (trimmed.length < MIN_SECRET_LENGTH) {
            throw new Error(`FATAL_SECURITY_CONFIG_ERROR: Production ${name} must be at least ${MIN_SECRET_LENGTH} characters long.`);
        }
        if (trimmed === fallbackDev ||
            trimmed === defaultDevSecret ||
            trimmed === defaultRefreshSecret ||
            trimmed === defaultAdminKey ||
            trimmed.toLowerCase().includes('insecure') ||
            trimmed.toLowerCase().includes('dev_')) {
            throw new Error(`FATAL_SECURITY_CONFIG_ERROR: Production ${name} cannot use insecure development placeholders.`);
        }
        return trimmed;
    }
    return value && value.trim() !== '' ? value.trim() : fallbackDev;
}
const resolvedJwtSecret = validateAndResolveSecret('JWT_SECRET', process.env.SUPABASE_JWT_SECRET || process.env.AUTH_JWT_SECRET || process.env.JWT_SECRET, defaultDevSecret, isProd);
const resolvedRefreshSecret = validateAndResolveSecret('JWT_REFRESH_SECRET', process.env.JWT_REFRESH_SECRET, defaultRefreshSecret, isProd);
const resolvedAdminKey = validateAndResolveSecret('ADMIN_API_KEY', process.env.ADMIN_API_KEY, defaultAdminKey, isProd);
const rawOrigins = process.env.ALLOWED_ORIGINS || '';
const defaultAllowedOrigins = [
    'http://localhost:3000',
    'http://localhost:8081',
    'http://localhost:19006',
    'https://crown-ludo-server.onrender.com',
    'http://crown-ludo-server.onrender.com',
    'https://royal-ludo-server.onrender.com',
    'https://royalludo.com',
];
exports.config = {
    env: nodeEnv,
    isProduction: isProd,
    port: parseInt(process.env.PORT || '8080', 10),
    jwtSecret: resolvedJwtSecret,
    jwtRefreshSecret: resolvedRefreshSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '2h',
    jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
    authRequired: process.env.AUTH_REQUIRED === 'true' || isProd,
    databaseUrl: process.env.DATABASE_URL || undefined,
    redisUrl: process.env.REDIS_URL || undefined,
    allowedOrigins: rawOrigins
        ? rawOrigins.split(',').map((o) => o.trim()).filter(Boolean)
        : defaultAllowedOrigins,
    maxRooms: parseInt(process.env.MAX_ROOMS || '200', 10),
    maxConnectionsPerIp: parseInt(process.env.MAX_CONNECTIONS_PER_IP || '30', 10),
    heartbeatIntervalMs: parseInt(process.env.HEARTBEAT_INTERVAL_MS || '15000', 10),
    turnTimeoutMs: parseInt(process.env.TURN_TIMEOUT_MS || '15000', 10),
    gracePeriodMs: parseInt(process.env.GRACE_PERIOD_MS || '30000', 10),
    cleanupSweepIntervalMs: parseInt(process.env.CLEANUP_SWEEP_MS || '300000', 10),
    idleAuthTimeoutMs: parseInt(process.env.IDLE_AUTH_TIMEOUT_MS || '120000', 10),
    logEnabled: process.env.LOG_ENABLED !== 'false',
    adminApiKey: resolvedAdminKey,
    dbPoolMax: parseInt(process.env.DB_POOL_MAX || '10', 10),
    dbIdleTimeoutMs: parseInt(process.env.DB_IDLE_TIMEOUT_MS || '30000', 10),
    dbConnectionTimeoutMs: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS || '5000', 10),
};
