/**
 * Shared CSRF token reader for fetch() mutations.
 * Reads Laravel's `<meta name="csrf-token">` tag with an XSRF-TOKEN cookie fallback.
 */
export function getCsrfToken(): string {
    if (typeof document === 'undefined') {
        return '';
    }

    const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
    if (meta?.content) {
        return meta.content;
    }

    const xsrfMatch = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
    if (xsrfMatch && xsrfMatch[1]) {
        try {
            return decodeURIComponent(xsrfMatch[1]);
        } catch {
            return xsrfMatch[1];
        }
    }

    return '';
}
