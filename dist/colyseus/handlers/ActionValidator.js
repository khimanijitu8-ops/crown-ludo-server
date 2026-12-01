"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ActionValidator = void 0;
class ActionValidator {
    static { this.processedActionIds = new Map(); } // sessionId -> Set<actionId>
    static { this.MAX_ACTIONS_TRACKED = 500; }
    /**
     * Validates message structure and ensures it is a non-null object.
     */
    static validatePayload(payload) {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            return { valid: false, error: 'MALFORMED_PAYLOAD: Payload must be a non-null object.' };
        }
        return { valid: true };
    }
    /**
     * Validates that client cannot inject dice values over network messages.
     */
    static validateDicePayload(payload) {
        const baseValidation = this.validatePayload(payload);
        if (!baseValidation.valid)
            return baseValidation;
        // Strict security check: reject any attempt to pass dice outcomes from client
        const prohibitedFields = ['debugRoll', 'roll', 'diceValue', 'value', 'rollValue'];
        for (const field of prohibitedFields) {
            if (field in payload) {
                return {
                    valid: false,
                    error: `CLIENT_DICE_INJECTION_PROHIBITED: '${field}' is not permitted in client payload. Dice is server-authoritative.`,
                };
            }
        }
        return { valid: true };
    }
    /**
     * Validates action idempotency by rejecting duplicate actionIds.
     */
    static validateActionId(sessionId, actionId) {
        if (!actionId || typeof actionId !== 'string') {
            return { valid: false, error: 'INVALID_ACTION_ID: Missing or non-string actionId.' };
        }
        if (!this.processedActionIds.has(sessionId)) {
            this.processedActionIds.set(sessionId, new Set());
        }
        const sessionActions = this.processedActionIds.get(sessionId);
        if (sessionActions.has(actionId)) {
            return { valid: false, error: `DUPLICATE_ACTION: Action ${actionId} has already been processed.` };
        }
        // Keep tracked set bounded
        if (sessionActions.size >= this.MAX_ACTIONS_TRACKED) {
            const first = sessionActions.values().next().value;
            if (first)
                sessionActions.delete(first);
        }
        sessionActions.add(actionId);
        return { valid: true };
    }
    /**
     * Cleans up action tracking when a session leaves.
     */
    static clearSession(sessionId) {
        this.processedActionIds.delete(sessionId);
    }
}
exports.ActionValidator = ActionValidator;
