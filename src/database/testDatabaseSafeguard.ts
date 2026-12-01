/**
 * 👑 CROWN LUDO 3D — TEST DATABASE ISOLATION SAFEGUARD
 * Strict protection layer ensuring tests can NEVER connect to or mutate
 * the protected production Supabase instance (odntlfacbdqkznbxmcty),
 * and positively verifying targeting of the approved test project (bkxnlhwcqotmasgvxskz).
 */

export const PROTECTED_PRODUCTION_PROJECT_REF = 'odntlfacbdqkznbxmcty';
export const PROTECTED_PRODUCTION_RENDER_HOST = 'crown-ludo-server.onrender.com';
export const APPROVED_TEST_PROJECT_REF = 'bkxnlhwcqotmasgvxskz';

export interface TestDatabaseValidationResult {
  isValid: boolean;
  sanitizedHost?: string;
  isApprovedTestProject?: boolean;
  error?: string;
}

export function validateTestDatabaseUrl(rawUrl?: string): TestDatabaseValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return {
      isValid: false,
      error: 'NO_TEST_DATABASE_URL: The TEST_DATABASE_URL environment variable is unset or empty.',
    };
  }

  const trimmed = rawUrl.trim();

  // 1. Strict anti-production check
  if (trimmed.toLowerCase().includes(PROTECTED_PRODUCTION_PROJECT_REF.toLowerCase())) {
    return {
      isValid: false,
      error: `CRITICAL_SECURITY_VIOLATION: TEST_DATABASE_URL contains the protected production project reference (${PROTECTED_PRODUCTION_PROJECT_REF}). Access is strictly prohibited!`,
    };
  }

  if (trimmed.toLowerCase().includes(PROTECTED_PRODUCTION_RENDER_HOST.toLowerCase())) {
    return {
      isValid: false,
      error: `CRITICAL_SECURITY_VIOLATION: TEST_DATABASE_URL targets protected production Render host (${PROTECTED_PRODUCTION_RENDER_HOST}). Access is strictly prohibited!`,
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

    const isApproved = trimmed.toLowerCase().includes(APPROVED_TEST_PROJECT_REF.toLowerCase());

    // Return sanitized host description (never reveals username, password, or auth tokens)
    return {
      isValid: true,
      isApprovedTestProject: isApproved,
      sanitizedHost: `${parsed.protocol}//***:***@${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`,
    };
  } catch (err: any) {
    return {
      isValid: false,
      error: `MALFORMED_DATABASE_URL: Unable to parse URL (${err.message})`,
    };
  }
}
