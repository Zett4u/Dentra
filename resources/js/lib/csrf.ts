/**
 * Shared CSRF token reader for fetch() mutations.
 * Reads Laravel's `<meta name="csrf-token">` tag.
 */
export function getCsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }

    const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
    return meta?.content ?? '';
}

/**
 * Returns standard CSRF headers for fetch/AJAX mutations.
 * Provides both X-CSRF-TOKEN (unencrypted session token) and X-XSRF-TOKEN (encrypted cookie).
 */
export function getCsrfHeaders(): Record<string, string> {
    if (typeof document === 'undefined') {
        return {};
    }

    const headers: Record<string, string> = {};

    const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
    if (meta?.content) {
        headers['X-CSRF-TOKEN'] = meta.content;
    }

    const xsrfMatch = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
    if (xsrfMatch && xsrfMatch[1]) {
        try {
            headers['X-XSRF-TOKEN'] = decodeURIComponent(xsrfMatch[1]);
        } catch {
            headers['X-XSRF-TOKEN'] = xsrfMatch[1];
        }
    }

    return headers;
}
