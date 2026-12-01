export declare class AuditRepository {
    private ensurePersistenceReady;
    log(data: {
        user_id?: string;
        action: string;
        ip_address?: string;
        user_agent?: string;
        metadata?: any;
    }): Promise<void>;
}
export declare const auditRepository: AuditRepository;
