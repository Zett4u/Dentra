import React from 'react';
import { CalendarEventProps, getStatusColorClasses, getStatusHexColor } from './AppointmentEvent';

export interface CalendarPatientOption {
    id: number;
    chart_number?: string | null;
    name: string;
    masked_phone?: string | null;
    dob?: string | null;
    gender?: string | null;
}

export interface PatientAppointmentItem extends CalendarEventProps {
    is_upcoming?: boolean;
    is_next_upcoming?: boolean;
}

export type PatientApptFilter = 'all' | 'upcoming' | 'past' | 'cancelled';

export interface PatientAppointmentsMeta {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
}

export interface PatientAppointmentsCounts {
    all: number;
    upcoming: number;
    past: number;
    cancelled: number;
}

interface PatientAllAppointmentsViewProps {
    patient: CalendarPatientOption;
    appointments: PatientAppointmentItem[];
    counts: PatientAppointmentsCounts;
    activeFilter: PatientApptFilter;
    onFilterChange: (filter: PatientApptFilter) => void;
    meta: PatientAppointmentsMeta;
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
    onRetry: () => void;
    onLoadMore: () => void;
    onSelectAppointment: (appt: CalendarEventProps) => void;
    onBackToCalendar: () => void;
    onClearSearch: () => void;
}

const FILTER_TABS: { key: PatientApptFilter; label: string }[] = [
    { key: 'all', label: 'All Appointments' },
    { key: 'upcoming', label: 'Upcoming' },
    { key: 'past', label: 'Past' },
    { key: 'cancelled', label: 'Cancelled' },
];

function formatAppointmentDate(day?: string): string {
    if (!day) return 'Unknown date';
    const [y, m, d] = day.split('-').map(Number);
    if (!y || !m || !d) return day;
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
}

