export interface ValidationResult {
    valid: boolean;
    error?: string;
}
export declare class ActionValidator {
    private static processedActionIds;
    private static readonly MAX_ACTIONS_TRACKED;
    /**
     * Validates message structure and ensures it is a non-null object.
     */
    static validatePayload(payload: any): ValidationResult;
    /**
     * Validates that client cannot inject dice values over network messages.
     */
    static validateDicePayload(payload: any): ValidationResult;
    /**
     * Validates action idempotency by rejecting duplicate actionIds.
     */
    static validateActionId(sessionId: string, actionId?: string): ValidationResult;
    /**
     * Cleans up action tracking when a session leaves.
     */
    static clearSession(sessionId: string): void;
}
