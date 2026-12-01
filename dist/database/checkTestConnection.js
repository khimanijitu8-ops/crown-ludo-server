"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const dotenv_1 = __importDefault(require("dotenv"));
const pg_1 = require("pg");
const testDatabaseSafeguard_1 = require("./testDatabaseSafeguard");
// Check Desktop candidate paths and sync if changed
const testEnvPath = path_1.default.resolve(__dirname, '../../.env.test');
const desktopCandidatePaths = [
    path_1.default.resolve(process.env.USERPROFILE || 'C:\\Users\\JEET', 'OneDrive\\Desktop\\crown_ludo_test.env'),
    path_1.default.resolve(process.env.USERPROFILE || 'C:\\Users\\JEET', 'OneDrive\\Desktop\\.env.test'),
    path_1.default.resolve(process.env.USERPROFILE || 'C:\\Users\\JEET', 'OneDrive\\Desktop\\.env'),
];
for (const dPath of desktopCandidatePaths) {
    if (fs_1.default.existsSync(dPath)) {
        const content = fs_1.default.readFileSync(dPath, 'utf8');
        if (!content.includes('[YOUR_TEST_DB_PASSWORD]') && content.includes('TEST_DATABASE_URL=')) {
            fs_1.default.writeFileSync(testEnvPath, content, 'utf8');
            console.log(`📥 Synced updated configuration from Desktop: ${path_1.default.basename(dPath)}`);
            break;
        }
    }
}
if (fs_1.default.existsSync(testEnvPath)) {
    dotenv_1.default.config({ path: testEnvPath, override: true });
}
const rawUrl = process.env.TEST_DATABASE_URL;
const validation = (0, testDatabaseSafeguard_1.validateTestDatabaseUrl)(rawUrl);
if (!validation.isValid) {
    console.log(`❌ Validation error: ${validation.error}`);
    process.exit(1);
}
console.log(`🔍 Testing connection to: ${validation.sanitizedHost}`);
const pool = new pg_1.Pool({
    connectionString: rawUrl,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
});
pool.query('SELECT current_database(), current_user, version()')
    .then((res) => {
    console.log(`✅ SUCCESS! Authenticated to PostgreSQL.`);
    console.log(`   Database: ${res.rows[0].current_database}`);
    console.log(`   User:     ${res.rows[0].current_user}`);
    console.log(`   Version:  ${res.rows[0].version.split(' on ')[0]}`);
    pool.end();
    process.exit(0);
})
    .catch((err) => {
    console.log(`❌ Connection attempt failed: ${err.message}`);
    pool.end();
    process.exit(1);
});
