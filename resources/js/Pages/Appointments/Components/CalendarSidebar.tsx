import React from 'react';
import { CalendarViewType } from './CalendarToolbar';
import { MiniCalendar } from './MiniCalendar';

export interface SidebarDentist {
    id: number;
    name: string;
}

export interface StatusFilterOption {
    key: string;
    label: string;
    color: string;
    matchStatuses: string[];
}

export const CALENDAR_STATUS_OPTIONS: StatusFilterOption[] = [
    {
        key: 'scheduled',
        label: 'Pending Confirmation',
        color: '#f59e0b',
        matchStatuses: ['scheduled', 'pending_confirmation'],
    },
    {
        key: 'confirmed',
        label: 'Confirmed',
        color: '#10b981',
        matchStatuses: ['confirmed'],
    },
    {
        key: 'checked_in',
        label: 'Checked In',
        color: '#0284c7',
        matchStatuses: ['checked_in', 'seated'],
    },
    {
        key: 'in_progress',
        label: 'In Treatment',
        color: '#8b5cf6',
        matchStatuses: ['in_progress'],
    },
    {
        key: 'completed',
        label: 'Completed',
        color: '#10b981',
        matchStatuses: ['completed'],
    },
    {
        key: 'no_show',
        label: 'No Show',
        color: '#ef4444',
        matchStatuses: ['no_show'],
    },
    {
        key: 'cancelled',
        label: 'Cancelled',
        color: '#94a3b8',
        matchStatuses: ['cancelled', 'transferred'],
    },
];

interface CalendarSidebarProps {
    collapsed: boolean;
    onClose: () => void;
    currentView: CalendarViewType;
    onViewChange: (view: CalendarViewType) => void;
    canCreate: boolean;
    onCreate: () => void;
    dentists: SidebarDentist[];
    selectedDentistIds: number[];
    onToggleDentist: (dentistId: number) => void;
    onSelectAllDentists: () => void;
    selectedStatuses: string[];
    onToggleStatus: (statusKey: string) => void;
    summary: { dateLabel: string; total: number; confirmed: number; pending: number; cancelled: number };
    walkInsCount?: number;
    currentDate?: string;
    appointmentDates?: string[];
    onSelectDate?: (dateStr: string) => void;
}

const VIEW_ITEMS: { view: CalendarViewType; label: string; icon: string }[] = [
    { view: 'dayGridMonth', label: 'Month', icon: 'bi-grid-3x3' },
    { view: 'timeGridWeek', label: 'Week', icon: 'bi-calendar-week' },
    { view: 'timeGridDay', label: 'Day', icon: 'bi-calendar-day' },
    { view: 'listWeek', label: 'Agenda', icon: 'bi-view-list' },
];

const sectionTitle = 'text-[0.7rem] font-bold uppercase tracking-[0.05em] text-slate-500 mb-2';

