/**
 * Shared HTTP error extraction and safe JSON response parsing helpers.
 * Prevents unguarded `res.json()` SyntaxErrors on 419/500/502 HTML responses
 * and surfaces authoritative Laravel validation/domain error messages from Axios.
 */

const PLAN_DISPLAY_LABELS: Record<string, string> = {
    'clinic-starter': 'Starter Plan',
    starter: 'Starter Plan',
    'clinic-pro': 'Pro Plan',
    pro: 'Pro Plan',
    'clinic-enterprise': 'Enterprise Plan',
    enterprise: 'Enterprise Plan',
    trial: 'Trial Plan',
    trial_expired: 'Expired Trial',
};

export function formatPlanLabel(planCode?: string | null): string {
    if (!planCode) {
        return 'Current Plan';
    }
    const normalized = planCode.trim().toLowerCase();
    if (PLAN_DISPLAY_LABELS[normalized]) {
        return PLAN_DISPLAY_LABELS[normalized];
    }
    return normalized
        .replace(/^dentra[-_]/, '')
        .replace(/^clinic[-_]/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatReasonLabel(reasonCode?: string | null): string {
    if (!reasonCode) {
        return 'Restricted Access';
    }
    const map: Record<string, string> = {
        PLAN_UPGRADE_REQUIRED: 'Plan Upgrade Required',
        INSUFFICIENT_CAPABILITY: 'Insufficient Permission',
        RESTRICTED_ACCESS: 'Restricted Access',
        ERR_MFA_REQUIRED: 'MFA Verification Required',
        BRANCH_QUOTA_EXCEEDED: 'Branch Limit Reached',
    };
    const trimmed = reasonCode.trim();
    if (map[trimmed]) {
        return map[trimmed];
    }
    return trimmed
        .replace(/^(ERR_|UNAUTHORIZED_|SUBSCRIPTION_|UNSAFE_)/, '')
        .replace(/_+/g, ' ')
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatUserErrorMessage(raw: string): string {
    let cleaned = raw.trim();
    // Strip leading machine error prefixes such as "BRANCH_QUOTA_EXCEEDED: " or "PLAN_UPGRADE_REQUIRED: "
    cleaned = cleaned.replace(/^[A-Z][A-Z0-9_]{2,}:\s*/, '');
    // Replace raw plan slugs inside user-facing messages with friendly plan names
    cleaned = cleaned.replace(/\b(clinic-starter|clinic-pro|clinic-enterprise)\b/gi, (match) =>
        formatPlanLabel(match)
    );
    return cleaned;
}

function extractMessageFromRecord(data: unknown): string | null {
    if (!data || typeof data !== 'object') {
        return null;
    }

    const record = data as Record<string, unknown>;

    if (typeof record.message === 'string' && record.message.trim().length > 0) {
        return formatUserErrorMessage(record.message);
    }

    if (typeof record.error === 'string' && record.error.trim().length > 0) {
        return formatUserErrorMessage(record.error);
    }

    if (record.errors && typeof record.errors === 'object') {
        const values = Object.values(record.errors as Record<string, unknown>);
        for (const val of values) {
            if (Array.isArray(val)) {
                const first = val.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
                if (first) {
                    return formatUserErrorMessage(first);
                }
            } else if (typeof val === 'string' && val.trim().length > 0) {
                return formatUserErrorMessage(val);
            }
        }
    }

    return null;
}

export function extractAxiosError(err: unknown, fallback = 'An unexpected error occurred.'): string {
    if (err && typeof err === 'object') {
        const maybeAxios = err as { response?: { data?: unknown; status?: number }; message?: unknown };
        const responseMsg = extractMessageFromRecord(maybeAxios.response?.data);
        if (responseMsg) {
            return responseMsg;
        }

        if (maybeAxios.response?.status === 419) {
            return 'Your session has expired. Please refresh the page and try again.';
        }

        if (typeof maybeAxios.message === 'string' && maybeAxios.message.trim().length > 0) {
            return formatUserErrorMessage(maybeAxios.message);
        }
    }

    if (err instanceof Error && err.message.trim().length > 0) {
        return formatUserErrorMessage(err.message);
    }

    if (typeof err === 'string' && err.trim().length > 0) {
        return formatUserErrorMessage(err);
    }

    return fallback;
}

export async function safeJson<T = Record<string, unknown>>(
    res: Response
): Promise<{ ok: boolean; status: number; data: T | null; errorMessage: string | null }> {
    const ok = Boolean(res.ok);
    const status = typeof res.status === 'number' ? res.status : ok ? 200 : 500;

    let data: T | null = null;
    try {
        data = (await res.json()) as T;
    } catch {
        data = null;
    }

    if (ok) {
        return {
            ok: true,
            status,
            data,
            errorMessage: null,
        };
    }

    const parsedMessage = extractMessageFromRecord(data);
    let fallbackMessage = `Request failed (HTTP ${status}).`;
    if (status === 419) {
        fallbackMessage = 'Your session has expired. Please refresh the page and try again.';
    } else if (status === 403) {
        fallbackMessage = 'You do not have permission to perform this action.';
    } else if (status >= 500) {
        fallbackMessage = `Server error occurred (HTTP ${status}). Please try again.`;
    }

    return {
        ok: false,
        status,
        data,
        errorMessage: parsedMessage ?? fallbackMessage,
    };
}
