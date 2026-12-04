import React from 'react';
import { CalendarEventProps, getStatusColorClasses, getStatusHexColor } from './AppointmentEvent';
import {
    formatAppointmentTimeRange,
    formatDurationShort,
    resolveAppointmentDurationMinutes,
} from '@/lib/appointmentDuration';
import { DataTable, type DataTableColumn } from '../../../Components/ui/DataTable';
import { useIsMobile } from '../../../hooks/useIsMobile';
import {
    APPOINTMENT_SORT_FIELDS,
    PATIENT_APPOINTMENT_DISPLAY_MODE_KEY,
    getDefaultSortForFilter,
    getDirectionLabel,
    sortAppointments,
    type AppointmentSortDir,
    type AppointmentSortField,
    type PatientAppointmentDisplayMode,
} from '../utils/patientAppointmentSort';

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
    patient: CalendarPatientOption | null;
    appointments: PatientAppointmentItem[];
    counts: PatientAppointmentsCounts;
    activeFilter: PatientApptFilter;
    onFilterChange: (filter: PatientApptFilter) => void;
    sortField?: AppointmentSortField;
    sortDir?: AppointmentSortDir;
    onSortChange?: (field: AppointmentSortField, dir: AppointmentSortDir) => void;
    displayMode?: PatientAppointmentDisplayMode;
    onDisplayModeChange?: (mode: PatientAppointmentDisplayMode) => void;
    meta: PatientAppointmentsMeta;
    loading: boolean;
    loadingMore?: boolean;
    error: string | null;
    onRetry: () => void;
    onPageChange?: (page: number) => void;
    onLoadMore?: () => void;
    onSelectAppointment: (appt: CalendarEventProps) => void;
    onBackToCalendar: () => void;
    onClearSearch?: () => void;
}

const FILTER_TABS: { key: PatientApptFilter; label: string; compactLabel: string }[] = [
    { key: 'all', label: 'All Appointments', compactLabel: 'All' },
    { key: 'upcoming', label: 'Upcoming', compactLabel: 'Upcoming' },
    { key: 'past', label: 'Past', compactLabel: 'Past' },
    { key: 'cancelled', label: 'Cancelled', compactLabel: 'Cancelled' },
];

function formatAppointmentDate(day?: string, includeWeekday = true): string {
    if (!day) return 'Unknown date';
    const [y, m, d] = day.split('-').map(Number);
    if (!y || !m || !d) return day;
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
        ...(includeWeekday ? { weekday: 'short' } : {}),
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
}

function formatDurationPill(appt: PatientAppointmentItem): string | null {
    return formatDurationShort(resolveAppointmentDurationMinutes(appt));
}

function formatMobileTimePrefix(appt: PatientAppointmentItem): string {
    if (appt.scheduling_type === 'open_time' || /open\s*time/i.test(appt.time_label ?? '')) {
        return 'Open Time';
    }
    const label = appt.time_label || 'Scheduled';
    return label.split(/\s*[–-]\s*/)[0]?.trim().replace(/^0(\d):/, '$1:') || label;
}

function formatShortStatusLabel(status: string, fallback: string): string {
    if (status === 'pending_confirmation' || status === 'pending' || status === 'scheduled') {
        return 'Pending';
    }
    if (status === 'in_progress' || status === 'in_treatment' || status === 'in_chair' || status === 'started') {
        return 'In Progress';
    }
    if (status === 'needs_reschedule' || status === 'reschedule') {
        return 'Reschedule';
    }
    return fallback;
}

function formatSchedulingTypeLabel(type?: string): string {
    if (type === 'open_time') return 'Open Visit';
    if (type === 'walk_in') return 'Walk-In';
    return 'Scheduled Visit';
}

function readPersistedDisplayMode(): PatientAppointmentDisplayMode {
    if (typeof window === 'undefined') return 'card';
    try {
        return window.localStorage.getItem(PATIENT_APPOINTMENT_DISPLAY_MODE_KEY) === 'list' ? 'list' : 'card';
    } catch {
        return 'card';
    }
}

