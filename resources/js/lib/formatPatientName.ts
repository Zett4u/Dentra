/**
 * Formats a patient name for compact and responsive clinical displays.
 * If the full name exceeds maxChars (default 18):
 * - If last name and first name are available, returns `Last Name, F.` (e.g. "Dela Cruz, J.")
 * - If only full name is available, parses and returns short form.
 * Returns an object with:
 * - full: string (full legal name for tooltips / desktop)
 * - short: string (last name + first name initial)
 * - isLong: boolean (whether name exceeds threshold)
 */
export function formatPatientDisplayName(
    fullName: string,
    firstName?: string | null,
    lastName?: string | null,
    suffix?: string | null,
    maxChars: number = 18
): { full: string; short: string; isLong: boolean } {
    const full = (fullName || '').trim();
    const firstInitial = firstName?.trim() ? `${firstName.trim().charAt(0).toUpperCase()}.` : '';
    const suffixStr = suffix?.trim() ? ` ${suffix.trim()}` : '';

    let short = full;
    if (lastName?.trim() && firstInitial) {
        short = `${lastName.trim()}${suffixStr}, ${firstInitial}`;
    } else if (full.includes(',')) {
        // Fallback parse "Last, First"
        const [last, first] = full.split(',').map((s) => s.trim());
        if (last && first) {
            short = `${last}, ${first.charAt(0).toUpperCase()}.`;
        }
    } else if (full.includes(' ')) {
        // Fallback parse "First Last"
        const parts = full.split(' ');
        const last = parts[parts.length - 1];
        const first = parts[0];
        if (last && first) {
            short = `${last}, ${first.charAt(0).toUpperCase()}.`;
        }
    }

    return {
        full,
        short,
        isLong: full.length > maxChars,
    };
}

/**
 * Formats a patient name for DCC appointment and queue rows as `LAST NAME, FIRST-NAME INITIAL`.
 * Example: "Franchesca Mendoza" -> "MENDOZA, F."
 */
export function formatDccPatientName(
    fullName?: string | null,
    firstName?: string | null,
    lastName?: string | null
): string {
    const cleanFirst = (firstName ?? '').trim();
    const cleanLast = (lastName ?? '').trim();

    if (cleanLast && cleanFirst) {
        return `${cleanLast.toUpperCase()}, ${cleanFirst.charAt(0).toUpperCase()}.`;
    }

    const cleanFull = (fullName ?? '').trim().replace(/\s+/g, ' ');
    if (!cleanFull) {
        return 'PATIENT';
    }

    if (cleanFull.includes(',')) {
        const [parsedLast, parsedFirst] = cleanFull.split(',').map((part) => part.trim());
        if (parsedLast && parsedFirst) {
            return `${parsedLast.toUpperCase()}, ${parsedFirst.charAt(0).toUpperCase()}.`;
        }
        if (parsedLast) {
            return parsedLast.toUpperCase();
        }
    }

    const parts = cleanFull.split(' ').filter(Boolean);
    const parsedFirst = parts[0] ?? '';
    const parsedLast = parts[parts.length - 1] ?? '';

    if (parts.length <= 1 || !parsedFirst || !parsedLast) {
        return (parsedFirst || cleanFull).toUpperCase();
    }

    return `${parsedLast.toUpperCase()}, ${parsedFirst.charAt(0).toUpperCase()}.`;
}

/**
 * Formats scheduling type + time into a single unified DCC badge/time string (`TYPE · TIME`).
 * Examples: "FIXED · 10:00 AM–11:00 AM", "OPEN TIME · Anytime", "WALK-IN · 10:15 AM"
 */
export function formatDccTypeTime(
    schedulingType?: string | null,
    rawTime?: string | null
): { typeLabel: string; timeLabel: string; combined: string } {
    const normalizedType = (schedulingType ?? '').trim().toLowerCase();
    const trimmedTime = (rawTime ?? '').trim();

    if (normalizedType === 'open_time') {
        const openMatch = trimmedTime.match(/^open\s*time\s*\((.+)\)$/i);
        const timeLabel = openMatch?.[1]?.trim() || trimmedTime || 'Anytime';
        return {
            typeLabel: 'OPEN TIME',
            timeLabel,
            combined: `OPEN TIME · ${timeLabel}`,
        };
    }

    if (normalizedType === 'walk_in') {
        const walkMatch = trimmedTime.match(/^walk-?in\s*\((.+)\)$/i);
        const timeLabel = walkMatch?.[1]?.trim() || trimmedTime || '—';
        return {
            typeLabel: 'WALK-IN',
            timeLabel,
            combined: `WALK-IN · ${timeLabel}`,
        };
    }

    const cleanedRange = trimmedTime
        .replace(/\s+-\s*$/, '')
        .replace(/\s+-\s+/g, '–') || 'Flexible';

    return {
        typeLabel: 'FIXED',
        timeLabel: cleanedRange,
        combined: `FIXED · ${cleanedRange}`,
    };
}
