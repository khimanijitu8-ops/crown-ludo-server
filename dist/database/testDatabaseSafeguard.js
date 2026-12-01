"use strict";
/**
 * 👑 CROWN LUDO 3D — TEST DATABASE ISOLATION SAFEGUARD
 * Strict protection layer ensuring tests can NEVER connect to or mutate
 * the protected production Supabase instance (odntlfacbdqkznbxmcty),
 * and positively verifying targeting of the approved test project (bkxnlhwcqotmasgvxskz).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.APPROVED_TEST_PROJECT_REF = exports.PROTECTED_PRODUCTION_RENDER_HOST = exports.PROTECTED_PRODUCTION_PROJECT_REF = void 0;
exports.validateTestDatabaseUrl = validateTestDatabaseUrl;
exports.PROTECTED_PRODUCTION_PROJECT_REF = 'odntlfacbdqkznbxmcty';
exports.PROTECTED_PRODUCTION_RENDER_HOST = 'crown-ludo-server.onrender.com';
exports.APPROVED_TEST_PROJECT_REF = 'bkxnlhwcqotmasgvxskz';
function validateTestDatabaseUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
        return {
            isValid: false,
            error: 'NO_TEST_DATABASE_URL: The TEST_DATABASE_URL environment variable is unset or empty.',
        };
    }
    const trimmed = rawUrl.trim();
    // 1. Strict anti-production check
    if (trimmed.toLowerCase().includes(exports.PROTECTED_PRODUCTION_PROJECT_REF.toLowerCase())) {
        return {
            isValid: false,
            error: `CRITICAL_SECURITY_VIOLATION: TEST_DATABASE_URL contains the protected production project reference (${exports.PROTECTED_PRODUCTION_PROJECT_REF}). Access is strictly prohibited!`,
        };
    }
    if (trimmed.toLowerCase().includes(exports.PROTECTED_PRODUCTION_RENDER_HOST.toLowerCase())) {
        return {
            isValid: false,
            error: `CRITICAL_SECURITY_VIOLATION: TEST_DATABASE_URL targets protected production Render host (${exports.PROTECTED_PRODUCTION_RENDER_HOST}). Access is strictly prohibited!`,
        };
    }
    // 2. Validate URL structure
    try {
        const parsed = new URL(trimmed);
        if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
            return {
                isValid: false,
                error: `INVALID_PROTOCOL: Expected postgres: or postgresql: protocol, got ${parsed.protocol}`,
            };
        }
        const isApproved = trimmed.toLowerCase().includes(exports.APPROVED_TEST_PROJECT_REF.toLowerCase());
        // Return sanitized host description (never reveals username, password, or auth tokens)
        return {
            isValid: true,
            isApprovedTestProject: isApproved,
            sanitizedHost: `${parsed.protocol}//***:***@${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`,
        };
    }
    catch (err) {
        return {
            isValid: false,
            error: `MALFORMED_DATABASE_URL: Unable to parse URL (${err.message})`,
        };
    }
}
