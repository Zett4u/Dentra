/**
 * Shared HTTP error extraction and safe JSON response parsing helpers.
 * Prevents unguarded `res.json()` SyntaxErrors on 419/500/502 HTML responses
 * and surfaces authoritative Laravel validation/domain error messages from Axios.
 */

function extractMessageFromRecord(data: unknown): string | null {
    if (!data || typeof data !== 'object') {
        return null;
    }

    const record = data as Record<string, unknown>;

    if (typeof record.message === 'string' && record.message.trim().length > 0) {
        return record.message.trim();
    }

    if (typeof record.error === 'string' && record.error.trim().length > 0) {
        return record.error.trim();
    }

    if (record.errors && typeof record.errors === 'object') {
        const values = Object.values(record.errors as Record<string, unknown>);
        for (const val of values) {
            if (Array.isArray(val)) {
                const first = val.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
                if (first) {
                    return first.trim();
                }
            } else if (typeof val === 'string' && val.trim().length > 0) {
                return val.trim();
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
            return maybeAxios.message.trim();
        }
    }

    if (err instanceof Error && err.message.trim().length > 0) {
        return err.message.trim();
    }

    if (typeof err === 'string' && err.trim().length > 0) {
        return err.trim();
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
