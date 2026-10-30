import React from 'react';

export type CalendarViewType = 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay' | 'listWeek';

interface DentistOption {
    id: number;
    name: string;
    specialization: string;
    license_number: string;
}

interface CalendarToolbarProps {
    title: string;
    currentView: CalendarViewType;
    onViewChange: (view: CalendarViewType) => void;
    onPrev: () => void;
    onNext: () => void;
    onToday: () => void;
    dentists: DentistOption[];
    selectedDentistId: number;
    onDentistChange: (dentistId: number) => void;
    branchName: string;
    timezone: string;
    canCreate: boolean;
    onNewAppointment: () => void;
}

export const CalendarToolbar: React.FC<CalendarToolbarProps> = ({
    title,
    currentView,
    onViewChange,
    onPrev,
    onNext,
    onToday,
    dentists,
    selectedDentistId,
    onDentistChange,
    branchName,
    timezone,
    canCreate,
    onNewAppointment,
}) => {
    return (
        <div className="bg-white border-b border-slate-200 p-2.5 sm:p-4 flex flex-col gap-2.5 sm:gap-3">
            {/* Top Row: Date Navigation, Title & Primary Booking Action */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 w-full">
                {/* 1. Navigation Controls */}
                <div className="order-1 flex items-center gap-1 sm:gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={onToday}
                        className="min-h-9 px-2.5 sm:px-3 py-1.5 rounded-full border border-slate-300 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 transition shadow-2xs cursor-pointer shrink-0"
                        title="Jump to current date"
                    >
                        Today
                    </button>

                    <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={onPrev}
                            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:text-[#0e2238] hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                            aria-label="Previous period"
                        >
                            <i className="bi bi-chevron-left text-xs" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={onNext}
                            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:text-[#0e2238] hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                            aria-label="Next period"
                        >
                            <i className="bi bi-chevron-right text-xs" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* 2. Active Period Title (full-width second line on <768px, inline center-left on >=768px) */}
                <div className="order-3 md:order-2 w-full md:w-auto md:flex-1 min-w-0 flex items-center justify-between md:justify-start gap-2 pt-0.5 md:pt-0">
                    <h2
                        data-testid="calendar-header-title"
                        className="text-base sm:text-xl font-extrabold text-[#0e2238] tracking-tight truncate w-full md:w-auto"
                    >
                        {title}
                    </h2>
                </div>

                {/* 3. Right: Branch badge (xl+) & New Appointment Button */}
                <div className="order-2 md:order-3 flex items-center gap-2 shrink-0">
                    <span
                        className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
                        title={`Authoritative Clinic Timezone: ${timezone}`}
                    >
                        <i className="bi bi-geo-alt-fill text-amber-700 text-[11px]" aria-hidden="true" />
                        <span>{branchName}</span>
                    </span>

                    {canCreate && (
                        <button
                            type="button"
                            onClick={onNewAppointment}
                            data-testid="btnNewAppointment"
                            className="min-h-9 inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#c5a059] hover:bg-[#b89249] text-slate-950 text-xs font-bold shadow-xs transition cursor-pointer"
                        >
                            <i className="bi bi-plus-lg text-sm" aria-hidden="true" />
                            <span>New Appointment</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Bottom Row: View Switcher Segmented Control & Practitioner Filter */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
                {/* View Switcher Segmented Control */}
                <div
                    className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1 text-xs font-semibold w-full sm:w-auto justify-between sm:justify-start"
                    role="tablist"
                    aria-label="Calendar view switcher"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'dayGridMonth'}
                        onClick={() => onViewChange('dayGridMonth')}
                        className={`min-h-8 flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'dayGridMonth'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-700 hover:text-[#122a50] hover:bg-slate-200/60'
                        }`}
                    >
                        Month
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'timeGridWeek'}
                        onClick={() => onViewChange('timeGridWeek')}
                        className={`min-h-8 flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'timeGridWeek'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-700 hover:text-[#122a50] hover:bg-slate-200/60'
                        }`}
                    >
                        Week
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'timeGridDay'}
                        onClick={() => onViewChange('timeGridDay')}
                        className={`min-h-8 flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'timeGridDay'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-700 hover:text-[#122a50] hover:bg-slate-200/60'
                        }`}
                    >
                        Day
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'listWeek'}
                        onClick={() => onViewChange('listWeek')}
                        className={`min-h-8 flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-1.5 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'listWeek'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-700 hover:text-[#122a50] hover:bg-slate-200/60'
                        }`}
                    >
                        Agenda
                    </button>
                </div>

                {/* Practitioner Filter Dropdown */}
                <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
                    <label htmlFor="calendarDentistFilter" className="text-xs font-semibold text-slate-700 shrink-0">
                        Practitioner:
                    </label>
                    <select
                        id="calendarDentistFilter"
                        data-testid="calendarDentistFilter"
                        value={selectedDentistId}
                        onChange={(e) => onDentistChange(Number(e.target.value))}
                        className="min-h-9 min-w-0 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-transparent transition flex-1 sm:flex-initial sm:max-w-[260px] truncate"
                    >
                        <option value={0}>All Practitioners</option>
                        {dentists.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.name} ({d.specialization})
                            </option>
                        ))}
                    </select>
                </div>
            </div>
        </div>
    );
};
