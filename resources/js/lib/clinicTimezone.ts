export const DEFAULT_CLINIC_TIMEZONE = 'Asia/Manila';

export interface ClinicTimezoneSource {
    branch?: { id?: number; name?: string; timezone?: string | null } | null;
    tenant?: { id?: number; name?: string; slug?: string; timezone?: string | null } | null;
    timezone?: string | null;
}

/**
 * Resolve the authoritative clinic IANA timezone using the approved fallback hierarchy:
 *  1. Active branch configured IANA timezone (`branch.timezone`)
 *  2. Active clinic / tenant configured IANA timezone (`tenant.timezone`)
 *  3. `Asia/Manila`
 */
export function resolveClinicTimezone(source?: ClinicTimezoneSource | string | null): string {
    const candidate =
        typeof source === 'string'
            ? source
            : source?.branch?.timezone || source?.timezone || source?.tenant?.timezone || DEFAULT_CLINIC_TIMEZONE;

    const trimmed = (candidate || DEFAULT_CLINIC_TIMEZONE).trim();
    try {
        Intl.DateTimeFormat('en-US', { timeZone: trimmed });
        return trimmed;
    } catch {
        return DEFAULT_CLINIC_TIMEZONE;
    }
}

/**
 * Format an absolute timestamp (Date or ISO-8601 string) in the clinic's IANA timezone
 * without relying on the browser's OS timezone.
 */
export function formatClinicDateTime(
    value: string | number | Date | null | undefined,
    source?: ClinicTimezoneSource | string | null,
    options: Intl.DateTimeFormatOptions = {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }
): string {
    if (value === null || value === undefined || value === '') return '—';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const timeZone = resolveClinicTimezone(source);
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(d);
}

/**
 * Format a time-of-day display (`hh:mm AM/PM`) in the clinic's IANA timezone.
 */
export function formatClinicTime(
    value: string | number | Date | null | undefined,
    source?: ClinicTimezoneSource | string | null
): string {
    return formatClinicDateTime(value, source, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    });
}

/**
 * Format a date (`MMM D, YYYY`) in the clinic's IANA timezone.
 * Keeps date-only (`YYYY-MM-DD`) values separate from UTC timestamps so they never shift across midnight.
 */
export function formatClinicDate(
    value: string | number | Date | null | undefined,
    source?: ClinicTimezoneSource | string | null,
    options: Intl.DateTimeFormatOptions = {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    }
): string {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
        const parts = value.trim().split('-').map(Number);
        const y = parts[0] ?? 1970;
        const m = parts[1] ?? 1;
        const d = parts[2] ?? 1;
        const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(utcDate);
    }
    return formatClinicDateTime(value, source, options);
}
