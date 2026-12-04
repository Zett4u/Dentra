export interface DurationAwareAppointmentLike {
    scheduling_type?: string | null;
    duration_minutes?: number | null;
    scheduled_start_at?: string | null;
    scheduled_end_at?: string | null;
    time_label?: string | null;
}

/**
 * Parse local wall-clock YYYY-MM-DD[T| ]HH:MM(:SS) cleanly without timezone-offset shifts.
 */
function parseWallClockParts(raw?: string | null): { hh: number; mm: number; totalMinutes: number } | null {
    if (!raw) return null;
    const match = /(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw.trim());
    if (!match) {
        const timeOnly = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
        if (!timeOnly) return null;
        const hh = Number(timeOnly[1]);
        const mm = Number(timeOnly[2]);
        if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
        return { hh, mm, totalMinutes: hh * 60 + mm };
    }
    const hh = Number(match[2]);
    const mm = Number(match[3]);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    return { hh, mm, totalMinutes: hh * 60 + mm };
}

export function extractWallClockKey(raw?: string | null): string | null {
    if (!raw) return null;
    const match = /(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)/.exec(raw.trim());
    if (!match || !match[1] || !match[2]) return null;
    const time = match[2].length === 5 ? `${match[2]}:00` : match[2];
    return `${match[1]} ${time}`;
}

export function formatWallClockTime12h(raw?: string | null): string | null {
    const parts = parseWallClockParts(raw);
    if (!parts) return null;
    const period = parts.hh >= 12 ? 'PM' : 'AM';
    const h12 = parts.hh % 12 === 0 ? 12 : parts.hh % 12;
    return `${String(h12).padStart(2, '0')}:${String(parts.mm).padStart(2, '0')} ${period}`;
}

export function resolveAppointmentDurationMinutes(appt?: DurationAwareAppointmentLike | null): number | null {
    if (!appt || appt.scheduling_type === 'open_time') return null;

    if (typeof appt.duration_minutes === 'number' && Number.isFinite(appt.duration_minutes) && appt.duration_minutes > 0) {
        return Math.round(appt.duration_minutes);
    }

    const startWall = parseWallClockParts(appt.scheduled_start_at);
    const endWall = parseWallClockParts(appt.scheduled_end_at);
    if (startWall && endWall) {
        const dateStartMatch = /(\d{4})-(\d{2})-(\d{2})/.exec(appt.scheduled_start_at || '');
        const dateEndMatch = /(\d{4})-(\d{2})-(\d{2})/.exec(appt.scheduled_end_at || '');
        if (dateStartMatch && dateEndMatch) {
            const startUtc = Date.UTC(
                Number(dateStartMatch[1]),
                Number(dateStartMatch[2]) - 1,
                Number(dateStartMatch[3]),
                startWall.hh,
                startWall.mm
            );
            const endUtc = Date.UTC(
                Number(dateEndMatch[1]),
                Number(dateEndMatch[2]) - 1,
                Number(dateEndMatch[3]),
                endWall.hh,
                endWall.mm
            );
            if (endUtc > startUtc) {
                return Math.round((endUtc - startUtc) / 60000);
            }
        } else if (endWall.totalMinutes > startWall.totalMinutes) {
            return endWall.totalMinutes - startWall.totalMinutes;
        }
    }

    return null;
}

export function formatDurationReadable(totalMinutes?: number | null): string {
    if (!totalMinutes || totalMinutes <= 0) return '—';
    if (totalMinutes % 60 === 0) {
        const hrs = totalMinutes / 60;
        return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'} (${totalMinutes} min)`;
    }
    return `${totalMinutes} min`;
}

export function formatDurationShort(totalMinutes?: number | null): string | null {
    if (!totalMinutes || totalMinutes <= 0) return null;
    if (totalMinutes % 60 === 0) {
        const hrs = totalMinutes / 60;
        return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}`;
    }
    return `${totalMinutes} min`;
}

export function formatDurationCompact(totalMinutes?: number | null): string | null {
    if (!totalMinutes || totalMinutes <= 0) return null;
    if (totalMinutes % 60 === 0) {
        return `${totalMinutes / 60}h`;
    }
    return `${totalMinutes}m`;
}

export function formatFixedDurationTag(appt?: DurationAwareAppointmentLike | null): string {
    if (appt?.scheduling_type === 'walk_in') return 'Walk-In';
    if (appt?.scheduling_type === 'open_time') return 'Open Time';
    const compact = formatDurationCompact(resolveAppointmentDurationMinutes(appt));
    return compact ? `Fixed ${compact}` : 'Fixed';
}

export function formatAppointmentTimeRange(appt?: DurationAwareAppointmentLike | null): string {
    if (!appt) return 'Scheduled';
    if (appt.scheduling_type === 'open_time') return 'Open Time';

    const startFormatted = formatWallClockTime12h(appt.scheduled_start_at);
    const endFormatted = formatWallClockTime12h(appt.scheduled_end_at);
    if (startFormatted && endFormatted) {
        return `${startFormatted} – ${endFormatted}`;
    }

    const mins = resolveAppointmentDurationMinutes(appt);
    const startWall = parseWallClockParts(appt.scheduled_start_at);
    if (startWall && mins && mins > 0) {
        const endTotal = (startWall.totalMinutes + mins) % (24 * 60);
        const endHh = Math.floor(endTotal / 60);
        const endMm = endTotal % 60;
        const computedEnd = formatWallClockTime12h(
            `${String(endHh).padStart(2, '0')}:${String(endMm).padStart(2, '0')}:00`
        );
        if (startFormatted && computedEnd) {
            return `${startFormatted} – ${computedEnd}`;
        }
    }

    return appt.time_label || startFormatted || 'Scheduled';
}

export function formatDoctorTitle(name?: string | null): string {
    const clean = (name ?? '').replace(/^(?:dr\.?\s*)+/i, '').trim();
    return clean ? `Dr. ${clean}` : 'Unassigned';
}

export function formatAppointmentStatusLabel(status?: string | null): string {
    const s = (status ?? '').trim().toLowerCase();
    switch (s) {
        case 'pending_confirmation':
            return 'Pending Confirmation';
        case 'needs_reschedule':
            return 'Needs Reschedule';
        case 'checked_in':
            return 'Checked In';
        case 'no_show':
            return 'No Show';
        case 'in_consultation':
            return 'In Consultation';
        case 'in_progress':
        case 'in_treatment':
        case 'in_chair':
        case 'started':
            return 'In Progress';
        default:
            return s
                ? s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
                : 'Scheduled';
    }
}

export function formatSchedulingTypeLabel(type?: string | null): string {
    if (type === 'open_time') return 'Open Time';
    if (type === 'walk_in') return 'Walk-In';
    return 'Fixed Slot';
}
