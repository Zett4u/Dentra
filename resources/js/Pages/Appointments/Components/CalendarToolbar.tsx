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
    connectionStatus?: 'live' | 'reconnecting' | 'offline' | 'synchronizing';
    onReconnect?: () => void;
    onPrint?: () => void;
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
    connectionStatus,
    onReconnect,
    onPrint,
}) => {
    const searchRef = React.useRef<HTMLInputElement>(null);
    const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);
    const [mobilePickerOpen, setMobilePickerOpen] = React.useState(false);

    // Close mobile month picker drawer on tap outside
    React.useEffect(() => {
        if (!mobilePickerOpen) return;
        const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
            const target = e.target as HTMLElement | null;
            if (
                target?.closest('#mobileMonthPickerDrawer') ||
                target?.closest('[data-testid="mobileMonthDropdownToggle"]')
            ) {
                return;
            }
            setMobilePickerOpen(false);
        };
        document.addEventListener('mousedown', handleOutsideClick);
        document.addEventListener('touchstart', handleOutsideClick, { passive: true });
        return () => {
            document.removeEventListener('mousedown', handleOutsideClick);
            document.removeEventListener('touchstart', handleOutsideClick);
        };
    }, [mobilePickerOpen]);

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

    // Google Calendar & Legacy V1 Mobile Month Title (e.g. "Oct 2026", "Mar 2027")
    const mobileDisplayTitle = React.useMemo(() => {
        if (currentDate) {
            const parts = currentDate.split('-');
            if (parts.length >= 2 && parts[0] && parts[1]) {
                const year = parseInt(parts[0], 10);
                const month = parseInt(parts[1], 10) - 1;
                const d = new Date(year, month, parts[2] ? parseInt(parts[2], 10) : 1);
                if (!isNaN(d.getTime())) {
                    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                }
            }
        }
        return title;
    }, [currentDate, title]);

    return (
        <div
            className="flex flex-col shrink-0 border-b border-slate-200 bg-white"
            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
            <div
                className="relative flex h-[52px] min-h-[52px] shrink-0 items-center justify-between gap-1.5 px-2.5 md:h-auto md:gap-2 md:px-3 md:py-2 lg:gap-3.5 lg:px-5 lg:py-3"
                title={`Authoritative Clinic Timezone: ${timezone}`}
            >
                {/* Left: sidebar toggle, create, today, arrows, title */}
                <div className="flex min-w-0 items-center gap-1.5 md:gap-1.5 lg:gap-3">
                    <button
                        type="button"
                        data-testid="btnSidebarToggle"
                        onClick={onToggleSidebar}
                        className={`hidden lg:inline-flex ${iconBtn}`}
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

                    {/* Desktop Dynamic Date Title */}
                    <h2
                        data-testid="calendar-header-title"
                        className="m-0 hidden truncate text-[1.15rem] font-extrabold tracking-[-0.02em] text-[#122a50] md:inline-block lg:text-[1.35rem] shrink-0 min-w-[120px]"
                    >
                        {title}
                    </h2>

                    {/* Real-time SSE Connection Status Badge */}
                    {connectionStatus && (
                        <div
                            data-testid="calendar-connection-indicator"
                            data-status={connectionStatus}
                            className={[
                                'hidden items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-[11px] font-bold select-none transition-colors md:inline-flex lg:px-2.5',
                                connectionStatus === 'live'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : connectionStatus === 'synchronizing'
                                        ? 'border-sky-200 bg-sky-50 text-sky-800'
                                        : connectionStatus === 'reconnecting'
                                            ? 'border-amber-200 bg-amber-50 text-amber-800 animate-pulse'
                                            : 'border-slate-300 bg-slate-100 text-slate-700',
                            ].join(' ')}
                            title={
                                connectionStatus === 'live'
                                    ? 'Real-time multi-user calendar active'
                                    : connectionStatus === 'synchronizing'
                                        ? 'Synchronizing latest calendar events...'
                                        : connectionStatus === 'reconnecting'
                                            ? 'Reconnecting to live calendar stream...'
                                            : 'Live updates offline. Click to reconnect.'
                            }
                        >
                            <span className="relative flex h-2 w-2">
                                {connectionStatus === 'live' && (
                                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                )}
                                <span
                                    className={[
                                        'relative inline-flex h-2 w-2 rounded-full',
                                        connectionStatus === 'live'
                                            ? 'bg-emerald-500'
                                            : connectionStatus === 'synchronizing'
                                                ? 'bg-sky-500'
                                                : connectionStatus === 'reconnecting'
                                                    ? 'bg-amber-500'
                                                    : 'bg-slate-400',
                                    ].join(' ')}
                                />
                            </span>
                            <span className="hidden capitalize lg:inline">{connectionStatus}</span>
                            {connectionStatus === 'offline' && onReconnect && (
                                <button
                                    type="button"
                                    onClick={onReconnect}
                                    className="ml-1 hidden cursor-pointer text-[10px] underline hover:text-slate-900 lg:inline"
                                >
                                    Reconnect
                                </button>
                            )}
                        </div>
                    )}

                    {/* Google Calendar Mobile Month Dropdown Toggle (Screenshot 4: [ Mar 2027 ▲ ]) */}
                    <button
                        type="button"
                        data-testid="mobileMonthDropdownToggle"
                        onClick={() => setMobilePickerOpen((prev) => !prev)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100/90 px-2.5 py-1 text-sm font-bold text-[#122a50] transition hover:bg-slate-200/80 active:scale-95 md:hidden"
                        aria-label="Toggle Month Picker"
                    >
                        <span data-testid="calendar-header-title-mobile" className="truncate">{mobileDisplayTitle}</span>
                        <i
                            className={`bi ${mobilePickerOpen ? 'bi-caret-up-fill text-[#122a50]' : 'bi-caret-down-fill text-slate-500'
                                } text-[0.65rem] transition-colors`}
                            aria-hidden="true"
                        />
                    </button>
                </div>

                {/* Mobile top-right action icons: Search & Google Calendar Today [30] badge (Legacy V1 single-row mobile toolbar) */}
                <div className="ml-auto flex shrink-0 items-center gap-1.5 md:hidden">
                    {connectionStatus && (
                        <span
                            data-testid="calendar-connection-indicator-mobile"
                            data-status={connectionStatus}
                            className="inline-flex items-center px-1"
                            title={`Connection: ${connectionStatus}`}
                        >
                            <span
                                className={[
                                    'h-2 w-2 rounded-full',
                                    connectionStatus === 'live'
                                        ? 'bg-emerald-500'
                                        : connectionStatus === 'synchronizing'
                                            ? 'bg-sky-500'
                                            : connectionStatus === 'reconnecting'
                                                ? 'bg-amber-500 animate-pulse'
                                                : 'bg-slate-400',
                                ].join(' ')}
                            />
                        </span>
                    )}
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

                {/* Mobile Search Overlay (only visible when mobileSearchOpen is true on mobile) */}
                {mobileSearchOpen && (
                    <div className="absolute inset-0 z-30 flex items-center bg-white px-2.5 md:hidden">
                        <div className="relative flex w-full items-center">
                            <i className="bi bi-search pointer-events-none absolute left-3 text-sm text-slate-400" aria-hidden="true" />
                            <input
                                ref={searchRef}
                                type="text"
                                data-testid="calendarSearchMobile"
                                value={searchQuery}
                                onChange={(e) => onSearchChange(e.target.value)}
                                placeholder="Search patient, procedure, doctor..."
                                aria-label="Search appointments"
                                autoComplete="off"
                                autoFocus
                                className="w-full rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] py-2 pl-9 pr-9 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[#2897b3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2897b3]/20"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => setMobileSearchOpen(false)}
                            className="ml-1 flex items-center justify-center rounded-md p-2 text-slate-500 hover:bg-slate-100"
                            aria-label="Close search"
                        >
                            <i className="bi bi-x-lg" aria-hidden="true" />
                        </button>
                    </div>
                )}

                {/* Google Calendar Mobile Month Dropdown Toggle (Screenshot 4: [ Mar 2027 ▲ ]) */}
                <button
                    type="button"
                    data-testid="mobileMonthDropdownToggle"
                    onClick={() => setMobilePickerOpen((prev) => !prev)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100/90 px-2.5 py-1 text-sm font-bold text-[#122a50] transition hover:bg-slate-200/80 active:scale-95 md:hidden"
                    aria-label="Toggle Month Picker"
                >
                    <span data-testid="calendar-header-title-mobile" className="truncate">{mobileDisplayTitle}</span>
                    <i
                        className={`bi ${mobilePickerOpen ? 'bi-caret-up-fill text-[#122a50]' : 'bi-caret-down-fill text-slate-500'
                            } text-[0.65rem] transition-colors`}
                        aria-hidden="true"
                    />
                </button>
            </div>

            {/* Mobile top-right action icons: Search & Google Calendar Today [30] badge (Legacy V1 single-row mobile toolbar) */}
            <div className="ml-auto flex shrink-0 items-center gap-1.5 md:hidden">
                {connectionStatus && (
                    <span
                        data-testid="calendar-connection-indicator-mobile"
                        data-status={connectionStatus}
                        className="inline-flex items-center px-1"
                        title={`Connection: ${connectionStatus}`}
                    >
                        <span
                            className={[
                                'h-2 w-2 rounded-full',
                                connectionStatus === 'live'
                                    ? 'bg-emerald-500'
                                    : connectionStatus === 'synchronizing'
                                        ? 'bg-sky-500'
                                        : connectionStatus === 'reconnecting'
                                            ? 'bg-amber-500 animate-pulse'
                                            : 'bg-slate-400',
                            ].join(' ')}
                        />
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => onViewChange(currentView === 'dayGridMonth' ? 'timeGridDay' : 'dayGridMonth')}
                    data-testid="calendar-view-toggle-mobile"
                    aria-label={currentView === 'dayGridMonth' ? 'Switch to Day Card View' : 'Switch to Month Grid View'}
                    title={currentView === 'dayGridMonth' ? 'Day Card View' : 'Month Grid View'}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-[#122a50] shadow-2xs hover:bg-slate-50 active:scale-95 transition-all"
                >
                    <i
                        className={`bi ${currentView === 'dayGridMonth' ? 'bi-view-list' : 'bi-calendar3'} text-xs text-[#0d9488]`}
                        aria-hidden="true"
                    />
                    <span>{currentView === 'dayGridMonth' ? 'Day' : 'Month'}</span>
                </button>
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

            {/* Mobile Search Overlay (only visible when mobileSearchOpen is true on mobile) */}
            {mobileSearchOpen && (
                <div className="absolute inset-0 z-30 flex items-center bg-white px-2.5 md:hidden">
                    <div className="relative flex w-full items-center">
                        <i className="bi bi-search pointer-events-none absolute left-3 text-sm text-slate-400" aria-hidden="true" />
                        <input
                            ref={searchRef}
                            type="text"
                            data-testid="calendarSearch"
                            value={searchQuery}
                            onChange={(e) => onSearchChange(e.target.value)}
                            placeholder="Search... (/)"
                            aria-label="Search appointments"
                            autoComplete="off"
                            className="w-full h-8 rounded-[8px] border border-slate-200 bg-slate-50/80 py-1 pl-8 pr-7 text-xs font-medium text-slate-800 placeholder:text-slate-400 transition hover:bg-white focus:border-[#2897b3] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#2897b3]/30"
                        />
                        <kbd className="pointer-events-none absolute right-2 hidden rounded-[3px] bg-slate-200/70 px-1 py-0.5 text-[0.65rem] font-bold leading-none text-slate-500 lg:inline">
                            /
                        </kbd>
                    </div>

                    {/* View switcher segmented control: Month / Week / Day / Agenda */}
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
                                    data-testid={`calendar-view-${v.view}`}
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

                    {onPrint && (
                        <button
                            type="button"
                            data-testid="btn-print-schedule"
                            onClick={onPrint}
                            className={iconBtn}
                            aria-label="Print appointment schedule"
                            title="Print Appointment Schedule"
                        >
                            <i className="bi bi-printer text-sm" aria-hidden="true" />
                        </button>
                    )}
                </div>

                {/* Google Calendar Mobile Integrated Month Picker Drawer (Legacy V1 & Screenshot 4 Reference) */}
            {mobilePickerOpen && (
                <div
                    id="mobileMonthPickerDrawer"
                    data-testid="mobileMonthPickerDrawer"
                    className="absolute top-full left-0 right-0 z-40 border-b border-slate-200 bg-white px-3 py-2.5 shadow-[0_8px_24px_-4px_rgba(15,23,42,0.14)] md:hidden transition-all duration-300"
                >
                    <MiniCalendar
                        variant="mobileDrawer"
                        selectedDate={currentDate}
                        appointmentDates={appointmentDates}
                        onSelectDate={(dateStr) => {
                            setMobilePickerOpen(false);
                            if (onSelectDate) onSelectDate(dateStr);
                            // On mobile, selecting a date cell drills down directly into Day View
                            if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                onViewChange('timeGridDay');
                            }
                        }}
                        onMonthChange={(year, month) => {
                            const padM = String(month + 1).padStart(2, '0');
                            const day = (currentDate && currentDate.split('-')[2]) || '01';
                            if (onSelectDate) onSelectDate(`${year}-${padM}-${day}`);
                        }}
                    />
                </div>
            )}
        </div>
        </div >
    );
};
