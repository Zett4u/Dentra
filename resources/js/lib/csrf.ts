/**
 * Shared CSRF token reader for fetch() and axios mutations.
 * Reads Laravel's `<meta name="csrf-token">` tag or runtime session cache.
 */
export function getCsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }

    if (typeof window !== 'undefined' && (window as any).__dentra_csrf_token) {
        return (window as any).__dentra_csrf_token;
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

    const token = getCsrfToken();
    if (token) {
        headers['X-CSRF-TOKEN'] = token;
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

/**
 * Proactively fetches a fresh CSRF token from the backend session
 * and updates DOM meta tag and window cache.
 */
export async function refreshCsrfToken(): Promise<string> {
    if (typeof window === 'undefined') {
        return '';
    }

    try {
        const res = await fetch('/app/csrf-token', {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
            credentials: 'same-origin',
        });
        if (res.ok) {
            const data = await res.json();
            if (data?.csrf_token) {
                (window as any).__dentra_csrf_token = data.csrf_token;
                let meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
                if (!meta) {
                    meta = document.createElement('meta');
                    meta.name = 'csrf-token';
                    document.head.appendChild(meta);
                }
                meta.content = data.csrf_token;
                return data.csrf_token;
            }
        }
    } catch {
        // Fall back to current token if network fails
    }

    return getCsrfToken();
}