export const PatientAllAppointmentsView: React.FC<PatientAllAppointmentsViewProps> = ({
    patient,
    appointments,
    counts,
    activeFilter,
    onFilterChange,
    sortField: controlledSortField,
    sortDir: controlledSortDir,
    onSortChange,
    displayMode: controlledDisplayMode,
    onDisplayModeChange,
    meta,
    loading,
    error,
    onRetry,
    onPageChange,
    onSelectAppointment,
    onBackToCalendar,
    onClearSearch,
}) => {
    const isMobile = useIsMobile(768);
    const defaultSort = getDefaultSortForFilter(activeFilter);
    const [internalSortField, setInternalSortField] = React.useState<AppointmentSortField>(defaultSort.field);
    const [internalSortDir, setInternalSortDir] = React.useState<AppointmentSortDir>(defaultSort.dir);
    const [internalDisplayMode, setInternalDisplayMode] =
        React.useState<PatientAppointmentDisplayMode>(readPersistedDisplayMode);

    const activeSortField = controlledSortField ?? internalSortField;
    const activeSortDir = controlledSortDir ?? internalSortDir;
    const activeDisplayMode = controlledDisplayMode ?? internalDisplayMode;

    const handleSortFieldSelect = (nextField: AppointmentSortField) => {
        const nextDir: AppointmentSortDir =
            nextField === 'date' ? (activeFilter === 'upcoming' ? 'asc' : 'desc') : 'asc';
        if (controlledSortField === undefined) {
            setInternalSortField(nextField);
            setInternalSortDir(nextDir);
        }
        onSortChange?.(nextField, nextDir);
    };

    const handleSortDirToggle = () => {
        const nextDir: AppointmentSortDir = activeSortDir === 'asc' ? 'desc' : 'asc';
        if (controlledSortDir === undefined) {
            setInternalSortDir(nextDir);
        }
        onSortChange?.(activeSortField, nextDir);
    };

    const handleDisplayModeSelect = (nextMode: PatientAppointmentDisplayMode) => {
        if (controlledDisplayMode === undefined) {
            setInternalDisplayMode(nextMode);
        }
        try {
            window.localStorage.setItem(PATIENT_APPOINTMENT_DISPLAY_MODE_KEY, nextMode);
        } catch {
            // Ignore restricted storage environments.
        }
        onDisplayModeChange?.(nextMode);
    };

    const sortedAppointments = React.useMemo(
        () => sortAppointments(appointments, activeSortField, activeSortDir),
        [appointments, activeSortField, activeSortDir]
    );

    const activeFilterTab = FILTER_TABS.find((t) => t.key === activeFilter) ?? FILTER_TABS[0];
    const activeFilterCount = counts[activeFilter] ?? meta.total ?? sortedAppointments.length;
    const activeFilterPillClass =
        activeFilter === 'upcoming'
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : activeFilter === 'cancelled'
              ? 'bg-slate-100 text-slate-600 border-slate-200'
              : activeFilter === 'past'
                ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                : 'bg-[#122a50] text-white border-[#122a50]';

    const listColumns = React.useMemo<DataTableColumn<PatientAppointmentItem>[]>(
        () => [
            {
                key: 'date',
                header: 'Date',
                kind: 'date',
                nowrap: true,
                className: 'w-[140px]',
                render: (appt) => (
                    <span className="block truncate font-bold text-[#122a50] tabular-nums text-xs">
                        {formatAppointmentDate(appt.appointment_day, true)}
                    </span>
                ),
            },
            {
                key: 'time',
                header: 'Time',
                kind: 'text',
                nowrap: true,
                className: 'w-[158px]',
                render: (appt) => {
                    const isOpenTime = appt.scheduling_type === 'open_time';
                    const durationPill = formatDurationPill(appt);
                    return (
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span
                                className={`block truncate tabular-nums text-xs ${
                                    isOpenTime ? 'font-medium text-slate-500' : 'font-semibold text-slate-700'
                                }`}
                            >
                                {isOpenTime ? 'Open Time' : formatAppointmentTimeRange(appt)}
                            </span>
                            {durationPill && (
                                <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600">
                                    {durationPill}
                                </span>
                            )}
                        </div>
                    );
                },
            },
            {
                key: 'patient',
                header: 'Patient',
                kind: 'text',
                className: 'w-auto min-w-[140px]',
                render: (appt) => {
                    const fullName = appt.patient_name || patient?.name || 'Unknown Patient';
                    return (
                        <span title={fullName} className="block truncate text-xs font-semibold text-[#122a50]">
                            {fullName}
                        </span>
                    );
                },
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                className: 'w-[126px]',
                render: (appt) => {
                    const styling = getStatusColorClasses(appt.status);
                    const shortLabel = formatShortStatusLabel(appt.status, styling.label);
                    return (
                        <span
                            title={styling.label}
                            className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-tight whitespace-nowrap ${styling.bg} ${styling.text}`}
                        >
                            {shortLabel}
                        </span>
                    );
                },
            },
            {
                key: 'action',
                header: 'Action',
                kind: 'actions',
                className: 'w-[104px]',
                render: (appt) => (
                    <button
                        type="button"
                        data-testid={`patient-appt-open-${appt.id}`}
                        aria-label={`Open Appointment Details for ${appt.patient_name || patient?.name || 'patient'}`}
                        title="Open Appointment Details"
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelectAppointment(appt);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-[#0d9488] transition hover:border-[#0d9488]/40 hover:bg-teal-50/50 whitespace-nowrap"
                    >
                        <span>Details</span>
                        <span aria-hidden="true">&rarr;</span>
                    </button>
                ),
            },
        ],
        [onSelectAppointment, patient?.name]
    );

    const rangeStart = meta.total === 0 ? 0 : (meta.current_page - 1) * meta.per_page + 1;
    const rangeEnd = Math.min(meta.total, (meta.current_page - 1) * meta.per_page + sortedAppointments.length);

    return (
        <section
            data-testid="patient-all-appointments-view"
            aria-label={patient ? `All appointments for ${patient.name}` : 'All clinic appointments'}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-slate-50 p-2.5 pb-24 sm:p-4 md:pb-8"
        >
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-2.5">
                {/* Compact Header + Selected Patient Summary + Filters + View/Sort Controls */}
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs sm:p-4">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                            <button
                                type="button"
                                data-testid="btn-back-to-calendar"
                                onClick={onBackToCalendar}
                                className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-[#122a50] transition hover:bg-slate-100"
                            >
                                <i className="bi bi-arrow-left text-xs" aria-hidden="true" />
                                <span>Back to Calendar</span>
                            </button>

                            {!patient && (
                                <span
                                    data-testid="patient-search-total-count"
                                    className="text-xs font-extrabold text-[#122a50] sm:text-sm"
                                >
                                    {activeFilterTab?.label ?? 'All Appointments'} ({activeFilterCount})
                                </span>
                            )}
                        </div>

                        {patient && onClearSearch ? (
                            <button
                                type="button"
                                data-testid="btn-clear-patient-search"
                                onClick={onClearSearch}
                                className="inline-flex min-h-[32px] shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                            >
                                <i className="bi bi-x-lg text-[10px]" aria-hidden="true" />
                                <span className="sm:hidden">Clear</span>
                                <span className="hidden sm:inline">Clear Patient Search</span>
                            </button>
                        ) : (
                            <span
                                data-testid="patient-appts-active-badge"
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${activeFilterPillClass}`}
                            >
                                {activeFilterTab?.compactLabel ?? 'All'}
                            </span>
                        )}
                    </div>

                    {/* Selected Patient Summary (shown once, omitted in General Calendar mode) */}
                    {patient && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <h2
                                    data-testid="patient-results-heading"
                                    className="m-0 text-sm font-extrabold tracking-tight text-[#122a50] sm:text-base break-words"
                                >
                                    {patient.name}
                                </h2>
                                {patient.chart_number && (
                                    <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.2 font-mono text-[11px] font-semibold text-slate-700">
                                        #{patient.chart_number}
                                    </span>
                                )}
                                {patient.masked_phone && (
                                    <span className="text-xs font-medium text-slate-500">
                                        &bull; {patient.masked_phone}
                                    </span>
                                )}
                            </div>

                            <span
                                data-testid="patient-search-total-count"
                                className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-[#122a50]"
                            >
                                {counts.all} {counts.all === 1 ? 'Appointment' : 'Appointments'}
                            </span>
                        </div>
                    )}

                    {/* Status Filter Strip (no counts on buttons so mobile fits all 4 cleanly without scrollbar) */}
                    <div
                        className="mt-2.5 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-2.5 sm:flex sm:flex-wrap"
                        role="tablist"
                        aria-label="Filter appointments by status"
                    >
                        {FILTER_TABS.map((tab) => {
                            const active = activeFilter === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    aria-label={tab.label}
                                    data-testid={`patient-appt-filter-${tab.key}`}
                                    onClick={() => onFilterChange(tab.key)}
                                    className={[
                                        'inline-flex min-h-[32px] cursor-pointer items-center justify-center rounded-lg border px-2 py-1 text-xs font-bold transition whitespace-nowrap sm:rounded-full sm:px-3',
                                        active
                                            ? 'border-[#122a50] bg-[#122a50] text-white shadow-2xs'
                                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-[#122a50]',
                                    ].join(' ')}
                                >
                                    <span className="sm:hidden">{tab.compactLabel}</span>
                                    <span className="hidden sm:inline">{tab.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* View Switcher + Sort Field + Asc/Desc Toggle */}
                    <div
                        data-testid="patient-appts-controls"
                        className="mt-2 flex flex-wrap items-center justify-between gap-2"
                    >
                        <div
                            role="group"
                            aria-label="Appointment view mode"
                            className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5"
                        >
                            <button
                                type="button"
                                data-testid="patient-appts-view-card"
                                aria-label="Card View"
                                aria-pressed={activeDisplayMode === 'card'}
                                onClick={() => handleDisplayModeSelect('card')}
                                className={`inline-flex cursor-pointer items-center justify-center rounded-lg px-2.5 py-1 text-xs font-bold transition whitespace-nowrap ${
                                    activeDisplayMode === 'card'
                                        ? 'bg-[#122a50] text-white shadow-2xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                }`}
                            >
                                <span className="sm:hidden">Card</span>
                                <span className="hidden sm:inline">Card View</span>
                            </button>
                            <button
                                type="button"
                                data-testid="patient-appts-view-list"
                                aria-label="List View"
                                aria-pressed={activeDisplayMode === 'list'}
                                onClick={() => handleDisplayModeSelect('list')}
                                className={`inline-flex cursor-pointer items-center justify-center rounded-lg px-2.5 py-1 text-xs font-bold transition whitespace-nowrap ${
                                    activeDisplayMode === 'list'
                                        ? 'bg-[#122a50] text-white shadow-2xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                }`}
                            >
                                <span className="sm:hidden">List</span>
                                <span className="hidden sm:inline">List View</span>
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <label htmlFor="patient-appts-sort-field" className="sr-only">
                                Sort field
                            </label>
                            <select
                                id="patient-appts-sort-field"
                                data-testid="patient-appts-sort-field"
                                aria-label="Sort field"
                                value={activeSortField}
                                onChange={(e) => handleSortFieldSelect(e.target.value as AppointmentSortField)}
                                className="min-h-[30px] cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-[#122a50] transition hover:border-slate-300 focus:border-[#0d9488] focus:bg-white focus:outline-none"
                            >
                                {APPOINTMENT_SORT_FIELDS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {isMobile ? opt.shortLabel : opt.label}
                                    </option>
                                ))}
                            </select>

                            <button
                                type="button"
                                data-testid="patient-appts-sort-dir"
                                onClick={handleSortDirToggle}
                                aria-label={`Sort direction: ${activeSortDir === 'asc' ? 'Ascending' : 'Descending'} (${getDirectionLabel(activeSortField, activeSortDir)})`}
                                aria-pressed={activeSortDir === 'desc'}
                                className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-bold text-[#122a50] transition hover:border-slate-300 hover:bg-slate-200/70 whitespace-nowrap"
                            >
                                <span>{getDirectionLabel(activeSortField, activeSortDir)}</span>
                                <i
                                    className={`bi ${activeSortDir === 'asc' ? 'bi-arrow-up' : 'bi-arrow-down'} text-[11px] text-[#0d9488]`}
                                    aria-hidden="true"
                                />
                            </button>
                        </div>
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

                {/* Results Area */}
                {loading ? (
                    <div
                        data-testid="patient-appts-loading"
                        className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-center"
                    >
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#122a50] border-t-transparent" />
                        <span className="text-xs font-semibold text-slate-600">
                            Loading appointments...
                        </span>
                    </div>
                ) : sortedAppointments.length === 0 ? (
                    <div
                        data-testid="patient-appts-empty"
                        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center"
                    >
                        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                            <i className="bi bi-calendar-x text-xl" aria-hidden="true" />
                        </div>
                        <p className="m-0 text-sm font-bold text-[#122a50]">
                            {activeFilter === 'all' || counts.all === 0
                                ? patient
                                    ? 'No appointments found for this patient.'
                                    : 'No appointments found.'
                                : `No ${activeFilter} appointments found.`}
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
                        {activeDisplayMode === 'list' ? (
                            isMobile ? (
                                <div
                                    data-testid="patient-appts-list-view"
                                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs divide-y divide-slate-100"
                                >
                                    <div data-testid="patient-appts-mobile-list" role="list">
                                        {sortedAppointments.map((appt) => {
                                            const styling = getStatusColorClasses(appt.status);
                                            const shortLabel = formatShortStatusLabel(appt.status, styling.label);
                                            const fullName = appt.patient_name || patient?.name || 'Unknown Patient';
                                            return (
                                                <div
                                                    key={appt.id}
                                                    role="listitem"
                                                    data-testid={`patient-appt-result-${appt.id}`}
                                                    onClick={() => onSelectAppointment(appt)}
                                                    className="flex cursor-pointer flex-col gap-1 px-3.5 py-2.5 transition hover:bg-slate-50/80"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="truncate text-xs font-bold text-[#122a50] tabular-nums">
                                                            {formatAppointmentDate(appt.appointment_day, false)}
                                                        </span>
                                                        <span
                                                            title={styling.label}
                                                            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-tight whitespace-nowrap ${styling.bg} ${styling.text}`}
                                                        >
                                                            {shortLabel}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span
                                                            title={fullName}
                                                            className="min-w-0 truncate text-xs text-slate-600 tabular-nums"
                                                        >
                                                            {formatMobileTimePrefix(appt)}
                                                            {formatDurationPill(appt) ? ` (${formatDurationPill(appt)})` : ''} &middot; {fullName}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            data-testid={`patient-appt-open-${appt.id}`}
                                                            aria-label={`Open Appointment Details for ${fullName}`}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onSelectAppointment(appt);
                                                            }}
                                                            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-xs font-bold text-[#0d9488] whitespace-nowrap"
                                                        >
                                                            <span>Details</span>
                                                            <span aria-hidden="true">&rarr;</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : (
                                <div data-testid="patient-appts-list-view">
                                    <DataTable
                                        caption={patient ? `Appointments list for ${patient.name}` : 'All clinic appointments list'}
                                        columns={listColumns}
                                        data={sortedAppointments}
                                        getRowKey={(appt) => String(appt.id)}
                                        getRowTestId={(appt) => `patient-appt-result-${appt.id}`}
                                        onRowClick={onSelectAppointment}
                                        density="compact"
                                        tableLayout="fixed"
                                        tableClassName="min-w-0"
                                        testId="patient-appts-list-table"
                                    />
                                </div>
                            )
                        ) : (
                            <div data-testid="patient-appts-card-view" className="flex flex-col gap-2">
                                {sortedAppointments.map((appt) => {
                                    const styling = getStatusColorClasses(appt.status);
                                    const shortLabel = formatShortStatusLabel(appt.status, styling.label);
                                    const statusHex = getStatusHexColor(appt.status);
                                    const isOpenTime = appt.scheduling_type === 'open_time';

                                    return (
                                        <button
                                            key={appt.id}
                                            type="button"
                                            data-testid={`patient-appt-result-${appt.id}`}
                                            onClick={() => onSelectAppointment(appt)}
                                            style={{ borderLeft: `4px solid ${statusHex}` }}
                                            className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-2xs transition hover:border-slate-300 hover:shadow-xs sm:p-3.5"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-sm font-extrabold text-[#122a50]">
                                                        {formatAppointmentDate(appt.appointment_day, true)}
                                                    </span>
                                                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 tabular-nums">
                                                        <i className="bi bi-clock text-[10px] text-[#0d9488]" aria-hidden="true" />
                                                        <span>{isOpenTime ? 'Open Time' : formatAppointmentTimeRange(appt)}</span>
                                                        {formatDurationPill(appt) && (
                                                            <span className="ml-0.5 rounded bg-white px-1 text-[10px] font-semibold text-slate-500">
                                                                {formatDurationPill(appt)}
                                                            </span>
                                                        )}
                                                    </span>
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
                                                    title={styling.label}
                                                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-tight ${styling.bg} ${styling.text}`}
                                                >
                                                    {shortLabel}
                                                </span>
                                            </div>

                                            {/* Show patient name only in general appointment mode to avoid duplication */}
                                            {!patient && appt.patient_name && (
                                                <div className="text-xs font-bold text-[#122a50]">
                                                    {appt.patient_name}
                                                </div>
                                            )}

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
                                                <span className="inline-flex items-center gap-1.5">
                                                    <i className="bi bi-clipboard2-pulse text-[#2897b3]" aria-hidden="true" />
                                                    <span className="font-medium text-slate-700">
                                                        {appt.purpose || formatSchedulingTypeLabel(appt.scheduling_type)}
                                                    </span>
                                                </span>
                                            </div>

                                            <div className="flex items-center justify-end border-t border-slate-100 pt-1 text-[11px] font-bold text-[#0d9488]">
                                                <span>Open Appointment Details</span>
                                                <i className="bi bi-chevron-right ml-1 text-[10px]" aria-hidden="true" />
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {meta.last_page > 1 && (
                            <div
                                data-testid="patient-appts-pagination"
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-2xs"
                            >
                                <span className="font-medium text-slate-600 tabular-nums">
                                    Showing {rangeStart}&ndash;{rangeEnd} of {meta.total}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        data-testid="btn-appts-prev-page"
                                        disabled={meta.current_page <= 1}
                                        onClick={() => onPageChange?.(meta.current_page - 1)}
                                        className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-[#122a50] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        <i className="bi bi-chevron-left text-[10px]" aria-hidden="true" />
                                        <span>Previous</span>
                                    </button>
                                    <span className="px-1.5 font-semibold text-slate-600 tabular-nums">
                                        Page {meta.current_page} of {meta.last_page}
                                    </span>
                                    <button
                                        type="button"
                                        data-testid="btn-appts-next-page"
                                        disabled={meta.current_page >= meta.last_page}
                                        onClick={() => onPageChange?.(meta.current_page + 1)}
                                        className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-[#122a50] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        <span>Next</span>
                                        <i className="bi bi-chevron-right text-[10px]" aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>
        </section>
    );
};

export default PatientAllAppointmentsView;
