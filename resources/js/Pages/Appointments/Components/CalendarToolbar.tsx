import React from 'react';
import { MiniCalendar } from './MiniCalendar';

export type CalendarViewType = 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay' | 'listWeek';

interface CalendarToolbarProps {
    title: string;
    currentView: CalendarViewType;
    onViewChange: (view: CalendarViewType) => void;
    onPrev: () => void;
    onNext: () => void;
    onToday: () => void;
    onToggleSidebar: () => void;
    searchQuery: string;
    onSearchChange: (query: string) => void;
    timezone: string;
    canCreate: boolean;
    onNewAppointment: () => void;
    currentDate?: string;
    appointmentDates?: string[];
    onSelectDate?: (dateStr: string) => void;
}

const VIEWS: { view: CalendarViewType; label: string }[] = [
    { view: 'dayGridMonth', label: 'Month' },
    { view: 'timeGridWeek', label: 'Week' },
    { view: 'timeGridDay', label: 'Day' },
    { view: 'listWeek', label: 'Agenda' },
];

const iconBtnBase =
    'h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[9px] border border-slate-200 bg-white text-slate-600 transition hover:-translate-y-px hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50]';
const iconBtn = `inline-flex ${iconBtnBase}`;

export const CalendarToolbar: React.FC<CalendarToolbarProps> = ({
    title,
    currentView,
    onViewChange,
    onPrev,
    onNext,
    onToday,
    onToggleSidebar,
    searchQuery,
    onSearchChange,
    timezone,
    canCreate,
    onNewAppointment,
    currentDate,
    appointmentDates = [],
    onSelectDate,
}) => {
    const searchRef = React.useRef<HTMLInputElement>(null);
    const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);
    const [mobilePickerOpen, setMobilePickerOpen] = React.useState(false);

    // Legacy V1 shortcut: "/" focuses the universal search
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            const typing =
                el &&
                (el.tagName === 'INPUT' ||
                    el.tagName === 'TEXTAREA' ||
                    el.tagName === 'SELECT' ||
                    el.isContentEditable);
            if (e.key === '/' && !typing) {
                e.preventDefault();
                setMobileSearchOpen(true);
                searchRef.current?.focus();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const todayNum = new Date().getDate();

    return (
        <div
            className="relative flex h-[52px] min-h-[52px] shrink-0 items-center justify-between gap-1.5 border-b border-slate-200 bg-white px-2.5 md:h-auto md:gap-2 md:px-3 md:py-2 lg:gap-3.5 lg:px-5 lg:py-3"
            title={`Authoritative Clinic Timezone: ${timezone}`}
        >
            {/* Left: sidebar toggle, create, today, arrows, title */}
            <div className="flex min-w-0 items-center gap-1.5 md:gap-1.5 lg:gap-3">
                <button
                    type="button"
                    onClick={onToggleSidebar}
                    className={iconBtn}
                    aria-label="Toggle Sidebar Menu"
                    title="Main Menu"
                >
                    <i className="bi bi-list text-xl" aria-hidden="true" />
                </button>

                {canCreate && (
                    <button
                        type="button"
                        onClick={onNewAppointment}
                        data-testid="btnNewAppointment"
                        className={`hidden md:inline-flex ${iconBtnBase}`}
                        aria-label="New Appointment"
                        title="New Appointment"
                    >
                        <i className="bi bi-plus-lg text-base text-slate-600" aria-hidden="true" />
                    </button>
                )}

                <button
                    type="button"
                    onClick={onToday}
                    className="hidden cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[0.8125rem] font-bold text-[#122a50] transition hover:-translate-y-px hover:border-slate-300 hover:bg-slate-50 md:inline-flex lg:px-4"
                    title="Jump to current date"
                >
                    Today
                </button>

                <div className="hidden items-center gap-1 md:inline-flex lg:gap-1.5">
                    <button type="button" onClick={onPrev} className={iconBtn} aria-label="Previous period">
                        <i className="bi bi-chevron-left" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={onNext} className={iconBtn} aria-label="Next period">
                        <i className="bi bi-chevron-right" aria-hidden="true" />
                    </button>
                </div>

                <h2
                    data-testid="calendar-header-title"
                    onClick={() => {
                        if (typeof window !== 'undefined' && window.innerWidth < 768) {
                            setMobilePickerOpen((prev) => !prev);
                        }
                    }}
                    className="m-0 inline-flex cursor-pointer items-center gap-1 truncate text-[1.05rem] font-bold tracking-[-0.02em] text-[#122a50] md:cursor-default md:text-[1.15rem] md:font-extrabold lg:text-[1.35rem]"
                >
                    <span className="truncate">{title}</span>
                    <i
                        className={`bi bi-caret-down-fill text-[0.55rem] text-slate-500 transition-transform md:hidden ${
                            mobilePickerOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                    />
                </h2>
            </div>

            {/* Mobile top-right action icons: Search & Google Calendar Today [30] badge (Legacy V1 single-row mobile toolbar) */}
            <div className="ml-auto flex shrink-0 items-center gap-1.5 md:hidden">
                <button
                    type="button"
                    onClick={() => setMobileSearchOpen(true)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border-[1.5px] border-slate-200 bg-white text-slate-600"
                    aria-label="Search appointments"
                >
                    <i className="bi bi-search" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={onToday}
                    aria-label="Jump to today"
                    title="Jump to Today"
                    className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border-2 border-slate-800 bg-white shadow-2xs before:absolute before:-top-0.5 before:left-1.5 before:right-1.5 before:h-[3px] before:rounded-xs before:bg-[#c5a059]"
                >
                    <span className="text-[0.82rem] font-extrabold leading-none text-[#122a50]">{todayNum}</span>
                </button>
            </div>

            {/* Center: universal spotlight search (rounded-[10px] per Legacy V1, inline on >=1024px) */}
            <div
                className={[
                    'min-w-0 flex-1 justify-center px-2 lg:flex lg:max-w-xl lg:px-4',
                    mobileSearchOpen
                        ? 'absolute inset-0 z-30 flex items-center bg-white px-2.5 lg:static lg:bg-transparent'
                        : 'hidden',
                ].join(' ')}
            >
                <div className="relative flex w-full max-w-[360px] items-center">
                    <i className="bi bi-search pointer-events-none absolute left-3 text-sm text-slate-400" aria-hidden="true" />
                    <input
                        ref={searchRef}
                        type="text"
                        data-testid="calendarSearch"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search patient, procedure, doctor... (/)"
                        aria-label="Search appointments"
                        autoComplete="off"
                        className="w-full rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] py-2 pl-9 pr-9 text-[0.8125rem] font-medium text-slate-800 placeholder:text-slate-400 focus:border-[#2897b3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2897b3]/20"
                    />
                    <kbd className="pointer-events-none absolute right-2.5 hidden rounded-[4px] bg-[#e2e8f0] px-1.5 py-0.5 text-[0.7rem] font-bold leading-none text-[#64748b] lg:inline">
                        /
                    </kbd>
                </div>
                <button
                    type="button"
                    onClick={() => setMobileSearchOpen(false)}
                    className="ml-1 flex items-center justify-center rounded-md p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
                    aria-label="Close search"
                >
                    <i className="bi bi-x-lg" aria-hidden="true" />
                </button>
            </div>

            {/* Right: view selector (Desktop & Tablet >= 768px inline; on Mobile < 768px views live inside the slide-out sidebar drawer matching Legacy V1) */}
            <div className="ml-auto hidden shrink-0 items-center justify-end gap-2 md:flex">
                <button
                    type="button"
                    onClick={() => setMobileSearchOpen(true)}
                    className={`hidden md:inline-flex lg:hidden ${iconBtnBase}`}
                    aria-label="Search appointments"
                    title="Search appointments (/)"
                >
                    <i className="bi bi-search text-sm" aria-hidden="true" />
                </button>
                <div
                    className="inline-flex justify-start gap-0.5 rounded-[10px] border border-slate-200 bg-slate-100 p-[3px]"
                    role="tablist"
                    aria-label="Calendar view switcher"
                >
                    {VIEWS.map((v) => {
                        const active = currentView === v.view;
                        return (
                            <button
                                key={v.view}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => onViewChange(v.view)}
                                className={[
                                    'cursor-pointer rounded-[7px] px-2.5 py-1.5 text-center text-xs font-bold transition lg:px-3.5 lg:text-[0.8125rem]',
                                    active
                                        ? 'bg-[#122a50] text-white shadow-[0_2px_6px_rgba(18,42,80,0.25)]'
                                        : 'text-slate-600 hover:text-[#122a50]',
                                ].join(' ')}
                            >
                                {v.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Mobile Month Picker Drawer */}
            {mobilePickerOpen && (
                <div
                    id="mobileMonthPickerDrawer"
                    data-testid="mobileMonthPickerDrawer"
                    className="absolute top-full left-0 right-0 z-40 border-b border-slate-200 bg-white p-2.5 shadow-xl md:hidden"
                >
                    <MiniCalendar
                        selectedDate={currentDate}
                        appointmentDates={appointmentDates}
                        onSelectDate={(dateStr) => {
                            setMobilePickerOpen(false);
                            if (onSelectDate) onSelectDate(dateStr);
                        }}
                    />
                </div>
            )}
        </div>
    );
};
