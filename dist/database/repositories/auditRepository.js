"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditRepository = exports.AuditRepository = void 0;
const db_1 = require("../db");
const config_1 = require("../../config");
class AuditRepository {
    ensurePersistenceReady() {
        if (config_1.config.isProduction && db_1.db.getIsFallback()) {
            throw new Error('DATABASE_UNAVAILABLE: Cannot perform audit repository operations in production with in-memory fallback.');
        }
    }
    async log(data) {
        this.ensurePersistenceReady();
        if (db_1.db.getIsFallback()) {
            db_1.db.memoryAuditLogs.push({
                ...data,
                id: db_1.db.memoryAuditLogs.length + 1,
                created_at: new Date(),
            });
            return;
        }
        try {
            await db_1.db.query(`INSERT INTO audit_logs (user_id, action, ip_address, user_agent, metadata)
         VALUES ($1, $2, $3, $4, $5)`, [data.user_id || null, data.action, data.ip_address || null, data.user_agent || null, JSON.stringify(data.metadata || {})]);
        }
        catch (err) {
            console.warn('[AuditRepository] Failed to insert audit log:', err.message);
        }
    }
}
exports.AuditRepository = AuditRepository;
exports.auditRepository = new AuditRepository();
