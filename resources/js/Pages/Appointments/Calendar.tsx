import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import {
    CreateAppointmentModal,
    DentistOption,
    PatientOption,
    type BranchOption,
} from '@/Pages/Appointments/CreateAppointmentModal';
import {
    ClinicCalendar,
    CalendarHandle,
    type CalendarBusinessHoursEntry,
} from '@/Pages/Appointments/Components/ClinicCalendar';
import {
    CalendarToolbar,
    CalendarViewType,
} from '@/Pages/Appointments/Components/CalendarToolbar';
import {
    AppointmentQuickView,
} from '@/Pages/Appointments/Components/AppointmentQuickView';
import {
    MobileAgendaView,
} from '@/Pages/Appointments/Components/MobileAgendaView';
import { useIsMobile } from '@/hooks/useIsMobile';
import {
    CalendarSidebar,
    CALENDAR_STATUS_OPTIONS,
} from '@/Pages/Appointments/Components/CalendarSidebar';
import {
    CalendarEventProps,
} from '@/Pages/Appointments/Components/AppointmentEvent';
import {
    PatientAllAppointmentsView,
    type CalendarPatientOption,
    type PatientAppointmentItem,
    type PatientApptFilter,
    type PatientAppointmentsCounts,
    type PatientAppointmentsMeta,
} from '@/Pages/Appointments/Components/PatientAllAppointmentsView';
import {
    PATIENT_APPOINTMENT_DISPLAY_MODE_KEY,
    getDefaultSortForFilter,
    type AppointmentSortDir,
    type AppointmentSortField,
    type PatientAppointmentDisplayMode,
} from '@/Pages/Appointments/utils/patientAppointmentSort';
import { useRealtimeCalendar } from '@/Pages/Appointments/hooks/useRealtimeCalendar';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';

export interface CalendarAppointment extends CalendarEventProps {
    appointment_day: string;
    start?: string;
    end?: string;
}

export interface BranchHourlySlot {
    hour_key: string;
    label: string;
    short_label: string;
    start_at: string;
    end_at: string;
    used: number;
    capacity: number;
    remaining: number;
    available: boolean;
}

export interface BranchDayCapacity {
    appointment_day: string;
    branch_id: number;
    branch_name: string;
    timezone: string;
    max_appointments_per_hour: number;
    default_appointment_duration_minutes?: number;
    booking_interval_minutes?: number;
    is_day_open: boolean;
    is_blocked: boolean;
    blocked_reason?: string | null;
    hours: Record<string, BranchHourlySlot>;
}

export interface CalendarPageProps {
    tenant: {
        id: number;
        name: string;
    };
    branch: {
        id: number;
        name: string;
        timezone: string;
    };
    dentists: DentistOption[];
    patients: PatientOption[];
    procedureSuggestions?: string[];
    selectedDentistId: number;
    currentMonth: string; // "YYYY-MM"
    currentDate: string; // "YYYY-MM-DD"
    appointments: CalendarAppointment[];
    canCreate: boolean;
    isReadOnly: boolean;
    walkInsTodayCount?: number;
    branchCapacity?: BranchDayCapacity | null;
    authorizedBranches?: BranchOption[];
    flash?: {
        type?: string;
        message?: string;
        appointment_id?: number;
    };
}

