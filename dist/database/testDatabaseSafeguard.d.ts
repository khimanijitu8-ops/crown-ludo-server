/**
 * 👑 CROWN LUDO 3D — TEST DATABASE ISOLATION SAFEGUARD
 * Strict protection layer ensuring tests can NEVER connect to or mutate
 * the protected production Supabase instance (odntlfacbdqkznbxmcty),
 * and positively verifying targeting of the approved test project (bkxnlhwcqotmasgvxskz).
 */
export declare const PROTECTED_PRODUCTION_PROJECT_REF = "odntlfacbdqkznbxmcty";
export declare const PROTECTED_PRODUCTION_RENDER_HOST = "crown-ludo-server.onrender.com";
export declare const APPROVED_TEST_PROJECT_REF = "bkxnlhwcqotmasgvxskz";
export interface TestDatabaseValidationResult {
    isValid: boolean;
    sanitizedHost?: string;
    isApprovedTestProject?: boolean;
    error?: string;
}
export declare function validateTestDatabaseUrl(rawUrl?: string): TestDatabaseValidationResult;
