import { formatDurationReadable, resolveAppointmentDurationMinutes } from '@/lib/appointmentDuration';

export interface TimeSlot {
    time: string;
    start_at: string;
    end_at: string;
    label: string;
    available: boolean;
    conflict_reason?: string | null;
    duration_minutes?: number;
    capacity?: number;
    used?: number;
    remaining?: number;
    hour_key?: string;
}

export interface BranchAvailabilityConfig {
    max_appointments_per_hour?: number;
    default_appointment_duration_minutes?: number;
    booking_interval_minutes?: number;
    min_advance_booking_minutes?: number;
    max_booking_horizon_days?: number;
}

export const UNAVAILABLE_REASON_MESSAGES: Record<string, string> = {
    branch_closed: 'This branch is closed on the selected date.',
    branch_holiday: 'Selected date is a branch holiday or blocked date.',
    beyond_booking_horizon: 'Selected date exceeds this branch’s maximum booking horizon.',
    lead_time_restricted: 'Selected date is within this branch’s minimum advance booking notice.',
    off_duty: 'Selected dentist is off duty on this day.',
    on_leave: 'Selected dentist is on scheduled leave on this date.',
    outside_branch_hours: 'Selected dentist has no hours overlapping this branch on this date.',
    past_date: 'Appointments cannot be scheduled on past dates.',
};

export function formatClockTime(raw: string): string {
    const timePart = raw.includes(' ') ? raw.split(' ')[1] : raw.includes('T') ? raw.split('T')[1] : raw;
    const [hhStr, mmStr] = (timePart || '').split(':');
    const hh = Number(hhStr);
    const mm = Number(mmStr || '0');
    if (!Number.isFinite(hh)) return raw;
    const period = hh >= 12 ? 'PM' : 'AM';
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
}

export function getSlotDurationMinutes(slot: TimeSlot, fallbackMinutes = 60): number {
    return (
        resolveAppointmentDurationMinutes({
            duration_minutes: slot.duration_minutes ?? null,
            scheduled_start_at: slot.start_at,
            scheduled_end_at: slot.end_at,
        }) ?? fallbackMinutes
    );
}

export function formatSlotRangeLabel(slot: TimeSlot): string {
    if (slot.start_at && slot.end_at) {
        return `${formatClockTime(slot.start_at)} - ${formatClockTime(slot.end_at)}`;
    }
    const mins = getSlotDurationMinutes(slot, 60);
    const [hhStr, mmStr] = slot.time.split(':');
    const hh = Number(hhStr);
    const mm = Number(mmStr || '0');
    if (Number.isFinite(hh) && Number.isFinite(mm)) {
        const endTotal = hh * 60 + mm + mins;
        const endH = Math.floor(endTotal / 60) % 24;
        const endM = endTotal % 60;
        return `${formatClockTime(slot.time)} - ${formatClockTime(`${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}:00`)}`;
    }
    return slot.label;
}

export function evaluateConsecutiveSlots(
    selectedTimes: string[],
    orderedSlots: TimeSlot[],
    fallbackStepMinutes = 60
) {
    if (selectedTimes.length === 0 || orderedSlots.length === 0) {
        return {
            valid: false,
            hasSelection: false,
            reason: null as string | null,
            sortedTimes: [] as string[],
            startLabel: '—',
            endLabel: '—',
            rangeLabel: '—',
            durationMinutes: 0,
            minRemaining: null as number | null,
        };
    }

    const indexByTime = new Map<string, number>();
    orderedSlots.forEach((s, idx) => indexByTime.set(s.time, idx));

    const matched = selectedTimes
        .map((t) => ({ time: t, idx: indexByTime.get(t) ?? -1 }))
        .filter((item) => item.idx >= 0)
        .sort((a, b) => a.idx - b.idx);

    if (matched.length === 0) {
        return {
            valid: false,
            hasSelection: false,
            reason: null as string | null,
            sortedTimes: [] as string[],
            startLabel: '—',
            endLabel: '—',
            rangeLabel: '—',
            durationMinutes: 0,
            minRemaining: null as number | null,
        };
    }

    const sortedTimes = matched.map((m) => m.time);
    const selectedSlotObjs = matched
        .map((m) => orderedSlots[m.idx])
        .filter((s): s is TimeSlot => Boolean(s));

    let isConsecutive = true;
    for (let i = 1; i < matched.length; i++) {
        const curr = matched[i];
        const prev = matched[i - 1];
        if (curr && prev && curr.idx !== prev.idx + 1) {
            isConsecutive = false;
            break;
        }
    }

    const unavailableSlot = selectedSlotObjs.find((s) => !s.available);
    const durationMinutes = selectedSlotObjs.reduce(
        (sum, s) => sum + getSlotDurationMinutes(s, fallbackStepMinutes),
        0
    );

    const firstSlot = selectedSlotObjs[0];
    const lastSlot = selectedSlotObjs[selectedSlotObjs.length - 1];
    const startLabel = firstSlot
        ? firstSlot.start_at
            ? formatClockTime(firstSlot.start_at)
            : formatClockTime(firstSlot.time)
        : '—';
    const lastRangeParts = lastSlot ? formatSlotRangeLabel(lastSlot).split(' - ') : [];
    const endLabel = lastRangeParts[1] || '—';
    const rangeLabel = endLabel !== '—' ? `${startLabel} - ${endLabel}` : firstSlot?.label || startLabel;

    const remainingValues = selectedSlotObjs
        .map((s) => s.remaining)
        .filter((v): v is number => typeof v === 'number');
    const minRemaining = remainingValues.length > 0 ? Math.min(...remainingValues) : null;

    if (!isConsecutive) {
        return {
            valid: false,
            hasSelection: true,
            reason: 'Selected hourly intervals must be consecutive without gaps.',
            sortedTimes,
            startLabel,
            endLabel,
            rangeLabel,
            durationMinutes,
            minRemaining,
        };
    }

    if (unavailableSlot) {
        return {
            valid: false,
            hasSelection: true,
            reason: unavailableSlot.conflict_reason || 'One or more selected slots are unavailable.',
            sortedTimes,
            startLabel,
            endLabel,
            rangeLabel,
            durationMinutes,
            minRemaining,
        };
    }

    return {
        valid: true,
        hasSelection: true,
        reason: null as string | null,
        sortedTimes,
        startLabel,
        endLabel,
        rangeLabel,
        durationMinutes,
        minRemaining,
    };
}

export { formatDurationReadable };