export default function CalendarPage({
    tenant,
    branch,
    dentists,
    patients,
    procedureSuggestions,
    selectedDentistId,
    currentDate,
    appointments,
    canCreate,
    isReadOnly,
    walkInsTodayCount,
    branchCapacity,
    authorizedBranches,
    flash,
}: CalendarPageProps) {
    const sharedProps = usePage<SharedInertiaProps>().props;
    const isMobile = useIsMobile(768);
    const effectiveAccess = sharedProps.effectiveAccess;
    const effectiveReadOnly =
        isReadOnly ||
        Boolean(effectiveAccess?.is_read_only ?? sharedProps.navigation?.is_read_only ?? false);
    const effectiveCanCreate =
        !effectiveReadOnly &&
        Boolean(effectiveAccess ? effectiveAccess.actions?.appointments_create : canCreate);
    const effectiveCanReschedule =
        !effectiveReadOnly &&
        Boolean(
            effectiveAccess
                ? (effectiveAccess.actions?.canRescheduleAppointment ??
                    effectiveAccess.actions?.appointments_reschedule)
                : canCreate
        );
    const effectiveCanCancel =
        !effectiveReadOnly &&
        Boolean(
            effectiveAccess
                ? (effectiveAccess.actions?.canCancelAppointment ??
                    effectiveAccess.actions?.appointments_cancel)
                : canCreate
        );
    const effectiveCanManageStatus =
        !effectiveReadOnly &&
        Boolean(effectiveAccess ? effectiveAccess.actions?.appointments_manage_status : canCreate);
    const effectiveCanSendReminder =
        !effectiveReadOnly &&
        Boolean(
            effectiveAccess
                ? (effectiveAccess.actions?.canSendFollowUp ||
                    effectiveAccess.actions?.followup_send ||
                    effectiveAccess.actions?.canSendTransactionalEmail ||
                    effectiveAccess.actions?.appointments_manage_status)
                : canCreate
        );
    const effectiveCanCheckIn =
        !effectiveReadOnly &&
        Boolean(
            effectiveAccess
                ? (effectiveAccess.actions?.canCheckIn ?? effectiveAccess.actions?.queue_manage)
                : false
        );
    const effectiveRole =
        effectiveAccess?.role ?? sharedProps.tenant?.role ?? sharedProps.auth?.user?.role;
    const effectiveIsDoctor = effectiveRole === 'doctor';
    const effectiveCanStartVisit =
        !effectiveReadOnly &&
        effectiveIsDoctor &&
        Boolean(effectiveAccess?.is_verified_dentist ?? false);
    const currentUserId = sharedProps.auth?.user?.id;

    const calendarRef = useRef<CalendarHandle>(null);
    const activeRangeRef = useRef<{ start: string; end: string }>({ start: '', end: '' });
    const shouldFetchRangeRef = useRef<boolean>(false);
    const deepLinkedIdRef = useRef<number | null>(null);

    const [currentView, setCurrentView] = useState<CalendarViewType>(() => {
        if (typeof window === 'undefined') return 'dayGridMonth';
        const viewParam = (new URLSearchParams(window.location.search).get('view') || '').toLowerCase();
        if (viewParam === 'timegridday' || viewParam === 'day') return 'timeGridDay';
        if (viewParam === 'timegridweek' || viewParam === 'week') return 'timeGridWeek';
        if (viewParam === 'listweek' || viewParam === 'agenda') return 'listWeek';
        if (viewParam === 'directory' || viewParam === 'all') return 'directory';
        return 'dayGridMonth';
    });
    const lastGridViewRef = useRef<Exclude<CalendarViewType, 'directory'>>('dayGridMonth');
    const [rescheduleTicketId, setRescheduleTicketId] = useState<number | null>(() => {
        if (typeof window === 'undefined') return null;
        const raw = new URLSearchParams(window.location.search).get('reschedule_ticket_id');
        const parsed = raw ? parseInt(raw, 10) : NaN;
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    });
    const [title, setTitle] = useState<string>('Calendar');
    const [selectedDentistIds, setSelectedDentistIds] = useState<number[]>(
        selectedDentistId > 0 ? [selectedDentistId] : []
    );
    const [selectedStatuses, setSelectedStatuses] = useState<string[]>(
        CALENDAR_STATUS_OPTIONS.map((o) => o.key)
    );
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [isSearchExpanded, setIsSearchExpanded] = useState<boolean>(false);
    const [patientSuggestions, setPatientSuggestions] = useState<CalendarPatientOption[]>([]);
    const [isSearchingPatients, setIsSearchingPatients] = useState<boolean>(false);
    const [patientSearchError, setPatientSearchError] = useState<string | null>(null);
    const [patientSearchRetryNonce, setPatientSearchRetryNonce] = useState<number>(0);
    const [selectedSearchPatient, setSelectedSearchPatient] = useState<CalendarPatientOption | null>(null);
    const [patientAppts, setPatientAppts] = useState<PatientAppointmentItem[]>([]);
    const [patientApptsCounts, setPatientApptsCounts] = useState<PatientAppointmentsCounts>({
        all: 0,
        upcoming: 0,
        past: 0,
        cancelled: 0,
    });
    const [patientApptsMeta, setPatientApptsMeta] = useState<PatientAppointmentsMeta>({
        current_page: 1,
        last_page: 1,
        per_page: 20,
        total: 0,
    });
    const [patientApptFilter, setPatientApptFilter] = useState<PatientApptFilter>('all');
    const [patientApptSortField, setPatientApptSortField] = useState<AppointmentSortField>('date');
    const [patientApptSortDir, setPatientApptSortDir] = useState<AppointmentSortDir>('desc');
    const [hasExplicitSort, setHasExplicitSort] = useState<boolean>(false);
    const [patientApptsDisplayMode, setPatientApptsDisplayMode] = useState<PatientAppointmentDisplayMode>(() => {
        if (typeof window === 'undefined') return 'card';
        try {
            return window.localStorage.getItem(PATIENT_APPOINTMENT_DISPLAY_MODE_KEY) === 'list' ? 'list' : 'card';
        } catch {
            return 'card';
        }
    });
    const [patientApptsLoading, setPatientApptsLoading] = useState<boolean>(false);
    const [patientApptsLoadingMore, setPatientApptsLoadingMore] = useState<boolean>(false);
    const [patientApptsError, setPatientApptsError] = useState<string | null>(null);
    const patientApptsAbortRef = useRef<AbortController | null>(null);
    const patientApptsRequestSeqRef = useRef<number>(0);
    // Legacy V1: sidebar remembered via cookie on desktop (>=1024px), auto-collapsed on mobile & tablet portrait (<1024px)
    const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
        if (typeof window === 'undefined') return false;
        if (window.innerWidth < 1024) return true;
        return document.cookie.split('; ').includes('calendar_sidebar_collapsed=true');
    });
    // Server-side feed scope: a single doctor, otherwise all (multi-select is narrowed client-side)
    const dentistFilter = selectedDentistIds.length === 1 ? (selectedDentistIds[0] ?? 0) : 0;
    const [calendarAppointments, setCalendarAppointments] = useState<CalendarAppointment[]>(appointments);
    const [selectedAppointment, setSelectedAppointment] = useState<CalendarEventProps | null>(null);
    const [reschedulingAppointment, setReschedulingAppointment] = useState<CalendarEventProps | null>(null);
    const [duplicatingAppointment, setDuplicatingAppointment] = useState<CalendarEventProps | null>(null);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(() => {
        if (typeof window !== 'undefined' && effectiveCanCreate) {
            const params = new URLSearchParams(window.location.search);
            return Boolean(params.get('patient_id'));
        }
        return false;
    });
    const [activeDate, setActiveDate] = useState<string>(currentDate);
    const [selectedBranchId, setSelectedBranchId] = useState<number>(branch.id);
    const [dayCapacity, setDayCapacity] = useState<BranchDayCapacity | null>(branchCapacity ?? null);
    const capacityInitialMountRef = useRef<boolean>(true);
    const activeBranchObj = useMemo(
        () => authorizedBranches?.find((b) => b.id === selectedBranchId) ?? null,
        [authorizedBranches, selectedBranchId]
    );
    const activeDateRef = useRef<string>(activeDate);
    activeDateRef.current = activeDate;

    const currentViewRef = useRef<string>(currentView);
    currentViewRef.current = currentView;

    const [modalDefaultDate, setModalDefaultDate] = useState<string>(currentDate);
    const [modalDefaultSlot, setModalDefaultSlot] = useState<string>('');
    const [modalDefaultDentistId, setModalDefaultDentistId] = useState<number>(
        selectedDentistId || dentists[0]?.id || 0
    );
    const [successBanner, setSuccessBanner] = useState<string | null>(
        flash?.message || null
    );
    const [feedErrorBanner, setFeedErrorBanner] = useState<string | null>(null);
    const [walkInsCount, setWalkInsCount] = useState<number>(walkInsTodayCount ?? 0);
    const [isPrintMode, setIsPrintMode] = useState<boolean>(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return false;
        }
        return window.matchMedia('print').matches;
    });

    useEffect(() => {
        if (typeof window === 'undefined' || effectiveReadOnly) return;
        const params = new URLSearchParams(window.location.search);
        const rescheduleIdParam = params.get('reschedule_id');
        if (!rescheduleIdParam) return;
        const targetId = parseInt(rescheduleIdParam, 10);
        if (!Number.isFinite(targetId) || targetId <= 0) return;

        const match = calendarAppointments.find((a) => a.id === targetId);
        if (match) {
            setReschedulingAppointment(match as unknown as CalendarEventProps);
            setIsCreateModalOpen(true);
            params.delete('reschedule_id');
            const nextSearch = params.toString();
            window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
        }
    }, [calendarAppointments, effectiveReadOnly]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const mql = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
        const onMediaChange = (e: MediaQueryListEvent) => setIsPrintMode(e.matches);
        const onBeforePrint = () => setIsPrintMode(true);
        const onAfterPrint = () => setIsPrintMode(Boolean(mql?.matches));

        if (mql) {
            if (typeof mql.addEventListener === 'function') {
                mql.addEventListener('change', onMediaChange);
            } else if (typeof mql.addListener === 'function') {
                mql.addListener(onMediaChange);
            }
        }
        window.addEventListener('beforeprint', onBeforePrint);
        window.addEventListener('afterprint', onAfterPrint);

        return () => {
            if (mql) {
                if (typeof mql.removeEventListener === 'function') {
                    mql.removeEventListener('change', onMediaChange);
                } else if (typeof mql.removeListener === 'function') {
                    mql.removeListener(onMediaChange);
                }
            }
            window.removeEventListener('beforeprint', onBeforePrint);
            window.removeEventListener('afterprint', onAfterPrint);
        };
    }, []);

    const handlePrintSchedule = () => {
        setIsPrintMode(true);
        if (typeof window === 'undefined') return;
        window.requestAnimationFrame(() => {
            window.print();
        });
    };

    useEffect(() => {
        if (typeof walkInsTodayCount === 'number') {
            setWalkInsCount(walkInsTodayCount);
        }
    }, [walkInsTodayCount]);

    useEffect(() => {
        setCalendarAppointments(appointments);
    }, [appointments]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const rawApptId = params.get('appointment_id');
        if (!rawApptId) return;
        const parsedId = Number(rawApptId);
        if (!Number.isFinite(parsedId) || parsedId <= 0 || deepLinkedIdRef.current === parsedId) {
            return;
        }
        const match = calendarAppointments.find((a) => a.id === parsedId);
        if (match) {
            deepLinkedIdRef.current = parsedId;
            if (match.appointment_day) {
                setActiveDate(match.appointment_day);
                calendarRef.current?.gotoDate(match.appointment_day);
            }
            setSelectedAppointment(match);
        }
    }, [calendarAppointments]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const onResize = () => {
            if (window.innerWidth < 1024) {
                setSidebarCollapsed(true);
            } else {
                const cookieCollapsed = document.cookie
                    .split('; ')
                    .includes('calendar_sidebar_collapsed=true');
                setSidebarCollapsed(cookieCollapsed);
            }
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const fetchDayCapacity = useCallback(async (dateStr: string, branchIdParam: number) => {
        if (!dateStr || typeof window === 'undefined' || typeof window.fetch !== 'function') {
            return;
        }
        try {
            const url = `/app/calendar/capacity?appointment_day=${encodeURIComponent(dateStr)}&branch_id=${encodeURIComponent(String(branchIdParam))}`;
            const res = await fetch(url, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            if (!res) return;
            const parsed = await safeJson<{ success?: boolean; data?: BranchDayCapacity }>(res);
            if (parsed.ok && parsed.data?.success && parsed.data.data) {
                setDayCapacity(parsed.data.data);
            }
        } catch {
            // Non-blocking capacity strip refresh
        }
    }, []);

    useEffect(() => {
        if (capacityInitialMountRef.current) {
            capacityInitialMountRef.current = false;
            if (branchCapacity) {
                return;
            }
        }
        void fetchDayCapacity(activeDate, selectedBranchId);
    }, [activeDate, selectedBranchId, branchCapacity, fetchDayCapacity]);

    const fetchRangeEvents = async (
        startStr: string,
        endStr: string,
        dentistId: number,
        preserveBanner = false
    ) => {
        if (!startStr || !endStr || typeof window === 'undefined' || typeof window.fetch !== 'function') {
            return;
        }
        const startDate = startStr.split('T')[0] || startStr;
        const endDate = endStr.split('T')[0] || endStr;
        if (!preserveBanner) {
            setFeedErrorBanner(null);
        }

        try {
            const url = `/app/calendar/events?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}&dentist_id=${encodeURIComponent(String(dentistId))}&branch_id=${encodeURIComponent(String(selectedBranchId))}`;
            const res = await fetch(url, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            const parsed = await safeJson<Array<{ extendedProps?: CalendarAppointment }>>(res);

            if (parsed.status === 401 || parsed.status === 403) {
                setFeedErrorBanner('Your session or branch access expired while loading appointments. Please refresh or sign in again.');
                return;
            }

            if (!parsed.ok) {
                setFeedErrorBanner(
                    parsed.errorMessage || 'Unable to load calendar events for this date range. Please try again.'
                );
                return;
            }

            if (Array.isArray(parsed.data)) {
                const mapped: CalendarAppointment[] = parsed.data
                    .map((item) => item.extendedProps)
                    .filter((item): item is CalendarAppointment => Boolean(item && typeof item.id === 'number'));
                setCalendarAppointments(mapped);
            }
        } catch {
            setFeedErrorBanner('Network error while loading calendar events. Please check your connection.');
        }
    };

    // Real-Time Calendar SSE Hook
    const { connectionStatus, reconnect } = useRealtimeCalendar({
        tenantId: tenant?.id,
        branchId: branch?.id ?? sharedProps.branch?.id,
        onCalendarChanged: (event) => {
            if (event.change === 'walk_in.registered') {
                setWalkInsCount((prev) => prev + 1);
            }

            // Dentist filter optimization: if the user filtered by a specific dentist and the event is for another dentist, skip
            if (dentistFilter > 0 && event.dentistUserId && event.dentistUserId !== dentistFilter) {
                return;
            }

            const currentStart = activeRangeRef.current.start?.split('T')[0] || '';
            const currentEnd = activeRangeRef.current.end?.split('T')[0] || '';

            // If start/end range is known and dates are provided, only refetch if the visible range is affected
            let isAffected = true;
            if (currentStart && currentEnd && (event.previousDate || event.changeDate)) {
                const prevInRange = event.previousDate ? (event.previousDate >= currentStart && event.previousDate <= currentEnd) : false;
                const nextInRange = event.changeDate ? (event.changeDate >= currentStart && event.changeDate <= currentEnd) : false;
                isAffected = prevInRange || nextInRange;
            }

            if (isAffected) {
                if (activeRangeRef.current.start && activeRangeRef.current.end) {
                    fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
                } else {
                    router.reload({ only: ['appointments'] });
                }
            }
        },
        onResyncRequired: () => {
            if (activeRangeRef.current.start && activeRangeRef.current.end) {
                fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
            } else {
                router.reload({ only: ['appointments'] });
            }
        },
    });

    // View Switching
    const handleViewChange = (newView: CalendarViewType) => {
        shouldFetchRangeRef.current = true;
        if (newView === 'directory') {
            if (currentView !== 'directory') {
                lastGridViewRef.current = currentView;
            }
            setSelectedSearchPatient(null);
            setIsSearchExpanded(false);
            setSearchQuery('');
            setPatientSuggestions([]);
            setCurrentView('directory');
            void loadDirectoryAppointments(null, patientApptFilter, 1, patientApptSortField, patientApptSortDir, dentistFilter);
            return;
        }
        lastGridViewRef.current = newView;
        setCurrentView(newView);
        calendarRef.current?.changeView(newView);
    };

    // Navigation
    const handlePrev = () => {
        shouldFetchRangeRef.current = true;
        if (currentViewRef.current === 'timeGridDay') {
            const current = activeDateRef.current;
            const d = new Date(`${current}T00:00:00`);
            d.setDate(d.getDate() - 1);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const dayStr = String(d.getDate()).padStart(2, '0');
            const newDateStr = `${y}-${m}-${dayStr}`;
            setActiveDate(newDateStr);
            activeDateRef.current = newDateStr;
            calendarRef.current?.gotoDate(newDateStr);
        } else {
            calendarRef.current?.prev();
        }
    };

    const handleNext = () => {
        shouldFetchRangeRef.current = true;
        if (currentViewRef.current === 'timeGridDay') {
            const current = activeDateRef.current;
            const d = new Date(`${current}T00:00:00`);
            d.setDate(d.getDate() + 1);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const dayStr = String(d.getDate()).padStart(2, '0');
            const newDateStr = `${y}-${m}-${dayStr}`;
            setActiveDate(newDateStr);
            activeDateRef.current = newDateStr;
            calendarRef.current?.gotoDate(newDateStr);
        } else {
            calendarRef.current?.next();
        }
    };

    const handleToday = () => {
        shouldFetchRangeRef.current = true;
        calendarRef.current?.today();
    };

    const handleJumpToDate = (dateStr: string) => {
        shouldFetchRangeRef.current = true;
        setActiveDate(dateStr);
        activeDateRef.current = dateStr;
        calendarRef.current?.gotoDate(dateStr);
    };

    const handleDatesSet = (viewTitle: string, startStr?: string, endStr?: string) => {
        setTitle(viewTitle);
        if (currentViewRef.current !== 'timeGridDay' && calendarRef.current) {
            const calDate = calendarRef.current.getDate();
            if (calDate instanceof Date && !isNaN(calDate.getTime())) {
                const y = calDate.getFullYear();
                const m = String(calDate.getMonth() + 1).padStart(2, '0');
                const d = String(calDate.getDate()).padStart(2, '0');
                const dateStr = `${y}-${m}-${d}`;
                setActiveDate(dateStr);
                activeDateRef.current = dateStr;
            }
        }
        if (startStr && endStr) {
            activeRangeRef.current = { start: startStr, end: endStr };
            if (shouldFetchRangeRef.current) {
                shouldFetchRangeRef.current = false;
                void fetchRangeEvents(startStr, endStr, dentistFilter);
            }
        }
    };

    const toggleSidebar = () => {
        setSidebarCollapsed((prev) => {
            const next = !prev;
            if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                document.cookie = `calendar_sidebar_collapsed=${next ? 'true' : 'false'}; path=/; max-age=31536000; SameSite=Lax`;
            }
            return next;
        });
    };

    const handleToggleStatus = (statusKey: string) => {
        setSelectedStatuses((prev) =>
            prev.includes(statusKey) ? prev.filter((k) => k !== statusKey) : [...prev, statusKey]
        );
    };

    const handleSelectAllDentists = () => {
        applyDentistSelection([]);
    };

    // Mobile Horizontal Swipe Gesture Recognizer (Legacy V1 / Google Calendar UX)
    const swipeContainerRef = useRef<HTMLDivElement | null>(null);

    // ─────────────────────────────────────────────────────────
    // MOBILE DAY SECTION SLIDE ANIMATION & SMOOTH SWIPE ENGINE (Legacy V1 Parity)
    // Silky smooth left-to-right and right-to-left animations for daily schedule.
    // 1:1 real-time finger translation with physical follow-through,
    // plus strict vertical scrolling lock for uninterrupted appointment browsing.
    // ─────────────────────────────────────────────────────────
    const prevDateRef = useRef<string>(activeDate);
    const isSwipingRef = useRef<boolean>(false);

    useEffect(() => {
        prevDateRef.current = activeDate;
    }, [activeDate]);

    useEffect(() => {
        const el = swipeContainerRef.current;
        if (!el) return;

        let state: 'idle' | 'tracking' | 'horizontal' | 'vertical' = 'idle';
        let isTransitioning = false;
        let startX = 0;
        let startY = 0;
        let lastX = 0;
        let startTime = 0;

        const getActiveSurface = (): HTMLElement | null => {
            const daySurface = document.getElementById('mobileDaySurface');
            if (daySurface && daySurface.offsetParent !== null) {
                return daySurface;
            }
            const mobileLayout = document.getElementById('mobileCalendarLayout');
            if (mobileLayout && mobileLayout.offsetParent !== null) {
                return mobileLayout;
            }
            const fcRoot = el.querySelector<HTMLElement>('.fc-dentra-v7, .fc');
            return fcRoot || el;
        };

        const onTouchStart = (e: TouchEvent) => {
            if (window.innerWidth >= 768 || e.touches.length !== 1 || isTransitioning) {
                state = 'idle';
                return;
            }
            const touch = e.touches[0];
            if (!touch) return;
            state = 'tracking';
            startX = touch.clientX;
            startY = touch.clientY;
            lastX = startX;
            startTime = Date.now();
        };

        const onTouchMove = (e: TouchEvent) => {
            if (state === 'idle' || state === 'vertical' || isTransitioning || e.touches.length !== 1) return;
            const touch = e.touches[0];
            if (!touch) return;
            const curX = touch.clientX;
            const curY = touch.clientY;
            const dx = curX - startX;
            const dy = curY - startY;
            const absX = Math.abs(dx);
            const absY = Math.abs(dy);

            if (state === 'tracking') {
                if (absY > 8 && absY > absX) {
                    // Vertical scrolling dominant — lock immediately for native scroll
                    state = 'vertical';
                    return;
                } else if (absX >= 10 && absX > absY * 1.15) {
                    // Horizontal swipe dominant
                    state = 'horizontal';
                    isSwipingRef.current = true;
                }
            }

            if (state === 'horizontal') {
                lastX = curX;
                const surface = getActiveSurface();
                if (surface) {
                    surface.style.transform = `translate3d(${dx}px, 0, 0)`;
                    surface.style.transition = 'none';
                    surface.style.willChange = 'transform';
                }
            }
        };

        const onTouchEnd = () => {
            const surface = getActiveSurface();
            if (state === 'horizontal' && !isTransitioning) {
                const dx = lastX - startX;
                const absX = Math.abs(dx);
                const duration = Date.now() - startTime;

                // Threshold: at least 35px within 600ms
                if (absX >= 35 && duration <= 600) {
                    isTransitioning = true;
                    const forward = dx < 0;

                    // 1. Fluid momentum glide out in swipe direction (160ms)
                    if (surface) {
                        surface.style.transition = 'transform 0.16s cubic-bezier(0.2, 0, 0.4, 1), opacity 0.16s ease-out';
                        surface.style.transform = forward ? 'translate3d(-100%, 0, 0)' : 'translate3d(100%, 0, 0)';
                        surface.style.opacity = '0.6';
                    }

                    setTimeout(() => {
                        // 2. Advance calendar period
                        if (forward) {
                            handleNext();
                        } else {
                            handlePrev();
                        }

                        // 3. Stage incoming surface from opposite direction
                        const nextSurface = getActiveSurface();
                        if (nextSurface) {
                            nextSurface.style.transition = 'none';
                            nextSurface.style.transform = forward ? 'translate3d(100%, 0, 0)' : 'translate3d(-100%, 0, 0)';
                            nextSurface.style.opacity = '0.6';
                            void nextSurface.offsetWidth; // Force CSS reflow

                            // 4. Smooth glide in to center
                            nextSurface.style.transition = 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.22s ease-out';
                            nextSurface.style.transform = 'translate3d(0, 0, 0)';
                            nextSurface.style.opacity = '1';

                            setTimeout(() => {
                                if (nextSurface) {
                                    nextSurface.style.transform = '';
                                    nextSurface.style.transition = '';
                                    nextSurface.style.opacity = '';
                                    nextSurface.style.willChange = '';
                                }
                                isTransitioning = false;
                                isSwipingRef.current = false;
                            }, 230);
                        } else {
                            isTransitioning = false;
                            isSwipingRef.current = false;
                        }
                    }, 160);
                } else {
                    // Smoothly slide back to center if swipe didn't cross threshold
                    if (surface) {
                        surface.style.transition = 'transform 0.22s cubic-bezier(0.25, 1, 0.5, 1)';
                        surface.style.transform = 'translate3d(0, 0, 0)';
                        setTimeout(() => {
                            if (surface) {
                                surface.style.transform = '';
                                surface.style.transition = '';
                                surface.style.willChange = '';
                            }
                            isSwipingRef.current = false;
                        }, 230);
                    } else {
                        isSwipingRef.current = false;
                    }
                }
            } else if (surface) {
                surface.style.transform = '';
                surface.style.transition = '';
                surface.style.willChange = '';
                isSwipingRef.current = false;
            }
            state = 'idle';
        };

        const onTouchCancel = () => {
            const surface = getActiveSurface();
            if (surface) {
                surface.style.transition = 'transform 0.22s cubic-bezier(0.25, 1, 0.5, 1)';
                surface.style.transform = 'translate3d(0, 0, 0)';
                setTimeout(() => {
                    if (surface) {
                        surface.style.transform = '';
                        surface.style.transition = '';
                        surface.style.willChange = '';
                    }
                    isSwipingRef.current = false;
                }, 230);
            } else {
                isSwipingRef.current = false;
            }
            state = 'idle';
        };

        el.addEventListener('touchstart', onTouchStart, { passive: true });
        el.addEventListener('touchmove', onTouchMove, { passive: true });
        el.addEventListener('touchend', onTouchEnd, { passive: true });
        el.addEventListener('touchcancel', onTouchCancel, { passive: true });

        return () => {
            el.removeEventListener('touchstart', onTouchStart);
            el.removeEventListener('touchmove', onTouchMove);
            el.removeEventListener('touchend', onTouchEnd);
            el.removeEventListener('touchcancel', onTouchCancel);
        };
    }, []);

    const handleToggleDentist = (dentistId: number) => {
        // Legacy V1: ticking a specific doctor un-ticks "All Doctors"; clearing all returns to "All"
        const next = selectedDentistIds.includes(dentistId)
            ? selectedDentistIds.filter((id) => id !== dentistId)
            : [...selectedDentistIds, dentistId];
        applyDentistSelection(next);
    };

    // Dentist Filter: update state and request updated appointments through Inertia
    const applyDentistSelection = (ids: number[]) => {
        const dentistId = ids.length === 1 ? (ids[0] ?? 0) : 0;
        setSelectedDentistIds(ids);
        setModalDefaultDentistId(dentistId > 0 ? dentistId : (dentists[0]?.id || 0));
        const reloadData: Record<string, string | number> = { dentist_id: dentistId };
        if (activeRangeRef.current.start && activeRangeRef.current.end) {
            reloadData.start = activeRangeRef.current.start.split('T')[0] || activeRangeRef.current.start;
            reloadData.end = activeRangeRef.current.end.split('T')[0] || activeRangeRef.current.end;
        }
        router.reload({
            data: reloadData,
            only: ['appointments', 'selectedDentistId'],
        });
        if (currentView === 'directory' && !selectedSearchPatient) {
            void loadDirectoryAppointments(null, patientApptFilter, 1, patientApptSortField, patientApptSortDir, dentistId);
        }
    };

    // Drill down to Day view for a specific date (Legacy V1 / Google Calendar UX)
    const handleDrillToDay = (dateStr: string) => {
        shouldFetchRangeRef.current = true;
        const cleanDate = dateStr.includes('T') ? dateStr.split('T')[0]! : dateStr;
        setActiveDate(cleanDate);
        activeDateRef.current = cleanDate;
        handleViewChange('timeGridDay');
        calendarRef.current?.gotoDate(cleanDate);
    };

    const handleMiniCalendarSelectDate = (dateStr: string) => {
        if (currentViewRef.current === 'dayGridMonth') {
            handleDrillToDay(dateStr);
            return;
        }
        handleJumpToDate(dateStr);
    };

    // Click-to-book on date/slot
    const handleDateSelect = (dateStr: string) => {
        // Month view drill-down (both desktop and mobile): tapping a day cell or date drills directly
        // into Day View for that date, rather than popping up the creation modal.
        if (currentView === 'dayGridMonth') {
            const cleanDate = dateStr.includes('T') ? dateStr.split('T')[0]! : dateStr;
            if (cleanDate) {
                handleDrillToDay(cleanDate);
            }
            return;
        }

        if (!effectiveCanCreate) {
            return;
        }

        setReschedulingAppointment(null);
        setDuplicatingAppointment(null);

        // If dateStr has ISO time (e.g., 2026-11-05T10:00:00), extract YYYY-MM-DD and HH:mm:ss
        if (dateStr.includes('T')) {
            const [targetDate, timePart] = dateStr.split('T');
            if (targetDate) {
                setModalDefaultDate(targetDate);
            }
            const cleanSlot = (timePart || '').slice(0, 8);
            setModalDefaultSlot(/^\d{2}:\d{2}:\d{2}$/.test(cleanSlot) ? cleanSlot : '');
        } else {
            if (dateStr) {
                setModalDefaultDate(dateStr);
            }
            setModalDefaultSlot('');
        }
        setIsCreateModalOpen(true);
    };

    // Click on existing event to open right-hand details drawer
    const handleEventSelect = (appointment: CalendarEventProps) => {
        setSelectedAppointment(appointment);
    };

    // Click "Reschedule" inside the Appointment Details Drawer -> opens Editor Drawer in Reschedule mode
    const handleOpenRescheduleDrawer = (appointment: CalendarEventProps) => {
        setSelectedAppointment(null);
        setDuplicatingAppointment(null);
        setReschedulingAppointment(appointment);
        setIsCreateModalOpen(true);
    };

    // Click "Duplicate / Follow-Up" inside Quick View More menu -> opens Create Drawer prefilled
    const handleDuplicateAppointment = (appointment: CalendarEventProps) => {
        setSelectedAppointment(null);
        setReschedulingAppointment(null);
        setDuplicatingAppointment(appointment);
        if (appointment.dentist_user_id) {
            setModalDefaultDentistId(appointment.dentist_user_id);
        }
        setModalDefaultDate(currentDate);
        setModalDefaultSlot('');
        setIsCreateModalOpen(true);
    };

    // Drag-and-drop reschedule confirmed in FullCalendar
    const handleEventDrop = async (
        appointment: CalendarEventProps,
        newDateStr: string,
        newSlotStr: string,
        revert: () => void
    ) => {
        setFeedErrorBanner(null);
        const csrfToken = getCsrfToken();

        const idempotencyKey =
            typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID()
                : `dnd-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

        try {
            const res = await fetch(`/app/appointments/${appointment.id}/reschedule`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                    'Idempotency-Key': idempotencyKey,
                },
                body: JSON.stringify({
                    appointment_day: newDateStr,
                    scheduling_type: appointment.scheduling_type || 'fixed_one_hour',
                    selected_slot: appointment.scheduling_type === 'open_time' ? '' : newSlotStr,
                    purpose: appointment.purpose || null,
                    notes: appointment.notes || null,
                    expected_revision: appointment.revision || 1,
                }),
            });

            const parsed = await safeJson<{ message?: string; appointment?: Record<string, unknown> }>(res);

            if (parsed.status === 409) {
                revert();
                setFeedErrorBanner(
                    'Conflict: This appointment was modified or the slot was reserved by another user. Reverting to current state.'
                );
                if (activeRangeRef.current.start && activeRangeRef.current.end) {
                    fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter, true);
                }
                return;
            }

            if (!parsed.ok) {
                revert();
                const msg =
                    typeof parsed.data?.message === 'string' && parsed.data.message
                        ? parsed.data.message
                        : parsed.errorMessage;
                setFeedErrorBanner(
                    msg
                        ? `Reschedule declined: ${msg}`
                        : 'Unable to move appointment to the selected slot due to a conflict.'
                );
                return;
            }

            const serverAppt = parsed.data?.appointment || {};
            handleAppointmentCreated(
                {
                    ...serverAppt,
                    patient_name: serverAppt.patient_name || appointment.patient_name,
                    dentist_name: serverAppt.dentist_name || appointment.dentist_name,
                    appointment_day: serverAppt.appointment_day || newDateStr,
                    time_label: serverAppt.time_label || newSlotStr,
                },
                true
            );
        } catch {
            revert();
            setFeedErrorBanner('Network error while rescheduling appointment.');
        }
    };

    // Appointment successfully created or rescheduled
    const handleAppointmentCreated = (newAppt: Record<string, unknown>, isReschedule = false) => {
        setIsCreateModalOpen(false);
        setReschedulingAppointment(null);
        setDuplicatingAppointment(null);
        const patientName = String(newAppt.patient_name || 'Patient');
        const apptDate = String(newAppt.appointment_day || '');
        const timeLabel = String(newAppt.time_label || '');

        setSuccessBanner(
            isReschedule
                ? `Appointment rescheduled successfully for ${patientName} to ${apptDate} (${timeLabel}).`
                : `Appointment scheduled successfully for ${patientName} on ${apptDate} (${timeLabel}).`
        );

        // Optimistically append/update if full event payload returned
        if (
            typeof newAppt.id === 'number' &&
            (typeof newAppt.scheduled_start_at === 'string' || newAppt.scheduling_type === 'open_time')
        ) {
            const createdEvent: CalendarAppointment = {
                id: Number(newAppt.id),
                patient_id: Number(newAppt.patient_id || 0),
                patient_name: patientName,
                patient_chart_number: typeof newAppt.patient_chart_number === 'string' ? newAppt.patient_chart_number : undefined,
                dentist_user_id: Number(newAppt.dentist_user_id || modalDefaultDentistId),
                dentist_name: String(newAppt.dentist_name || 'Assigned Dentist'),
                dentist_specialization: typeof newAppt.dentist_specialization === 'string' ? newAppt.dentist_specialization : undefined,
                dentist_queue_status: typeof newAppt.dentist_queue_status === 'string' ? newAppt.dentist_queue_status : undefined,
                scheduling_type: String(newAppt.scheduling_type || 'fixed_one_hour'),
                purpose: typeof newAppt.purpose === 'string' ? newAppt.purpose : undefined,
                appointment_day: apptDate,
                scheduled_start_at:
                    typeof newAppt.scheduled_start_at === 'string'
                        ? String(newAppt.scheduled_start_at)
                        : undefined,
                scheduled_end_at: typeof newAppt.scheduled_end_at === 'string' ? newAppt.scheduled_end_at : undefined,
                time_label: timeLabel,
                status: String(newAppt.status || 'confirmed'),
                notes: typeof newAppt.notes === 'string' ? newAppt.notes : undefined,
            };
            setCalendarAppointments((prev) => {
                const filtered = prev.filter((item) => item.id !== createdEvent.id);
                return [...filtered, createdEvent];
            });
        }

        // Reload events smoothly
        router.reload({
            only: ['appointments'],
        });
        void fetchDayCapacity(apptDate || activeDate, selectedBranchId);

        if (selectedSearchPatient) {
            void loadDirectoryAppointments(
                selectedSearchPatient,
                patientApptFilter,
                patientApptsMeta.current_page,
                patientApptSortField,
                patientApptSortDir,
                dentistFilter
            );
        } else if (currentView === 'directory') {
            void loadDirectoryAppointments(
                null,
                patientApptFilter,
                patientApptsMeta.current_page,
                patientApptSortField,
                patientApptSortDir,
                dentistFilter
            );
        }
    };

    // Debounced async patient search for Calendar header search suggestions
    useEffect(() => {
        const trimmed = searchQuery.trim();
        if (!isSearchExpanded || trimmed === '') {
            setPatientSuggestions([]);
            setIsSearchingPatients(false);
            setPatientSearchError(null);
            return;
        }

        let cancelled = false;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        setIsSearchingPatients(true);
        setPatientSearchError(null);

        const timer = window.setTimeout(async () => {
            try {
                const res = await fetch(`/app/calendar/patients?q=${encodeURIComponent(trimmed)}&limit=20`, {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    ...(controller ? { signal: controller.signal } : {}),
                });
                const parsed = await safeJson<{
                    success?: boolean;
                    patients?: CalendarPatientOption[];
                    message?: string;
                }>(res);
                if (cancelled) return;
                setIsSearchingPatients(false);
                if (!parsed.ok || !parsed.data?.success || !Array.isArray(parsed.data?.patients)) {
                    setPatientSearchError(parsed.data?.message || 'Unable to load matching patients.');
                    setPatientSuggestions([]);
                    return;
                }
                const seen = new Set<number>();
                const deduped = parsed.data.patients.filter((p) => {
                    if (!p || typeof p.id !== 'number' || seen.has(p.id)) return false;
                    seen.add(p.id);
                    return true;
                });
                setPatientSuggestions(deduped);
            } catch (err: unknown) {
                if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
                setIsSearchingPatients(false);
                setPatientSearchError('Network error while searching patients.');
                setPatientSuggestions([]);
            }
        }, 220);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            controller?.abort();
        };
    }, [isSearchExpanded, searchQuery, patientSearchRetryNonce]);

    const loadDirectoryAppointments = async (
        patient: CalendarPatientOption | null,
        filter: PatientApptFilter,
        pageNum: number,
        sortField: AppointmentSortField = patientApptSortField,
        sortDir: AppointmentSortDir = patientApptSortDir,
        doctorFilterId: number = dentistFilter
    ) => {
        patientApptsAbortRef.current?.abort();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        patientApptsAbortRef.current = controller;
        const reqSeq = ++patientApptsRequestSeqRef.current;

        setPatientApptsLoading(true);
        setPatientApptsError(null);

        try {
            const params = new URLSearchParams({
                filter,
                sort_by: sortField,
                sort_dir: sortDir,
                page: String(pageNum),
                per_page: '20',
            });
            if (!patient && doctorFilterId > 0) {
                params.set('dentist_id', String(doctorFilterId));
            }
            const endpoint = patient
                ? `/app/calendar/patients/${patient.id}/appointments?${params.toString()}`
                : `/app/calendar/appointments?${params.toString()}`;
            const res = await fetch(endpoint, {
                signal: controller?.signal,
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            if (controller?.signal.aborted || reqSeq !== patientApptsRequestSeqRef.current) {
                return;
            }
            const parsed = await safeJson<{
                success?: boolean;
                message?: string;
                patient?: CalendarPatientOption | null;
                counts?: PatientAppointmentsCounts;
                data?: PatientAppointmentItem[];
                meta?: PatientAppointmentsMeta;
            }>(res);

            if (controller?.signal.aborted || reqSeq !== patientApptsRequestSeqRef.current) {
                return;
            }

            if (!parsed.ok || !parsed.data?.success) {
                setPatientApptsError(parsed.data?.message || 'Unable to load appointments.');
                return;
            }

            if (patient && parsed.data.patient) {
                setSelectedSearchPatient(parsed.data.patient);
            }
            if (parsed.data.counts) {
                setPatientApptsCounts(parsed.data.counts);
            }
            if (parsed.data.meta) {
                setPatientApptsMeta(parsed.data.meta);
            }
            const nextItems = Array.isArray(parsed.data.data) ? parsed.data.data : [];
            setPatientAppts(nextItems);
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                return;
            }
            if (reqSeq !== patientApptsRequestSeqRef.current) {
                return;
            }
            setPatientApptsError('Network error while loading appointments.');
        } finally {
            if (reqSeq === patientApptsRequestSeqRef.current) {
                setPatientApptsLoading(false);
                setPatientApptsLoadingMore(false);
            }
        }
    };

    const handleSelectSearchPatient = (patient: CalendarPatientOption) => {
        setSelectedSearchPatient(patient);
        setPatientApptFilter('all');
        setHasExplicitSort(false);
        const defSort = getDefaultSortForFilter('all');
        setPatientApptSortField(defSort.field);
        setPatientApptSortDir(defSort.dir);
        setIsSearchExpanded(false);
        setSearchQuery('');
        setPatientSuggestions([]);
        void loadDirectoryAppointments(patient, 'all', 1, defSort.field, defSort.dir, dentistFilter);
    };

    const handlePatientApptsDisplayModeChange = (mode: PatientAppointmentDisplayMode) => {
        setPatientApptsDisplayMode(mode);
        try {
            window.localStorage.setItem(PATIENT_APPOINTMENT_DISPLAY_MODE_KEY, mode);
        } catch {
            // Ignore restricted storage environments.
        }
    };

    const handleClearPatientSearch = () => {
        patientApptsAbortRef.current?.abort();
        patientApptsRequestSeqRef.current += 1;
        setSelectedSearchPatient(null);
        setSearchQuery('');
        setPatientSuggestions([]);
        setIsSearchExpanded(false);
        if (currentView === 'directory') {
            void loadDirectoryAppointments(null, patientApptFilter, 1, patientApptSortField, patientApptSortDir, dentistFilter);
        } else {
            setPatientAppts([]);
            setPatientApptsError(null);
        }
    };

    const handleBackToCalendarGrid = () => {
        patientApptsAbortRef.current?.abort();
        patientApptsRequestSeqRef.current += 1;
        setSelectedSearchPatient(null);
        setPatientAppts([]);
        setPatientApptsError(null);
        setSearchQuery('');
        setPatientSuggestions([]);
        setIsSearchExpanded(false);
        if (currentView === 'directory') {
            setCurrentView(lastGridViewRef.current);
        }
    };

    // Filter appointments client-side as well for immediate responsiveness
    const normalizedSearch = searchQuery.trim().toLowerCase();
    const activeMatchedStatuses = new Set(
        CALENDAR_STATUS_OPTIONS.filter((opt) => selectedStatuses.includes(opt.key)).flatMap(
            (opt) => opt.matchStatuses
        )
    );
    const visibleAppointments = calendarAppointments.filter((a) => {
        if (selectedDentistIds.length > 0 && !selectedDentistIds.includes(a.dentist_user_id)) {
            return false;
        }
        if (
            selectedStatuses.length < CALENDAR_STATUS_OPTIONS.length &&
            !activeMatchedStatuses.has(a.status)
        ) {
            return false;
        }
        if (normalizedSearch !== '') {
            const haystack = [a.patient_name, a.patient_chart_number, a.dentist_name, a.purpose, a.notes, a.status]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            if (!haystack.includes(normalizedSearch)) {
                return false;
            }
        }
        return true;
    });

    const todayIso = new Date().toLocaleDateString('en-CA');
    const todaysAppointments = calendarAppointments.filter((a) => a.appointment_day === todayIso);
    const todaySummary = {
        dateLabel: new Date().toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
        }),
        total: todaysAppointments.length,
        confirmed: todaysAppointments.filter((a) =>
            ['confirmed', 'checked_in', 'completed'].includes(a.status)
        ).length,
        pending: todaysAppointments.filter((a) =>
            ['scheduled', 'pending_confirmation', 'seated', 'in_progress'].includes(a.status)
        ).length,
        cancelled: todaysAppointments.filter((a) =>
            ['cancelled', 'no_show'].includes(a.status)
        ).length,
    };

    const appointmentDays = Array.from(
        new Set(calendarAppointments.map((a) => a.appointment_day).filter(Boolean))
    );

    const branchStructuredHours = sharedProps.branch?.structured_hours;
    const DAY_CODE_ORDER: Array<{ key: string; dow: number }> = [
        { key: 'sun', dow: 0 },
        { key: 'mon', dow: 1 },
        { key: 'tue', dow: 2 },
        { key: 'wed', dow: 3 },
        { key: 'thu', dow: 4 },
        { key: 'fri', dow: 5 },
        { key: 'sat', dow: 6 },
    ];

    const { branchBusinessHours, calendarSlotMinTime, calendarSlotMaxTime } = (() => {
        if (!branchStructuredHours) {
            return {
                branchBusinessHours: undefined,
                calendarSlotMinTime: '08:00:00',
                calendarSlotMaxTime: '18:00:00',
            };
        }

        const entries: CalendarBusinessHoursEntry[] = [];
        let earliestStart: string | null = null;
        let latestEnd: string | null = null;

        for (const { key, dow } of DAY_CODE_ORDER) {
            const cfg = branchStructuredHours[key];
            if (!cfg?.open) continue;
            const start = (cfg.start || '09:00').slice(0, 5);
            const end = (cfg.end || '18:00').slice(0, 5);
            entries.push({ daysOfWeek: [dow], startTime: start, endTime: end });
            if (!earliestStart || start < earliestStart) earliestStart = start;
            if (!latestEnd || end > latestEnd) latestEnd = end;
        }

        const minTime = earliestStart ? `${earliestStart}:00` : '08:00:00';
        let maxTime = '18:00:00';
        if (latestEnd) {
            const parts = latestEnd.split(':');
            const hh = Number(parts[0]);
            const mm = Number(parts[1]);
            if (Number.isFinite(hh) && Number.isFinite(mm)) {
                const paddedHour = mm > 0 ? Math.min(24, hh + 1) : hh;
                maxTime = `${String(paddedHour).padStart(2, '0')}:00:00`;
            }
        }

        return {
            branchBusinessHours:
                entries.length > 0
                    ? entries
                    : [{ daysOfWeek: [], startTime: '09:00', endTime: '09:00' }],
            calendarSlotMinTime: minTime,
            calendarSlotMaxTime: maxTime,
        };
    })();

    const getBranchDefaultSlotForDate = (dateStr: string): string => {
        if (!branchStructuredHours) return `${dateStr}T09:00:00`;
        const parts = dateStr.split('-').map(Number);
        if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return `${dateStr}T09:00:00`;
        const dow = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
        const key = DAY_CODE_ORDER.find((d) => d.dow === dow)?.key;
        const start = (key && branchStructuredHours[key]?.start ? branchStructuredHours[key]!.start : '09:00') || '09:00';
        return `${dateStr}T${start.slice(0, 5)}:00`;
    };

    const printableAppointments = [...visibleAppointments].sort((a, b) => {
        const dayCmp = (a.appointment_day || '').localeCompare(b.appointment_day || '');
        if (dayCmp !== 0) return dayCmp;
        return (a.scheduled_start_at || a.time_label || '').localeCompare(
            b.scheduled_start_at || b.time_label || ''
        );
    });

    return (
        <AppShellLayout activeSection="calendar">
            <Head title={`Clinic Calendar - ${branch.name} | ${tenant.name}`} />

            {/* Dedicated A4 Printable Appointment Schedule Roster (mounted only in print media / print action so screen DOM stays lean) */}
            {isPrintMode && (
            <article
                data-testid="printable-calendar-schedule"
                className="hidden print:block dentra-print-doc bg-white text-slate-900 font-sans text-xs"
            >
                <header className="print-avoid-break border-b-2 border-[#122a50] pb-3 mb-4 flex items-start justify-between gap-4">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                            {tenant.name} &bull; {branch.name}
                        </p>
                        <h1 className="text-xl font-black text-[#122a50] tracking-tight">
                            Clinic Appointment Schedule — {title}
                        </h1>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                            Timezone: {branch.timezone} &bull; Showing {printableAppointments.length} appointment{printableAppointments.length === 1 ? '' : 's'}
                        </p>
                    </div>
                    <div className="text-right text-[11px] text-slate-600 shrink-0">
                        <div>
                            Printed:{' '}
                            <strong className="text-slate-900">
                                {new Date().toLocaleString('en-PH', {
                                    year: 'numeric',
                                    month: 'short',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                })}
                            </strong>
                        </div>
                        {sharedProps.auth?.user?.name && (
                            <div>Prepared by: <strong>{sharedProps.auth.user.name}</strong></div>
                        )}
                    </div>
                </header>

                <table className="w-full border-collapse text-xs">
                    <thead>
                        <tr className="bg-slate-100 text-slate-800 font-bold uppercase text-[10px] tracking-wider">
                            <th className="py-2 px-2.5 text-left border border-slate-300 w-24">Date</th>
                            <th className="py-2 px-2.5 text-left border border-slate-300 w-24">Time</th>
                            <th className="py-2 px-2.5 text-left border border-slate-300">Patient</th>
                            <th className="py-2 px-2.5 text-left border border-slate-300">Attending Dentist</th>
                            <th className="py-2 px-2.5 text-left border border-slate-300">Procedure / Notes</th>
                            <th className="py-2 px-2.5 text-center border border-slate-300 w-24">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {printableAppointments.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="py-6 text-center text-slate-500 italic border border-slate-300">
                                    No appointments match the current schedule filters.
                                </td>
                            </tr>
                        ) : (
                            printableAppointments.map((appt) => (
                                <tr key={appt.id}>
                                    <td className="py-1.5 px-2.5 font-mono text-slate-700 border border-slate-300 whitespace-nowrap">
                                        {appt.appointment_day || '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-800 border border-slate-300 whitespace-nowrap">
                                        {appt.time_label || 'Open Time'}
                                    </td>
                                    <td className="py-1.5 px-2.5 border border-slate-300">
                                        <div className="font-bold text-slate-900">{appt.patient_name}</div>
                                        {appt.patient_chart_number && (
                                            <div className="text-[10px] font-mono text-slate-500">
                                                Chart #{appt.patient_chart_number}
                                            </div>
                                        )}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-800 border border-slate-300">
                                        {appt.dentist_name || 'Unassigned'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-700 border border-slate-300">
                                        {appt.purpose || appt.notes || 'General Consultation'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-center font-bold uppercase text-[10px] text-slate-800 border border-slate-300">
                                        {(appt.status || 'scheduled').replace(/_/g, ' ')}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>

                <footer className="print-avoid-break mt-4 pt-2 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-500">
                    <span>DENTRA V2 Clinical Scheduling &bull; Confidential Patient Schedule</span>
                    <span>Total Listed: {printableAppointments.length}</span>
                </footer>
            </article>
            )}

            <div className="no-print print:hidden flex min-h-0 flex-1 flex-col bg-white">
                {/* Read-Only Subscription Warning Banner */}
                {effectiveReadOnly && (
                    <div
                        data-testid="calendarReadOnlyBanner"
                        className="flex items-center justify-between bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-shield-exclamation text-base" aria-hidden="true" />
                            <span>
                                Subscription in Read-Only Mode. Appointment booking is disabled.
                            </span>
                        </div>
                    </div>
                )}

                {/* Calendar Event Feed Error Banner */}
                {feedErrorBanner && (
                    <div
                        id="calendarFeedErrorBanner"
                        data-testid="calendarFeedErrorBanner"
                        role="alert"
                        className="flex items-center justify-between bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white shadow-xs"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-exclamation-triangle-fill text-base" aria-hidden="true" />
                            <span>{feedErrorBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setFeedErrorBanner(null)}
                            className="p-1 text-rose-100 transition hover:text-white"
                            aria-label="Dismiss calendar feed error"
                        >
                            <i className="bi bi-x-lg text-sm" />
                        </button>
                    </div>
                )}

                {/* Booking / Reschedule Success Banner */}
                {successBanner && (
                    <div
                        id="calendarBookingSuccessBanner"
                        data-testid="calendarBookingSuccessBanner"
                        className="animate-in fade-in flex items-center justify-between bg-emerald-700 px-4 py-3 text-xs font-semibold text-white shadow-sm duration-200"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-check-circle-fill text-base" aria-hidden="true" />
                            <span>{successBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setSuccessBanner(null)}
                            className="p-1 text-emerald-100 transition hover:text-white"
                            aria-label="Dismiss success message"
                        >
                            <i className="bi bi-x-lg text-sm" />
                        </button>
                    </div>
                )}

                {/* Full-bleed Legacy V1 calendar workspace: toolbar on top, sidebar + grid below */}
                <div className="flex min-h-0 flex-1 flex-col bg-white">
                    <CalendarToolbar
                        title={title}
                        currentView={currentView}
                        onViewChange={handleViewChange}
                        onPrev={handlePrev}
                        onNext={handleNext}
                        onToday={handleToday}
                        onToggleSidebar={toggleSidebar}
                        searchQuery={searchQuery}
                        onSearchChange={setSearchQuery}
                        isSearchExpanded={isSearchExpanded}
                        onSearchExpandedChange={setIsSearchExpanded}
                        patientSuggestions={patientSuggestions}
                        isSearchingPatients={isSearchingPatients}
                        patientSearchError={patientSearchError}
                        onRetryPatientSearch={() => setPatientSearchRetryNonce((n) => n + 1)}
                        onSelectPatient={handleSelectSearchPatient}
                        onClearSearch={() => {
                            setSearchQuery('');
                            setPatientSuggestions([]);
                            setPatientSearchError(null);
                        }}
                        timezone={branch.timezone}
                        canCreate={effectiveCanCreate}
                        onNewAppointment={() => {
                            setReschedulingAppointment(null);
                            setDuplicatingAppointment(null);
                            setModalDefaultSlot('');
                            setIsCreateModalOpen(true);
                        }}
                        currentDate={activeDate}
                        appointmentDates={appointmentDays}
                        onSelectDate={handleJumpToDate}
                        connectionStatus={connectionStatus}
                        onReconnect={reconnect}
                        onPrint={handlePrintSchedule}
                    />

                    <div className="relative flex min-h-0 flex-1 overflow-hidden">
                        <CalendarSidebar
                            collapsed={sidebarCollapsed}
                            onClose={() => {
                                setSidebarCollapsed(true);
                                if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                                    document.cookie = 'calendar_sidebar_collapsed=true; path=/; max-age=31536000; SameSite=Lax';
                                }
                            }}
                            currentView={currentView}
                            onViewChange={handleViewChange}
                            canCreate={effectiveCanCreate}
                            onCreate={() => {
                                setReschedulingAppointment(null);
                                setDuplicatingAppointment(null);
                                setModalDefaultSlot('');
                                setIsCreateModalOpen(true);
                            }}
                            dentists={dentists.map((d) => ({ id: d.id, name: d.name }))}
                            selectedDentistIds={selectedDentistIds}
                            onToggleDentist={handleToggleDentist}
                            onSelectAllDentists={handleSelectAllDentists}
                            selectedStatuses={selectedStatuses}
                            onToggleStatus={handleToggleStatus}
                            summary={todaySummary}
                            walkInsCount={walkInsCount}
                            currentDate={activeDate}
                            appointmentDates={appointmentDays}
                            onSelectDate={handleMiniCalendarSelectDate}
                        />

                        {/* Calendar Main Display Column */}
                        <div
                            ref={swipeContainerRef}
                            className="calendar-grid-container flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden relative"
                        >
                            {(selectedSearchPatient || currentView === 'directory') && (
                                <PatientAllAppointmentsView
                                    patient={selectedSearchPatient}
                                    appointments={patientAppts}
                                    counts={patientApptsCounts}
                                    activeFilter={patientApptFilter}
                                    onFilterChange={(nextFilter) => {
                                        setPatientApptFilter(nextFilter);
                                        let nextField = patientApptSortField;
                                        let nextDir = patientApptSortDir;
                                        if (!hasExplicitSort) {
                                            const defSort = getDefaultSortForFilter(nextFilter);
                                            nextField = defSort.field;
                                            nextDir = defSort.dir;
                                            setPatientApptSortField(nextField);
                                            setPatientApptSortDir(nextDir);
                                        }
                                        void loadDirectoryAppointments(
                                            selectedSearchPatient,
                                            nextFilter,
                                            1,
                                            nextField,
                                            nextDir,
                                            dentistFilter
                                        );
                                    }}
                                    sortField={patientApptSortField}
                                    sortDir={patientApptSortDir}
                                    onSortChange={(nextField, nextDir) => {
                                        setHasExplicitSort(true);
                                        setPatientApptSortField(nextField);
                                        setPatientApptSortDir(nextDir);
                                        void loadDirectoryAppointments(
                                            selectedSearchPatient,
                                            patientApptFilter,
                                            1,
                                            nextField,
                                            nextDir,
                                            dentistFilter
                                        );
                                    }}
                                    displayMode={patientApptsDisplayMode}
                                    onDisplayModeChange={handlePatientApptsDisplayModeChange}
                                    meta={patientApptsMeta}
                                    loading={patientApptsLoading}
                                    loadingMore={patientApptsLoadingMore}
                                    error={patientApptsError}
                                    onRetry={() =>
                                        void loadDirectoryAppointments(
                                            selectedSearchPatient,
                                            patientApptFilter,
                                            patientApptsMeta.current_page,
                                            patientApptSortField,
                                            patientApptSortDir,
                                            dentistFilter
                                        )
                                    }
                                    onPageChange={(nextPage) =>
                                        void loadDirectoryAppointments(
                                            selectedSearchPatient,
                                            patientApptFilter,
                                            nextPage,
                                            patientApptSortField,
                                            patientApptSortDir,
                                            dentistFilter
                                        )
                                    }
                                    onSelectAppointment={handleEventSelect}
                                    onBackToCalendar={handleBackToCalendarGrid}
                                    onClearSearch={handleClearPatientSearch}
                                />
                            )}

                            {/* Preserve mounted calendar / agenda underneath so returning to calendar keeps exact date, view, and scroll state */}
                            <div
                                className={
                                    selectedSearchPatient || currentView === 'directory'
                                        ? 'hidden'
                                        : 'flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden'
                                }
                            >
                            {/* Branch Capacity & Multi-Branch Availability Strip */}
                            {(dayCapacity || (authorizedBranches && authorizedBranches.length > 1)) && (
                                <div
                                    data-testid="calendar-hourly-capacity-strip"
                                    className="no-print print:hidden flex shrink-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2 border-b border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs"
                                >
                                    {authorizedBranches && authorizedBranches.length > 1 ? (
                                        <div className="flex min-w-0 items-center gap-1.5 shrink-0">
                                            <label htmlFor="calendarBranchSelect" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                                                Branch
                                            </label>
                                            <select
                                                id="calendarBranchSelect"
                                                data-testid="calendar-branch-selector"
                                                value={selectedBranchId}
                                                onChange={(e) => {
                                                    const nextBranchId = Number(e.target.value);
                                                    setSelectedBranchId(nextBranchId);
                                                    if (activeRangeRef.current.start && activeRangeRef.current.end) {
                                                        void fetchRangeEvents(
                                                            activeRangeRef.current.start,
                                                            activeRangeRef.current.end,
                                                            dentistFilter
                                                        );
                                                    }
                                                }}
                                                className="max-w-[210px] sm:max-w-none truncate rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-[#122a50] focus:border-[#122a50] focus:outline-none"
                                            >
                                                {authorizedBranches.map((b) => (
                                                    <option key={b.id} value={b.id}>
                                                        {b.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    ) : (
                                        <span
                                            data-testid="calendar-branch-capacity-summary"
                                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-[#122a50]"
                                        >
                                            <i className="bi bi-building text-[10px] text-[#0d9488]" aria-hidden="true" />
                                            <span>{activeBranchObj?.name || branch.name}</span>
                                            {dayCapacity?.max_appointments_per_hour && (
                                                <span className="text-slate-500 font-semibold">
                                                    · Max {dayCapacity.max_appointments_per_hour}/hr
                                                </span>
                                            )}
                                        </span>
                                    )}

                                    {dayCapacity && (
                                        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
                                            <span className="shrink-0 text-[11px] font-semibold text-slate-500 tabular-nums">
                                                {dayCapacity.appointment_day}:
                                            </span>
                                            {dayCapacity.is_blocked ? (
                                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                                    Blocked{dayCapacity.blocked_reason ? `: ${dayCapacity.blocked_reason}` : ''}
                                                </span>
                                            ) : !dayCapacity.is_day_open ? (
                                                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500">
                                                    Branch closed
                                                </span>
                                            ) : (
                                                Object.values(dayCapacity.hours || {}).map((slotCap) => {
                                                    const isFull = slotCap.remaining <= 0;
                                                    return (
                                                        <button
                                                            key={slotCap.hour_key}
                                                            type="button"
                                                            disabled={!effectiveCanCreate || effectiveReadOnly || isFull}
                                                            onClick={() => {
                                                                setReschedulingAppointment(null);
                                                                setDuplicatingAppointment(null);
                                                                setModalDefaultDate(dayCapacity.appointment_day);
                                                                setModalDefaultSlot(`${slotCap.hour_key}:00`);
                                                                setIsCreateModalOpen(true);
                                                            }}
                                                            data-testid={`calendar-capacity-pill-${slotCap.hour_key}`}
                                                            title={`${slotCap.label}: ${slotCap.remaining} of ${slotCap.capacity} slots remaining`}
                                                            className={[
                                                                'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums transition',
                                                                isFull
                                                                    ? 'cursor-not-allowed border-rose-200 bg-rose-50 text-rose-700'
                                                                    : slotCap.remaining === 1
                                                                        ? 'cursor-pointer border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                                                        : 'cursor-pointer border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50',
                                                            ].join(' ')}
                                                        >
                                                            <span>{slotCap.short_label}</span>
                                                            <span className="font-bold">
                                                                {isFull ? 'Full' : `${slotCap.remaining}/${slotCap.capacity}`}
                                                            </span>
                                                        </button>
                                                    );
                                                })
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* In Day or Agenda mode on mobile, render MobileAgendaView (card mode); otherwise, render FullCalendar Google Calendar experience */}
                            {isMobile && (currentView === 'listWeek' || currentView === 'timeGridDay') ? (
                                <MobileAgendaView
                                    activeDate={activeDate}
                                    onSelectDate={handleJumpToDate}
                                    onPrevDay={handlePrev}
                                    onNextDay={handleNext}
                                    onToday={handleToday}
                                    onSwitchToMonth={() => handleViewChange('dayGridMonth')}
                                    appointments={visibleAppointments}
                                    effectiveCanCreate={effectiveCanCreate}
                                    effectiveReadOnly={effectiveReadOnly}
                                     onNewAppointment={(slot) => {
                                        setReschedulingAppointment(null);
                                        setDuplicatingAppointment(null);
                                        setModalDefaultSlot(slot || getBranchDefaultSlotForDate(activeDate));
                                        setIsCreateModalOpen(true);
                                    }}
                                    onEventSelect={handleEventSelect}
                                    appointmentDates={appointmentDays}
                                />
                            ) : (
                                <div className="flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden">
                                    <ClinicCalendar
                                        ref={calendarRef}
                                        initialDate={currentDate}
                                        selectedDate={activeDate}
                                        initialView={currentView === 'directory' ? 'dayGridMonth' : currentView}
                                        events={visibleAppointments}
                                        canEdit={effectiveCanReschedule}
                                        branchName={branch.name}
                                        slotMinTime={calendarSlotMinTime}
                                        slotMaxTime={calendarSlotMaxTime}
                                        businessHours={branchBusinessHours}
                                        onDateSelect={handleDateSelect}
                                        onDrillToDay={handleDrillToDay}
                                        onEventSelect={handleEventSelect}
                                        onEventDrop={handleEventDrop}
                                        onDatesSet={handleDatesSet}
                                    />
                                </div>
                            )}
                            </div>

                            {/* Mobile Floating Action Button (FAB) for Creating Appointments (hidden when centered empty agenda CTA or patient results view is active) */}
                            {effectiveCanCreate &&
                                !selectedSearchPatient &&
                                !(
                                    isMobile &&
                                    !effectiveReadOnly &&
                                    (currentView === 'listWeek' || currentView === 'timeGridDay') &&
                                    !visibleAppointments.some(
                                        (a) =>
                                            (a.appointment_day ||
                                                (a.scheduled_start_at ? a.scheduled_start_at.slice(0, 10) : '') ||
                                                (a.start ? a.start.slice(0, 10) : '')) === activeDate
                                    )
                                ) && (
                                <button
                                    type="button"
                                    data-testid="btnMobileFabNewAppointment"
                                    onClick={() => {
                                        setReschedulingAppointment(null);
                                        setDuplicatingAppointment(null);
                                        setModalDefaultSlot(getBranchDefaultSlotForDate(activeDate));
                                        setIsCreateModalOpen(true);
                                    }}
                                    className="fixed right-5 bottom-24 z-30 inline-flex md:hidden h-14 w-14 items-center justify-center rounded-full bg-[#122a50] text-white shadow-md active:scale-95 transition-transform cursor-pointer"
                                    aria-label="Create Appointment"
                                    title="Create Appointment"
                                >
                                    <i className="bi bi-plus-lg text-2xl text-white" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right-Hand Appointment Details Slide-Over Drawer */}
                <AppointmentQuickView
                    isOpen={selectedAppointment !== null}
                    appointment={selectedAppointment}
                    branchName={selectedAppointment?.branch_name || branch.name}
                    isReadOnly={effectiveReadOnly}
                    canReschedule={effectiveCanReschedule}
                    canCancel={effectiveCanCancel}
                    canManageStatus={effectiveCanManageStatus}
                    canSendReminder={effectiveCanSendReminder}
                    canCheckIn={effectiveCanCheckIn}
                    canCreateDuplicate={effectiveCanCreate}
                    canStartVisit={effectiveCanStartVisit}
                    currentUserId={currentUserId}
                    isDoctor={effectiveIsDoctor}
                    onReschedule={handleOpenRescheduleDrawer}
                    onDuplicate={handleDuplicateAppointment}
                    onStatusChanged={(updatedAppt) => {
                        setSelectedAppointment((prev) =>
                            prev ? { ...prev, ...updatedAppt } : updatedAppt
                        );
                        setCalendarAppointments((prev) =>
                            prev.map((item) =>
                                item.id === updatedAppt.id ? { ...item, ...updatedAppt } : item
                            )
                        );
                        if (selectedSearchPatient || currentView === 'directory') {
                            void loadDirectoryAppointments(
                                selectedSearchPatient,
                                patientApptFilter,
                                patientApptsMeta.current_page,
                                patientApptSortField,
                                patientApptSortDir,
                                dentistFilter
                            );
                        }
                        if (activeRangeRef.current.start && activeRangeRef.current.end) {
                            fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
                        } else {
                            router.reload({ only: ['appointments'] });
                        }
                    }}
                    onCheckedIn={() => {
                        if (selectedSearchPatient || currentView === 'directory') {
                            void loadDirectoryAppointments(
                                selectedSearchPatient,
                                patientApptFilter,
                                patientApptsMeta.current_page,
                                patientApptSortField,
                                patientApptSortDir,
                                dentistFilter
                            );
                        }
                        if (activeRangeRef.current.start && activeRangeRef.current.end) {
                            fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
                        } else {
                            router.reload({ only: ['appointments'] });
                        }
                    }}
                    onClose={() => setSelectedAppointment(null)}
                />

                {/* Right-Hand Create / Reschedule Appointment Slide-Over Drawer */}
                {(effectiveCanCreate || reschedulingAppointment !== null) && !effectiveReadOnly && (
                    <CreateAppointmentModal
                        isOpen={isCreateModalOpen}
                        onClose={() => {
                            setIsCreateModalOpen(false);
                            setReschedulingAppointment(null);
                            setDuplicatingAppointment(null);
                        }}
                        dentists={dentists}
                        patients={patients}
                        procedureSuggestions={procedureSuggestions}
                        defaultDentistId={modalDefaultDentistId}
                        defaultDate={modalDefaultDate}
                        defaultSlot={modalDefaultSlot}
                        branchId={selectedBranchId}
                        branchName={activeBranchObj?.name || branch.name}
                        authorizedBranches={authorizedBranches}
                        rescheduleAppointment={reschedulingAppointment}
                        rescheduleTicketId={rescheduleTicketId}
                        duplicateFrom={duplicatingAppointment}
                        onAppointmentCreated={(created) => {
                            setRescheduleTicketId(null);
                            handleAppointmentCreated(created);
                        }}
                    />
                )}

                {/* Floating Add Appointment Action Button (Desktop Only, matches mobile brand navy color) */}
                {effectiveCanCreate && !effectiveReadOnly && !isPrintMode && (
                    <button
                        type="button"
                        id="btnFloatingAddAppointment"
                        data-testid="floating-add-appointment-btn"
                        aria-label="Add Appointment"
                        title="New Appointment"
                        onClick={() => {
                            setReschedulingAppointment(null);
                            setDuplicatingAppointment(null);
                            setModalDefaultDate(activeDate);
                            setModalDefaultSlot('');
                            setIsCreateModalOpen(true);
                        }}
                        className="fixed bottom-6 right-6 z-40 hidden md:flex items-center gap-2 rounded-full bg-[#122a50] px-4 py-3 text-sm font-bold text-white shadow-md transition-all duration-200 hover:bg-[#0e2238] hover:shadow-lg hover:scale-105 active:scale-95 focus:outline-hidden focus:ring-2 focus:ring-[#122a50] focus:ring-offset-2"
                    >
                        <i className="bi bi-plus-lg text-base" aria-hidden="true" />
                        <span className="hidden sm:inline">New Appointment</span>
                    </button>
                )}
            </div>
        </AppShellLayout>
    );
}
