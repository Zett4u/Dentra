import React from 'react';
import { MiniCalendar } from './MiniCalendar';
import { ExpandableSearchBar } from '@/Components/ui/ExpandableSearchBar';
import { useIsMobile } from '@/hooks/useIsMobile';
import type { CalendarPatientOption } from './PatientAllAppointmentsView';

export type CalendarViewType = 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay' | 'listWeek' | 'directory';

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
    isSearchExpanded?: boolean;
    onSearchExpandedChange?: (expanded: boolean) => void;
    patientSuggestions?: CalendarPatientOption[];
    isSearchingPatients?: boolean;
    patientSearchError?: string | null;
    onRetryPatientSearch?: () => void;
    onSelectPatient?: (patient: CalendarPatientOption) => void;
    onClearSearch?: () => void;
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
    { view: 'directory', label: 'Directory' },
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
    isSearchExpanded: controlledSearchExpanded,
    onSearchExpandedChange,
    patientSuggestions = [],
    isSearchingPatients = false,
    patientSearchError = null,
    onRetryPatientSearch,
    onSelectPatient,
    onClearSearch,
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
    const isMobile = useIsMobile(768);
    const [mobilePickerOpen, setMobilePickerOpen] = React.useState(false);
    const [internalSearchExpanded, setInternalSearchExpanded] = React.useState(false);
    const [activeSuggestionIndex, setActiveSuggestionIndex] = React.useState<number>(-1);
    const searchRegionRef = React.useRef<HTMLDivElement>(null);

    const searchExpanded =
        controlledSearchExpanded !== undefined ? controlledSearchExpanded : internalSearchExpanded;

    const setSearchExpanded = React.useCallback(
        (next: boolean) => {
            if (controlledSearchExpanded === undefined) {
                setInternalSearchExpanded(next);
            }
            onSearchExpandedChange?.(next);
            if (next) {
                setMobilePickerOpen(false);
            }
        },
        [controlledSearchExpanded, onSearchExpandedChange]
    );

    const closeSearchTakeover = React.useCallback(() => {
        setActiveSuggestionIndex(-1);
        onSearchChange('');
        onClearSearch?.();
        setSearchExpanded(false);
    }, [onSearchChange, onClearSearch, setSearchExpanded]);

    React.useEffect(() => {
        setActiveSuggestionIndex(-1);
    }, [patientSuggestions, searchQuery]);

    const handleSearchKeyDown = React.useCallback(
        (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeSearchTakeover();
                return;
            }
            if (!searchExpanded || isSearchingPatients || patientSuggestions.length === 0) {
                return;
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveSuggestionIndex((prev) =>
                    prev < patientSuggestions.length - 1 ? prev + 1 : 0
                );
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveSuggestionIndex((prev) =>
                    prev > 0 ? prev - 1 : patientSuggestions.length - 1
                );
            } else if (e.key === 'Enter') {
                const idx = activeSuggestionIndex >= 0 ? activeSuggestionIndex : 0;
                const targetPatient = patientSuggestions[idx];
                if (targetPatient) {
                    e.preventDefault();
                    setActiveSuggestionIndex(-1);
                    onSelectPatient?.(targetPatient);
                }
            }
        },
        [
            searchExpanded,
            isSearchingPatients,
            patientSuggestions,
            activeSuggestionIndex,
            onSelectPatient,
            closeSearchTakeover,
        ]
    );

    // Close suggestions / collapse search on outside click when search takeover is open
    React.useEffect(() => {
        if (!searchExpanded) return;
        const handleOutside = (e: MouseEvent | TouchEvent) => {
            if (searchRegionRef.current && !searchRegionRef.current.contains(e.target as Node)) {
                setSearchExpanded(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('touchstart', handleOutside, { passive: true });
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('touchstart', handleOutside);
        };
    }, [searchExpanded, setSearchExpanded]);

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

    const showSuggestions = searchExpanded && searchQuery.trim() !== '';

    return (
        <div
            ref={searchRegionRef}
            data-search-expanded={searchExpanded ? 'true' : 'false'}
            className="relative flex flex-col shrink-0 border-b border-slate-200 bg-white max-w-full"
            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
            <div
                className="relative flex h-[52px] min-h-[52px] shrink-0 items-center justify-between gap-1.5 px-2.5 md:h-auto md:gap-2 md:px-3 md:py-2 lg:gap-3.5 lg:px-5 lg:py-3 min-w-0"
                title={`Authoritative Clinic Timezone: ${timezone}`}
            >
                {/* Left: sidebar toggle, create, today, arrows, title (hidden cleanly during header search takeover) */}
                {!searchExpanded && (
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

                    {/* Google Calendar Mobile Month Dropdown Toggle */}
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
                )}

                {/* Search + View controls: renders one active ExpandableSearchBar per breakpoint to avoid dual-DOM focus conflicts */}
                {isMobile ? (
                    <div
                        data-testid="calendar-mobile-search-bar"
                        onKeyDown={handleSearchKeyDown}
                        className={`flex min-w-0 items-center gap-1.5 ${searchExpanded ? 'flex-1 w-full' : 'ml-auto shrink-0'}`}
                    >
                        {connectionStatus && !searchExpanded && (
                            <span
                                data-testid="calendar-connection-indicator-mobile"
                                data-status={connectionStatus}
                                className="hidden"
                                title={`Connection: ${connectionStatus}`}
                            />
                        )}
                        {!searchExpanded && (
                            <button
                                type="button"
                                data-testid="btn-mobile-directory-toggle"
                                onClick={() => onViewChange(currentView === 'directory' ? 'dayGridMonth' : 'directory')}
                                aria-pressed={currentView === 'directory'}
                                title={currentView === 'directory' ? 'Back to Calendar Grid' : 'All Appointments List'}
                                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-bold transition ${
                                    currentView === 'directory'
                                        ? 'border-[#122a50] bg-[#122a50] text-white'
                                        : 'border-slate-200 bg-white text-[#122a50] hover:bg-slate-50'
                                }`}
                            >
                                <i className="bi bi-card-checklist text-xs" aria-hidden="true" />
                                <span>{currentView === 'directory' ? 'Grid' : 'List'}</span>
                            </button>
                        )}
                        <div className={searchExpanded ? 'min-w-0 flex-1' : 'shrink-0'}>
                            <ExpandableSearchBar
                                testId="calendarSearchMobile"
                                placeholder="Search name, chart #, phone..."
                                value={searchQuery}
                                onChange={onSearchChange}
                                onClear={onClearSearch}
                                isExpanded={searchExpanded}
                                onExpandedChange={setSearchExpanded}
                                autoCollapseOnBlur={false}
                                fullWidth={searchExpanded}
                                expandedWidth="100%"
                                size="sm"
                                shortcutKey="/"
                                expandDirection={searchExpanded ? 'none' : 'left'}
                            />
                        </div>
                        {searchExpanded ? (
                            <button
                                type="button"
                                data-testid="calendar-search-close"
                                onClick={closeSearchTakeover}
                                aria-label="Close patient search"
                                className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                            >
                                Cancel
                            </button>
                        ) : (
                            <button
                                type="button"
                                data-testid="btn-mobile-today-shortcut"
                                onClick={onToday}
                                aria-label="Jump to today"
                                title="Jump to Today"
                                className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-slate-800 bg-white shadow-2xs before:absolute before:-top-0.5 before:left-1.5 before:right-1.5 before:h-[3px] before:rounded-xs before:bg-[#c5a059]"
                            >
                                <span className="text-[0.82rem] font-extrabold leading-none text-[#122a50]">{todayNum}</span>
                            </button>
                        )}
                    </div>
                ) : (
                    <div
                        className={`relative z-10 flex min-w-0 items-center gap-2.5 ${
                            searchExpanded ? 'flex-1 w-full justify-between' : 'ml-auto shrink-0 justify-end'
                        }`}
                    >
                        <div
                            onKeyDown={handleSearchKeyDown}
                            className={searchExpanded ? 'flex min-w-0 flex-1 items-center gap-2' : 'flex items-center'}
                        >
                            <ExpandableSearchBar
                                testId="calendarSearch"
                                placeholder="Search name, chart #, phone... (/)"
                                value={searchQuery}
                                onChange={onSearchChange}
                                onClear={onClearSearch}
                                isExpanded={searchExpanded}
                                onExpandedChange={setSearchExpanded}
                                autoCollapseOnBlur={false}
                                fullWidth={searchExpanded}
                                expandedWidth="100%"
                                size="sm"
                                shortcutKey="/"
                                expandDirection={searchExpanded ? 'none' : 'left'}
                            />
                            {searchExpanded && (
                                <button
                                    type="button"
                                    data-testid="calendar-search-close"
                                    onClick={closeSearchTakeover}
                                    aria-label="Close patient search"
                                    className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 hover:text-[#122a50]"
                                >
                                    <i className="bi bi-x-lg text-[10px]" aria-hidden="true" />
                                    <span>Close</span>
                                </button>
                            )}
                        </div>

                        {/* View switcher segmented control: kept on lg+ during search if space permits, hidden on compact tablet takeover */}
                        <div
                            className={`${searchExpanded ? 'hidden lg:inline-flex' : 'inline-flex'} shrink-0 justify-start gap-0.5 rounded-[10px] border border-slate-200 bg-slate-100 p-[3px]`}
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
                                            'cursor-pointer rounded-[7px] px-2 py-1.5 text-center text-[11px] font-bold transition lg:px-3 lg:text-[0.8125rem] whitespace-nowrap',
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

                        {onPrint && !searchExpanded && (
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
                )}

                {/* Compact Patient Suggestions Popover Dropdown */}
                {showSuggestions && (
                    <div
                        data-testid="calendar-patient-suggestions"
                        role="listbox"
                        aria-label="Patient search suggestions"
                        className="absolute top-full left-2 right-2 z-50 mt-1 max-h-[42vh] sm:max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg ring-1 ring-slate-900/5 md:left-3 md:right-auto md:w-full md:max-w-lg lg:left-5"
                    >
                        {isSearchingPatients ? (
                            <div
                                data-testid="calendar-patient-suggestions-loading"
                                className="flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-600"
                            >
                                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#122a50] border-t-transparent" />
                                <span>Searching patients...</span>
                            </div>
                        ) : patientSearchError ? (
                            <div
                                data-testid="calendar-patient-suggestions-error"
                                className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs text-rose-700"
                            >
                                <span className="font-semibold">{patientSearchError}</span>
                                {onRetryPatientSearch && (
                                    <button
                                        type="button"
                                        onClick={onRetryPatientSearch}
                                        className="cursor-pointer rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-bold text-rose-800 hover:bg-rose-100"
                                    >
                                        Retry
                                    </button>
                                )}
                            </div>
                        ) : patientSuggestions.length === 0 ? (
                            <div
                                data-testid="calendar-patient-suggestions-empty"
                                className="px-3 py-3 text-center text-xs font-medium text-slate-500"
                            >
                                No matching patients found for &ldquo;{searchQuery.trim()}&rdquo;.
                            </div>
                        ) : (
                            <div className="divide-y divide-slate-100 py-0.5">
                                <div className="flex items-center justify-between px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70">
                                    <span>Select a patient</span>
                                    <span className="hidden sm:inline font-medium normal-case text-slate-400">
                                        &uarr;&darr; navigate &bull; Enter select
                                    </span>
                                </div>
                                {patientSuggestions.map((patient, idx) => {
                                    const isActive = idx === activeSuggestionIndex;
                                    return (
                                        <button
                                            key={patient.id}
                                            type="button"
                                            role="option"
                                            aria-selected={isActive}
                                            data-testid={`calendar-patient-suggestion-${patient.id}`}
                                            onMouseEnter={() => setActiveSuggestionIndex(idx)}
                                            onClick={() => {
                                                setActiveSuggestionIndex(-1);
                                                onSelectPatient?.(patient);
                                            }}
                                            className={`flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2.5 px-3 py-1.5 text-left transition ${
                                                isActive
                                                    ? 'bg-sky-50/90 ring-1 ring-inset ring-sky-200'
                                                    : 'hover:bg-slate-50'
                                            }`}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-[13px] font-bold text-[#122a50] leading-snug">
                                                    {patient.name}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 leading-tight">
                                                    {patient.chart_number && (
                                                        <span className="font-mono font-semibold text-slate-600">
                                                            #{patient.chart_number}
                                                        </span>
                                                    )}
                                                    {patient.masked_phone && (
                                                        <span>&bull; {patient.masked_phone}</span>
                                                    )}
                                                </div>
                                            </div>
                                            <span className="shrink-0 text-[11px] font-bold text-[#0d9488] whitespace-nowrap">
                                                View Visits <i className="bi bi-chevron-right text-[10px]" aria-hidden="true" />
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* Google Calendar Mobile Integrated Month Picker Drawer */}
                {mobilePickerOpen && !searchExpanded && (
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
        </div>
    );
};