export const PatientAllAppointmentsView: React.FC<PatientAllAppointmentsViewProps> = ({
    patient,
    appointments,
    counts,
    activeFilter,
    onFilterChange,
    meta,
    loading,
    loadingMore,
    error,
    onRetry,
    onLoadMore,
    onSelectAppointment,
    onBackToCalendar,
    onClearSearch,
}) => {
    return (
        <section
            data-testid="patient-all-appointments-view"
            aria-label={`All appointments for ${patient.name}`}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-slate-50 p-3 pb-24 sm:p-5 md:pb-8"
        >
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5">
                {/* Patient Results Header Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    data-testid="btn-back-to-calendar"
                                    onClick={onBackToCalendar}
                                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#122a50] transition hover:bg-slate-100"
                                >
                                    <i className="bi bi-arrow-left text-xs" aria-hidden="true" />
                                    <span>Back to Calendar</span>
                                </button>

                                <span
                                    data-testid="patient-search-total-count"
                                    className="inline-flex items-center rounded-full bg-[#122a50] px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                    {counts.all} {counts.all === 1 ? 'Appointment' : 'Appointments'}
                                </span>
                            </div>

                            <div className="mt-3 flex flex-wrap items-baseline gap-2">
                                <h2
                                    data-testid="patient-results-heading"
                                    className="m-0 text-lg font-extrabold tracking-tight text-[#122a50] sm:text-xl break-words"
                                >
                                    {patient.name}
                                </h2>
                                {patient.chart_number && (
                                    <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                                        #{patient.chart_number}
                                    </span>
                                )}
                                {patient.masked_phone && (
                                    <span className="text-xs font-medium text-slate-500">
                                        &bull; {patient.masked_phone}
                                    </span>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            data-testid="btn-clear-patient-search"
                            onClick={onClearSearch}
                            className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                        >
                            <i className="bi bi-x-lg text-[11px]" aria-hidden="true" />
                            <span>Clear Patient Search</span>
                        </button>
                    </div>

                    {/* Filter Tabs */}
                    <div
                        className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3"
                        role="tablist"
                        aria-label="Filter patient appointments"
                    >
                        {FILTER_TABS.map((tab) => {
                            const active = activeFilter === tab.key;
                            const count = counts[tab.key] ?? 0;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    data-testid={`patient-appt-filter-${tab.key}`}
                                    onClick={() => onFilterChange(tab.key)}
                                    className={[
                                        'inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition',
                                        active
                                            ? 'border-[#122a50] bg-[#122a50] text-white shadow-2xs'
                                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-[#122a50]',
                                    ].join(' ')}
                                >
                                    <span>{tab.label}</span>
                                    <span
                                        className={[
                                            'rounded-full px-1.5 py-0.2 text-[10px] font-extrabold',
                                            active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700',
                                        ].join(' ')}
                                    >
                                        {count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Error Banner */}
                {error && (
                    <div
                        role="alert"
                        data-testid="patient-appts-error"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
                    >
                        <span>{error}</span>
                        <button
                            type="button"
                            onClick={onRetry}
                            className="cursor-pointer rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-bold text-rose-800 hover:bg-rose-100"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {/* Loading State */}
                {loading ? (
                    <div
                        data-testid="patient-appts-loading"
                        className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-center"
                    >
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#122a50] border-t-transparent" />
                        <span className="text-xs font-semibold text-slate-600">
                            Loading patient appointment history...
                        </span>
                    </div>
                ) : appointments.length === 0 ? (
                    <div
                        data-testid="patient-appts-empty"
                        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center"
                    >
                        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                            <i className="bi bi-calendar-x text-xl" aria-hidden="true" />
                        </div>
                        <p className="m-0 text-sm font-bold text-[#122a50]">
                            {activeFilter === 'all' || counts.all === 0
                                ? 'No appointments found for this patient.'
                                : `No ${activeFilter} appointments for this patient.`}
                        </p>
                        {activeFilter !== 'all' && counts.all > 0 && (
                            <button
                                type="button"
                                onClick={() => onFilterChange('all')}
                                className="mt-3 cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-[#122a50] hover:bg-slate-100"
                            >
                                View all {counts.all} appointments
                            </button>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="flex flex-col gap-2.5">
                            {appointments.map((appt) => {
                                const styling = getStatusColorClasses(appt.status);
                                const statusHex = getStatusHexColor(appt.status);
                                const isOpenTime = appt.scheduling_type === 'open_time';
                                const isWalkIn = appt.scheduling_type === 'walk_in';

                                return (
                                    <button
                                        key={appt.id}
                                        type="button"
                                        data-testid={`patient-appt-result-${appt.id}`}
                                        onClick={() => onSelectAppointment(appt)}
                                        style={{ borderLeft: `4px solid ${statusHex}` }}
                                        className="group flex w-full cursor-pointer flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-2xs transition hover:border-slate-300 hover:shadow-xs sm:p-4"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-extrabold text-[#122a50]">
                                                    {formatAppointmentDate(appt.appointment_day)}
                                                </span>
                                                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                                                    <i className="bi bi-clock text-[11px] text-[#0d9488]" aria-hidden="true" />
                                                    <span>{isOpenTime ? 'Open Time' : appt.time_label}</span>
                                                </span>
                                                {isWalkIn && (
                                                    <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                                                        Walk-In
                                                    </span>
                                                )}
                                                {appt.is_next_upcoming && (
                                                    <span
                                                        data-testid={`patient-appt-next-upcoming-${appt.id}`}
                                                        className="rounded-full bg-[#0d9488] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white"
                                                    >
                                                        Next Upcoming
                                                    </span>
                                                )}
                                            </div>

                                            <span
                                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-tight ${styling.bg} ${styling.text}`}
                                            >
                                                {styling.label}
                                            </span>
                                        </div>

                                        <div className="flex flex-col gap-1 text-xs text-slate-600 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
                                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                                <i className="bi bi-person-badge text-slate-400" aria-hidden="true" />
                                                <span>{appt.dentist_name || 'Assigned Dentist'}</span>
                                            </span>
                                            {appt.attending_doctor_name && (
                                                <span className="inline-flex items-center gap-1.5 font-medium text-[#0d9488]">
                                                    <i className="bi bi-person-check" aria-hidden="true" />
                                                    <span>Attending: {appt.attending_doctor_name}</span>
                                                </span>
                                            )}
                                            {appt.branch_name && (
                                                <span className="inline-flex items-center gap-1.5">
                                                    <i className="bi bi-geo-alt text-[#c5a059]" aria-hidden="true" />
                                                    <span>{appt.branch_name}</span>
                                                </span>
                                            )}
                                            {appt.purpose && (
                                                <span className="inline-flex items-center gap-1.5">
                                                    <i className="bi bi-clipboard2-pulse text-[#2897b3]" aria-hidden="true" />
                                                    <span className="font-medium text-slate-700">{appt.purpose}</span>
                                                </span>
                                            )}
                                        </div>

                                        {appt.notes && (
                                            <p className="m-0 line-clamp-2 text-xs text-slate-500">
                                                {appt.notes}
                                            </p>
                                        )}

                                        <div className="flex items-center justify-end border-t border-slate-100 pt-1.5 text-[11px] font-bold text-[#0d9488]">
                                            <span>Open Appointment Details</span>
                                            <i className="bi bi-chevron-right ml-1 text-[10px]" aria-hidden="true" />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {meta.current_page < meta.last_page && (
                            <div className="flex justify-center pt-1">
                                <button
                                    type="button"
                                    data-testid="btn-load-more-patient-appts"
                                    disabled={loadingMore}
                                    onClick={onLoadMore}
                                    className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-[#122a50] shadow-2xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {loadingMore ? 'Loading more...' : `Load more (${appointments.length} of ${meta.total})`}
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </section>
    );
};

export default PatientAllAppointmentsView;
