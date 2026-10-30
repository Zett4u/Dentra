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
        <div className="bg-white border-b border-slate-200 p-3 sm:p-4 flex flex-col gap-3">
            {/* Top Row: Date Navigation & Primary Booking Action */}
            <div className="flex items-center justify-between gap-2 w-full">
                {/* Left: Navigation and Date Title */}
                <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
                    <button
                        type="button"
                        onClick={onToday}
                        className="px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full border border-slate-300 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 transition shadow-2xs cursor-pointer shrink-0"
                        title="Jump to current date"
                    >
                        Today
                    </button>

                    <div className="inline-flex items-center gap-0.5 sm:gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={onPrev}
                            className="w-7 sm:w-8 h-7 sm:h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:text-[#0e2238] hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                            aria-label="Previous period"
                        >
                            <i className="bi bi-chevron-left text-xs" />
                        </button>
                        <button
                            type="button"
                            onClick={onNext}
                            className="w-7 sm:w-8 h-7 sm:h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:text-[#0e2238] hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                            aria-label="Next period"
                        >
                            <i className="bi bi-chevron-right text-xs" />
                        </button>
                    </div>

                    <h2
                        data-testid="calendar-header-title"
                        className="text-sm sm:text-xl font-extrabold text-[#0e2238] tracking-tight truncate ml-1"
                    >
                        {title}
                    </h2>
                </div>

                {/* Right: Branch badge & New Appointment Button */}
                <div className="flex items-center gap-2 shrink-0">
                    <span
                        className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
                        title={`Authoritative Clinic Timezone: ${timezone}`}
                    >
                        <i className="bi bi-geo-alt-fill text-amber-600 text-[11px]" />
                        <span>{branchName}</span>
                    </span>

                    {canCreate && (
                        <button
                            type="button"
                            onClick={onNewAppointment}
                            data-testid="btnNewAppointment"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#c5a059] hover:bg-[#b08c46] text-white text-xs font-bold shadow-xs transition hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
                        >
                            <i className="bi bi-plus-lg text-sm" />
                            <span className="hidden sm:inline">New Appointment</span>
                            <span className="sm:hidden">New</span>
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
                        className={`flex-1 sm:flex-initial px-3 py-1 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'dayGridMonth'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-600 hover:text-[#122a50] hover:bg-slate-200/50'
                        }`}
                    >
                        Month
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'timeGridWeek'}
                        onClick={() => onViewChange('timeGridWeek')}
                        className={`flex-1 sm:flex-initial px-3 py-1 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'timeGridWeek'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-600 hover:text-[#122a50] hover:bg-slate-200/50'
                        }`}
                    >
                        Week
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'timeGridDay'}
                        onClick={() => onViewChange('timeGridDay')}
                        className={`flex-1 sm:flex-initial px-3 py-1 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'timeGridDay'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-600 hover:text-[#122a50] hover:bg-slate-200/50'
                        }`}
                    >
                        Day
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={currentView === 'listWeek'}
                        onClick={() => onViewChange('listWeek')}
                        className={`flex-1 sm:flex-initial px-3 py-1 rounded-lg transition text-center cursor-pointer ${
                            currentView === 'listWeek'
                                ? 'bg-[#122a50] text-white font-bold shadow-2xs'
                                : 'text-slate-600 hover:text-[#122a50] hover:bg-slate-200/50'
                        }`}
                    >
                        Agenda
                    </button>
                </div>

                {/* Practitioner Filter Dropdown */}
                <div className="flex items-center gap-2 w-full sm:w-auto">
                    <label htmlFor="calendarDentistFilter" className="text-xs font-semibold text-slate-600 shrink-0">
                        Practitioner:
                    </label>
                    <select
                        id="calendarDentistFilter"
                        data-testid="calendarDentistFilter"
                        value={selectedDentistId}
                        onChange={(e) => onDentistChange(Number(e.target.value))}
                        className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-transparent transition flex-1 sm:flex-initial"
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