export const CalendarSidebar: React.FC<CalendarSidebarProps> = ({
    collapsed,
    onClose,
    currentView,
    onViewChange,
    canCreate,
    onCreate,
    dentists,
    selectedDentistIds,
    onToggleDentist,
    onSelectAllDentists,
    selectedStatuses,
    onToggleStatus,
    summary,
    walkInsCount,
    currentDate,
    appointmentDates = [],
    onSelectDate,
}) => {
    const allDoctors = selectedDentistIds.length === 0;

    return (
        <>
            {/* Mobile & Tablet Portrait backdrop */}
            {!collapsed && (
                <div
                    className="fixed inset-0 z-[1045] bg-slate-900/45 backdrop-blur-[2px] lg:hidden"
                    onClick={onClose}
                    aria-hidden="true"
                />
            )}
            <aside
                id="calendarSidebar"
                data-testid="calendar-sidebar"
                aria-label="Calendar controls"
                aria-hidden={collapsed}
                className={[
                    'flex flex-col gap-2 overflow-y-auto border-r border-slate-200 bg-white px-3.5 py-2.5',
                    'w-64 min-w-64 max-w-64 shrink-0 transition-[margin,opacity,transform] duration-300',
                    // Mobile & Tablet Portrait (<1024px): fixed slide-over drawer so the 7-column calendar grid gets full width!
                    // Desktop (>=1024px): in-flow panel that collapses smoothly.
                    'max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-[1050] max-lg:w-70 max-lg:min-w-70 max-lg:max-w-[85vw] max-lg:shadow-2xl',
                    collapsed
                        ? 'lg:hidden max-lg:-translate-x-full max-lg:opacity-0 max-lg:pointer-events-none'
                        : 'opacity-100 max-lg:translate-x-0',
                ].join(' ')}
            >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 lg:hidden">
                    <span className="flex items-center gap-2 text-base font-bold text-[#122a50]">
                        <i className="bi bi-calendar3" aria-hidden="true" /> Calendar
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close navigation drawer"
                        className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                    >
                        <i className="bi bi-x-lg" aria-hidden="true" />
                    </button>
                </div>

                {canCreate && (
                    <div className="px-1">
                        <button
                            type="button"
                            onClick={onCreate}
                            data-testid="btnSidebarCreate"
                            title="Create Appointment"
                            className="inline-flex cursor-pointer items-center gap-3 rounded-[28px] border border-[#dadce0] bg-white px-5 py-2.5 text-sm font-semibold text-[#3c4043] shadow-[0_1px_3px_rgba(60,64,67,0.15),0_1px_2px_rgba(60,64,67,0.2)] transition hover:bg-slate-50 hover:text-[#122a50] hover:shadow-md"
                        >
                            <i className="bi bi-plus-lg text-lg font-bold text-[#c5a059]" aria-hidden="true" />
                            <span>Create</span>
                        </button>
                    </div>
                )}

                {/* Google Calendar Style Mini Month Calendar */}
                <div className="px-1 py-1">
                    <MiniCalendar
                        selectedDate={currentDate}
                        appointmentDates={appointmentDates}
                        onSelectDate={(dateStr) => {
                            if (onSelectDate) {
                                onSelectDate(dateStr);
                            }
                        }}
                    />
                </div>

                <div className="h-px w-full bg-slate-100" />

                {/* Views */}
                <div className="flex flex-col gap-1">
                    <div className="px-2 pb-1 text-[0.68rem] font-bold uppercase tracking-[0.06em] text-slate-400">
                        Views
                    </div>
                    <nav className="flex flex-col gap-0.5" aria-label="Calendar views">
                        {VIEW_ITEMS.map((item) => {
                            const active = currentView === item.view;
                            return (
                                <button
                                    key={item.view}
                                    type="button"
                                    data-testid={`sidebar-view-${item.view}`}
                                    aria-pressed={active}
                                    onClick={() => {
                                        onViewChange(item.view);
                                        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                                            onClose();
                                        }
                                    }}
                                    className={[
                                        'flex w-full cursor-pointer items-center gap-3.5 rounded-3xl px-3.5 py-1.5 text-left text-sm transition-colors',
                                        active
                                            ? 'bg-[#e9effd] font-bold text-[#122a50]'
                                            : 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900',
                                    ].join(' ')}
                                >
                                    <i
                                        className={`bi ${item.icon} w-5.5 shrink-0 text-center text-lg ${active ? 'text-[#122a50]' : 'text-slate-500'}`}
                                        aria-hidden="true"
                                    />
                                    <span className="flex-1">{item.label}</span>
                                </button>
                            );
                        })}
                    </nav>
                </div>

                <div className="h-px w-full bg-slate-100" />

                {/* Doctors */}
                <fieldset className="m-0 border-0 p-0">
                    <legend className={sectionTitle}>Doctors</legend>
                    <div className="flex flex-col gap-1.5" data-testid="calendar-doctor-filters">
                        <label className="flex cursor-pointer items-center gap-2">
                            <input
                                type="checkbox"
                                data-testid="calendarDentistAll"
                                checked={allDoctors}
                                onChange={onSelectAllDentists}
                                className="h-4 w-4 cursor-pointer accent-[#122a50]"
                            />
                            <span className="text-[0.8125rem] font-semibold text-slate-700">All Doctors</span>
                        </label>
                        {dentists.map((d) => (
                            <label key={d.id} className="flex cursor-pointer items-center gap-2">
                                <input
                                    type="checkbox"
                                    data-testid={`calendarDentistOption-${d.id}`}
                                    checked={selectedDentistIds.includes(d.id)}
                                    onChange={() => onToggleDentist(d.id)}
                                    className="h-4 w-4 cursor-pointer accent-[#122a50]"
                                />
                                <span className="truncate text-[0.8125rem] font-medium text-slate-700">{d.name}</span>
                            </label>
                        ))}
                    </div>
                </fieldset>

                <div className="h-px w-full bg-slate-100" />

                {/* Status */}
                <fieldset className="m-0 border-0 p-0">
                    <legend className={sectionTitle}>Status</legend>
                    <div className="flex flex-col gap-1.5">
                        {CALENDAR_STATUS_OPTIONS.map((s) => (
                            <label key={s.key} className="flex cursor-pointer items-center gap-2">
                                <input
                                    type="checkbox"
                                    data-testid={`calendarStatus-${s.key}`}
                                    checked={selectedStatuses.includes(s.key)}
                                    onChange={() => onToggleStatus(s.key)}
                                    className="h-4 w-4 cursor-pointer accent-[#122a50]"
                                />
                                <span
                                    className="inline-block h-2 w-2 rounded-full"
                                    style={{ backgroundColor: s.color }}
                                    aria-hidden="true"
                                />
                                <span className="text-[0.8125rem] font-medium text-slate-700">{s.label}</span>
                            </label>
                        ))}
                    </div>
                </fieldset>

                <div className="h-px w-full bg-slate-100" />

                {/* Today's summary */}
                <section data-testid="calendar-today-summary">
                    <div className="mb-0.5 text-[0.7rem] font-bold uppercase tracking-[0.05em] text-slate-500">
                        Today&apos;s Summary
                    </div>
                    <div className="mb-2 text-xs font-medium text-slate-400">{summary.dateLabel}</div>
                    <dl className="flex flex-col gap-1 text-[0.8125rem]">
                        {[
                            ['Total', summary.total, 'text-slate-900'],
                            ['Confirmed', summary.confirmed, 'text-emerald-600'],
                            ['Pending', summary.pending, 'text-amber-600'],
                            ['Cancelled', summary.cancelled, 'text-slate-400'],
                        ].map(([label, value, tone]) => (
                            <div key={String(label)} className="flex items-center justify-between">
                                <dt className="font-medium text-slate-600">{label}</dt>
                                <dd className={`m-0 font-bold ${tone}`}>{value}</dd>
                            </div>
                        ))}
                        {typeof walkInsCount === 'number' && (
                            <div className="flex items-center justify-between border-t border-slate-100 pt-1">
                                <dt className="font-medium text-slate-600">Walk-Ins Today</dt>
                                <dd data-testid="sidebar-walkins-count" className="m-0 font-bold text-sky-700">{walkInsCount}</dd>
                            </div>
                        )}
                    </dl>
                </section>

                <div className="h-px w-full bg-slate-100" />

                {/* Settings (Legacy V1 sidebar footer item) */}
                <div className="mt-auto">
                    <button
                        type="button"
                        id="btnSidebarSettings"
                        aria-label="Open Calendar Settings"
                        className="flex w-full cursor-pointer items-center gap-3 rounded-3xl px-3.5 py-1.5 text-left text-[0.8125rem] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                        <i className="bi bi-gear w-5.5 shrink-0 text-center text-base text-slate-500" aria-hidden="true" />
                        <span>Calendar Settings</span>
                    </button>
                </div>
            </aside>
        </>
    );
};
