export type AppointmentSortField = 'date' | 'time' | 'patient' | 'status' | 'doctor';
export type AppointmentSortDir = 'asc' | 'desc';
export type PatientAppointmentDisplayMode = 'card' | 'list';
export type DirectoryFilterTab = 'all' | 'upcoming' | 'past' | 'cancelled';

export const PATIENT_APPOINTMENT_DISPLAY_MODE_KEY = 'dentra.calendar.appointments.displayMode';

export const APPOINTMENT_SORT_FIELDS: ReadonlyArray<{
    value: AppointmentSortField;
    label: string;
    shortLabel: string;
}> = [
    { value: 'date', label: 'Appointment Date', shortLabel: 'Date' },
    { value: 'time', label: 'Appointment Time', shortLabel: 'Time' },
    { value: 'patient', label: 'Patient Name', shortLabel: 'Patient' },
    { value: 'status', label: 'Status', shortLabel: 'Status' },
    { value: 'doctor', label: 'Doctor', shortLabel: 'Doctor' },
];

export const STATUS_SORT_RANK: Record<string, number> = {
    in_progress: 1,
    in_treatment: 1,
    in_chair: 1,
    started: 1,
    checked_in: 2,
    waiting: 2,
    arrived: 2,
    seated: 2,
    confirmed: 3,
    pending_confirmation: 4,
    pending: 4,
    scheduled: 4,
    needs_reschedule: 5,
    reschedule: 5,
    completed: 6,
    no_show: 7,
    cancelled: 8,
    transferred: 9,
};

export function getDefaultSortForFilter(filter: DirectoryFilterTab): {
    field: AppointmentSortField;
    dir: AppointmentSortDir;
} {
    return {
        field: 'date',
        dir: filter === 'upcoming' ? 'asc' : 'desc',
    };
}

export function getDirectionLabel(field: AppointmentSortField, dir: AppointmentSortDir): string {
    if (field === 'date') return dir === 'asc' ? 'Oldest first' : 'Newest first';
    if (field === 'time') return dir === 'asc' ? 'Earliest first' : 'Latest first';
    if (field === 'status') return dir === 'asc' ? 'Workflow order' : 'Reverse order';
    return dir === 'asc' ? 'A–Z' : 'Z–A';
}

export interface SortablePatientAppointment {
    id: number;
    patient_name?: string;
    dentist_name?: string;
    status?: string;
    scheduling_type?: string;
    appointment_day?: string | null;
    scheduled_start_at?: string | null;
    time_label?: string | null;
}

/**
 * Extract minutes since midnight for timed appointments; returns null for Open Time
 * or missing/unparseable slots so Open Time is never treated as 00:00 midnight.
 */
export function getAppointmentTimeMinutes(item: SortablePatientAppointment): number | null {
    if (item.scheduling_type === 'open_time') {
        return null;
    }

    const start = item.scheduled_start_at?.trim();
    if (start) {
        const match = start.match(/(?:T|\s)(\d{2}):(\d{2})/);
        if (match && match[1] && match[2]) {
            return Number(match[1]) * 60 + Number(match[2]);
        }
    }

    const label = item.time_label?.trim();
    if (!label || /open\s*time/i.test(label)) {
        return null;
    }

    const twelveHour = label.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (twelveHour && twelveHour[1] && twelveHour[2] && twelveHour[3]) {
        let hours = Number(twelveHour[1]) % 12;
        if (twelveHour[3].toUpperCase() === 'PM') {
            hours += 12;
        }
        return hours * 60 + Number(twelveHour[2]);
    }

    const twentyFourHour = label.match(/\b(\d{1,2}):(\d{2})\b/);
    if (twentyFourHour && twentyFourHour[1] && twentyFourHour[2]) {
        return Number(twentyFourHour[1]) * 60 + Number(twentyFourHour[2]);
    }

    return null;
}

function getDayKey(item: SortablePatientAppointment): string {
    if (item.appointment_day) {
        return item.appointment_day.slice(0, 10);
    }
    if (item.scheduled_start_at) {
        return item.scheduled_start_at.slice(0, 10);
    }
    return '';
}

function compareTimedWithOpenTimeLast(
    aTime: number | null,
    bTime: number | null,
    direction: AppointmentSortDir
): number {
    if (aTime === null && bTime === null) return 0;
    if (aTime === null) return 1;
    if (bTime === null) return -1;
    return direction === 'asc' ? aTime - bTime : bTime - aTime;
}

function compareDate(
    a: SortablePatientAppointment,
    b: SortablePatientAppointment,
    direction: AppointmentSortDir
): number {
    const dayDiff =
        direction === 'asc'
            ? getDayKey(a).localeCompare(getDayKey(b))
            : getDayKey(b).localeCompare(getDayKey(a));
    if (dayDiff !== 0) return dayDiff;

    const timeDiff = compareTimedWithOpenTimeLast(
        getAppointmentTimeMinutes(a),
        getAppointmentTimeMinutes(b),
        direction
    );
    if (timeDiff !== 0) return timeDiff;

    return direction === 'asc' ? a.id - b.id : b.id - a.id;
}

export function sortAppointments<T extends SortablePatientAppointment>(
    items: readonly T[],
    field: AppointmentSortField,
    dir: AppointmentSortDir
): T[] {
    const copy = [...items];
    copy.sort((a, b) => {
        if (field === 'date') {
            return compareDate(a, b, dir);
        }

        if (field === 'time') {
            const timeDiff = compareTimedWithOpenTimeLast(
                getAppointmentTimeMinutes(a),
                getAppointmentTimeMinutes(b),
                dir
            );
            if (timeDiff !== 0) return timeDiff;

            const dayDiff =
                dir === 'asc'
                    ? getDayKey(a).localeCompare(getDayKey(b))
                    : getDayKey(b).localeCompare(getDayKey(a));
            if (dayDiff !== 0) return dayDiff;

            return dir === 'asc' ? a.id - b.id : b.id - a.id;
        }

        if (field === 'patient') {
            const diff = (a.patient_name ?? '').localeCompare(b.patient_name ?? '', undefined, {
                sensitivity: 'base',
            });
            if (diff !== 0) return dir === 'asc' ? diff : -diff;
            return compareDate(a, b, 'desc');
        }

        if (field === 'doctor') {
            const diff = (a.dentist_name ?? '').localeCompare(b.dentist_name ?? '', undefined, {
                sensitivity: 'base',
            });
            if (diff !== 0) return dir === 'asc' ? diff : -diff;
            return compareDate(a, b, 'desc');
        }

        if (field === 'status') {
            const rankA = STATUS_SORT_RANK[a.status ?? ''] ?? 99;
            const rankB = STATUS_SORT_RANK[b.status ?? ''] ?? 99;
            if (rankA !== rankB) {
                return dir === 'asc' ? rankA - rankB : rankB - rankA;
            }
            return compareDate(a, b, 'desc');
        }

        return compareDate(a, b, dir);
    });
    return copy;
}
