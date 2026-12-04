/** One React Query key for the second-factor status, shared by Settings and the logon prompt. */
export const MFA_STATUS_KEY = ["mfa", "status"] as const;
/** Shared staleTime for MFA status; mutations already invalidate MFA_STATUS_KEY. */
export const MFA_STATUS_STALE_TIME_MS = 5 * 60 * 1000;
