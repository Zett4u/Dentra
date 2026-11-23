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
