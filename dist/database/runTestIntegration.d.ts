/**
 * 👑 CROWN LUDO 3D — ISOLATED POSTGRESQL INTEGRATION RUNNER
 * Executes migrations, repository CRUD, restart persistence, failure recovery,
 * and F-04 concurrency tests exclusively against the verified test database (bkxnlhwcqotmasgvxskz).
 */
export declare function runIsolatedPostgresVerification(): Promise<{
    success: boolean;
    reason?: string;
}>;
