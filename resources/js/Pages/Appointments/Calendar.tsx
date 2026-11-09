import { useEffect, useRef, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import {
    CreateAppointmentModal,
    DentistOption,
    PatientOption,
} from '@/Pages/Appointments/CreateAppointmentModal';
import {
    ClinicCalendar,
    CalendarHandle,
} from '@/Pages/Appointments/Components/ClinicCalendar';
import {
    CalendarToolbar,
    CalendarViewType,
} from '@/Pages/Appointments/Components/CalendarToolbar';
import {
    AppointmentQuickView,
} from '@/Pages/Appointments/Components/AppointmentQuickView';
import {
    CalendarSidebar,
    CALENDAR_STATUS_OPTIONS,
} from '@/Pages/Appointments/Components/CalendarSidebar';
import {
    CalendarEventProps,
    getStatusColorClasses,
    getStatusHexColor,
} from '@/Pages/Appointments/Components/AppointmentEvent';
import { useRealtimeCalendar } from '@/Pages/Appointments/hooks/useRealtimeCalendar';

export interface CalendarAppointment extends CalendarEventProps {
    appointment_day: string;
    start?: string;
    end?: string;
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
    flash,
}: CalendarPageProps) {
    const sharedProps = usePage<SharedInertiaProps>().props;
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

    const [currentView, setCurrentView] = useState<CalendarViewType>('dayGridMonth');
    const [title, setTitle] = useState<string>('Calendar');
    const [selectedDentistIds, setSelectedDentistIds] = useState<number[]>(
        selectedDentistId > 0 ? [selectedDentistId] : []
    );
    const [selectedStatuses, setSelectedStatuses] = useState<string[]>(
        CALENDAR_STATUS_OPTIONS.map((o) => o.key)
    );
    const [searchQuery, setSearchQuery] = useState<string>('');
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
            const url = `/app/calendar/events?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}&dentist_id=${encodeURIComponent(String(dentistId))}`;
            const res = await fetch(url, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            if (res.status === 401 || res.status === 403) {
                setFeedErrorBanner('Your session or branch access expired while loading appointments. Please refresh or sign in again.');
                return;
            }

            if (!res.ok) {
                setFeedErrorBanner('Unable to load calendar events for this date range. Please try again.');
                return;
            }

            const data = await res.json();
            if (Array.isArray(data)) {
                const mapped: CalendarAppointment[] = data
                    .map((item: { extendedProps?: CalendarAppointment }) => item.extendedProps)
                    .filter((item): item is CalendarAppointment => Boolean(item && typeof item.id === 'number'));
                setCalendarAppointments(mapped);
            }
        } catch {
            setFeedErrorBanner('Network error while loading calendar events. Please check your connection.');
        }
    };

    // Real-Time Calendar SSE Hook
    const { connectionStatus, reconnect } = useRealtimeCalendar({
        tenantId: tenant.id,
        branchId: branch.id,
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
    const [daySlideAnim, setDaySlideAnim] = useState<string>('');
    const prevDateRef = useRef<string>(activeDate);
    const isSwipingRef = useRef<boolean>(false);

    // Date navigation slide animation trigger (when tapping arrows or mini calendar)
    useEffect(() => {
        if (prevDateRef.current !== activeDate) {
            if (!isSwipingRef.current && currentView === 'timeGridDay') {
                const isForward = activeDate > prevDateRef.current;
                setDaySlideAnim(isForward ? 'slide-from-right' : 'slide-from-left');
                const timer = setTimeout(() => {
                    setDaySlideAnim('');
                }, 260);
                prevDateRef.current = activeDate;
                return () => clearTimeout(timer);
            }
            prevDateRef.current = activeDate;
        }
    }, [activeDate, currentView]);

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
    };

    // Drill down to Day view for a specific date (Legacy V1 / Google Calendar UX)
    const handleDrillToDay = (dateStr: string) => {
        shouldFetchRangeRef.current = true;
        const cleanDate = dateStr.includes('T') ? dateStr.split('T')[0]! : dateStr;
        setActiveDate(cleanDate);
        handleViewChange('timeGridDay');
        calendarRef.current?.gotoDate(cleanDate);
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
        const csrfToken =
            (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement)?.content || '';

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
                    scheduling_type: 'fixed_one_hour',
                    selected_slot: newSlotStr,
                    purpose: appointment.purpose || null,
                    notes: appointment.notes || null,
                    expected_revision: appointment.revision || 1,
                }),
            });

            let data: Record<string, unknown> = {};
            try {
                data = (await res.json()) as Record<string, unknown>;
            } catch {
                data = {};
            }

            if (res.status === 409) {
                revert();
                setFeedErrorBanner(
                    'Conflict: This appointment was modified or the slot was reserved by another user. Reverting to current state.'
                );
                if (activeRangeRef.current.start && activeRangeRef.current.end) {
                    fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter, true);
                }
                return;
            }

            if (!res.ok) {
                revert();
                setFeedErrorBanner(
                    typeof data.message === 'string' && data.message
                        ? `Reschedule declined: ${data.message}`
                        : 'Unable to move appointment to the selected slot due to a conflict.'
                );
                return;
            }

            const serverAppt = (data.appointment as Record<string, unknown>) || {};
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

    return (
        <AppShellLayout activeSection="calendar">
            <Head title={`Clinic Calendar - ${branch.name} | ${tenant.name}`} />

            <div className="flex min-h-0 flex-1 flex-col bg-white">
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
                            onSelectDate={handleJumpToDate}
                        />

                        {/* Calendar Main Display Column */}
                        <div
                            ref={swipeContainerRef}
                            className="calendar-grid-container flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden relative"
                        >
                            {/* Mobile Day Section: Exact Compact Legacy V1 Schedule UI */}
                            {currentView === 'timeGridDay' ? (
                                <>
                                    {/* Mobile Day Stream (< 768px): Compact Legacy V1 Cards with Smooth Slide Animations */}
                                    <div
                                        className="flex min-w-0 min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden bg-slate-50 p-2.5 md:hidden"
                                        id="mobileCalendarLayout"
                                    >
                                        <div
                                            id="mobileDaySurface"
                                            className={`flex flex-col gap-2 min-h-0 flex-1 ${daySlideAnim}`}
                                        >
                                            {/* Subheader: Legacy V1 .mobile-day-subheader */}
                                            <div
                                                data-testid="mobileDaySubheader"
                                                id="mobileDaySubheader"
                                                className="flex shrink-0 items-center justify-between rounded-xl border border-slate-200/90 bg-white p-2.5 shadow-2xs"
                                            >
                                            <div className="flex flex-col">
                                                <h3
                                                    data-testid="mobileSelectedDayTitle"
                                                    id="mobileSelectedDayTitle"
                                                    className="text-sm font-bold text-[#122a50] leading-tight"
                                                >
                                                    {activeDate === new Date().toISOString().slice(0, 10)
                                                        ? 'Today'
                                                        : new Date(`${activeDate}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                                                </h3>
                                                <span
                                                    id="mobileSelectedDateSub"
                                                    className="text-[11px] font-medium text-slate-500 mt-0.5"
                                                >
                                                    {new Date(`${activeDate}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                                                </span>
                                            </div>

                                            <div className="flex items-center gap-1.5">
                                                <span
                                                    data-testid="mobileApptCountBadge"
                                                    id="mobileApptCountBadge"
                                                    className="inline-flex items-center rounded-full bg-[#122a50] px-2.5 py-0.5 text-xs font-bold text-white shadow-2xs"
                                                >
                                                    {visibleAppointments.filter((a) => {
                                                        const s = a.appointment_day || (a.scheduled_start_at ? a.scheduled_start_at.slice(0, 10) : '') || (a.start ? a.start.slice(0, 10) : '');
                                                        return s === activeDate;
                                                    }).length} Appointments
                                                </span>
                                            </div>
                                        </div>

                                        {/* Swipe & Schedule Hint */}
                                        <div className="flex items-center justify-between px-1 text-[11px] font-medium text-slate-500">
                                            <div className="flex items-center gap-1.5">
                                                <i className="bi bi-arrow-left-right text-[#c5a059]" aria-hidden="true" />
                                                <span>Swipe to change day</span>
                                            </div>
                                            {effectiveCanCreate && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setReschedulingAppointment(null);
                                                        setDuplicatingAppointment(null);
                                                        setModalDefaultSlot(`${activeDate}T09:00:00`);
                                                        setIsCreateModalOpen(true);
                                                    }}
                                                    className="text-[11px] font-bold text-[#122a50] hover:underline"
                                                >
                                                    + New Slot
                                                </button>
                                            )}
                                        </div>

                                        {/* Compact Daily Appointments Cards Stream */}
                                        <div className="flex flex-col gap-1.5" id="mobileAppointmentList">
                                            {(() => {
                                                const dayAppts = visibleAppointments.filter((a) => {
                                                    const s = a.appointment_day || (a.scheduled_start_at ? a.scheduled_start_at.slice(0, 10) : '') || (a.start ? a.start.slice(0, 10) : '');
                                                    return s === activeDate;
                                                }).sort((a, b) => {
                                                    if (a.scheduling_type === 'open_time' && b.scheduling_type !== 'open_time') return -1;
                                                    if (a.scheduling_type !== 'open_time' && b.scheduling_type === 'open_time') return 1;
                                                    const timeA = a.scheduled_start_at || a.start || `${a.appointment_day}T00:00:00`;
                                                    const timeB = b.scheduled_start_at || b.start || `${b.appointment_day}T00:00:00`;
                                                    return timeA.localeCompare(timeB);
                                                });

                                                if (dayAppts.length === 0) {
                                                    return (
                                                        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-2xs">
                                                            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-3">
                                                                <i className="bi bi-calendar-event text-xl" />
                                                            </div>
                                                            <div className="text-sm font-bold text-slate-800">
                                                                No Appointments Scheduled
                                                            </div>
                                                            <div className="text-xs text-slate-500 mt-0.5">
                                                                No appointments for this day.
                                                            </div>
                                                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400 mt-2">
                                                                <i className="bi bi-arrow-left-right text-[#c5a059]" />
                                                                <span>Swipe to change day</span>
                                                            </div>
                                                            {effectiveCanCreate && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setReschedulingAppointment(null);
                                                                        setDuplicatingAppointment(null);
                                                                        setModalDefaultSlot(`${activeDate}T09:00:00`);
                                                                        setIsCreateModalOpen(true);
                                                                    }}
                                                                    className="mt-3.5 inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold text-[#122a50] shadow-2xs hover:bg-slate-50 transition"
                                                                >
                                                                    <i className="bi bi-plus-lg text-[#c5a059]" />
                                                                    <span>Schedule Appointment</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                    );
                                                }

                                                return dayAppts.map((appt) => {
                                                    const styling = getStatusColorClasses(appt.status);
                                                    const statusHex = getStatusHexColor(appt.status);
                                                    const isOpenTime = appt.scheduling_type === 'open_time';

                                                    return (
                                                        <div
                                                            key={appt.id}
                                                            data-testid={`mobile-day-card-${appt.id}`}
                                                            onClick={() => handleEventSelect({
                                                                id: appt.id,
                                                                patient_id: appt.patient_id,
                                                                patient_name: appt.patient_name,
                                                                patient_chart_number: appt.patient_chart_number,
                                                                dentist_user_id: appt.dentist_user_id,
                                                                dentist_name: appt.dentist_name,
                                                                dentist_specialization: appt.dentist_specialization,
                                                                dentist_queue_status: appt.dentist_queue_status,
                                                                scheduling_type: appt.scheduling_type,
                                                                purpose: appt.purpose,
                                                                time_label: appt.time_label,
                                                                status: appt.status,
                                                                revision: appt.revision,
                                                                appointment_day: appt.appointment_day,
                                                                notes: appt.notes,
                                                                scheduled_start_at: appt.scheduled_start_at,
                                                                scheduled_end_at: appt.scheduled_end_at,
                                                            })}
                                                            className="mobile-appt-card flex items-center justify-between gap-1.5 min-[360px]:gap-2 sm:gap-3 rounded-xl border border-slate-200/90 bg-white px-2.5 py-2.5 min-[360px]:px-3 min-[360px]:py-2.5 shadow-2xs transition active:scale-[0.98] cursor-pointer hover:border-slate-300"
                                                            style={{ borderLeft: `3.5px solid ${statusHex}` }}
                                                            role="button"
                                                            tabIndex={0}
                                                        >
                                                            {/* Col 1 (Left): Patient Name (LastName, FirstName) + Purpose */}
                                                            <div className="flex-1 min-w-0 pr-1 text-left">
                                                                <span className="block truncate text-[11px] min-[360px]:text-xs sm:text-[13px] font-bold text-slate-900 leading-tight">
                                                                    {appt.patient_name}
                                                                </span>
                                                                {(appt.purpose || appt.notes) && (
                                                                    <span className="mt-0.5 block truncate text-[10px] font-medium text-slate-500">
                                                                        {appt.purpose || appt.notes}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {/* Col 2 (Right-aligned in middle): Time / Open Time */}
                                                            <div className="shrink-0 text-right min-w-[52px] min-[360px]:min-w-[62px] sm:min-w-[70px]">
                                                                <span className="text-[10px] min-[360px]:text-[11px] sm:text-xs font-semibold text-slate-600 whitespace-nowrap">
                                                                    {isOpenTime ? 'Open Time' : (appt.time_label || 'Scheduled')}
                                                                </span>
                                                            </div>

                                                            {/* Col 3 (Center): Status Badge (uniform fixed width & height across all statuses) */}
                                                            <div className="shrink-0 flex items-center justify-center">
                                                                <span
                                                                    className={`flex items-center justify-center rounded-full w-[74px] min-[360px]:w-[84px] sm:w-[90px] h-[22px] min-[360px]:h-[24px] text-[8px] min-[360px]:text-[9px] sm:text-[9.5px] font-extrabold uppercase tracking-tight text-center ${styling.bg} ${styling.text}`}
                                                                >
                                                                    <span className="truncate">{styling.label}</span>
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                });
                                            })()}
                                        </div>
                                    </div>
                                </div>

                                    {/* Desktop Day View (>= 768px): FullCalendar Standard Day View */}
                                    <div className="hidden md:flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden">
                                        <ClinicCalendar
                                            ref={calendarRef}
                                            initialDate={currentDate}
                                            initialView={currentView}
                                            events={visibleAppointments}
                                            canEdit={effectiveCanReschedule}
                                            branchName={branch.name}
                                            onDateSelect={handleDateSelect}
                                            onDrillToDay={handleDrillToDay}
                                            onEventSelect={handleEventSelect}
                                            onEventDrop={handleEventDrop}
                                            onDatesSet={handleDatesSet}
                                        />
                                    </div>
                                </>
                            ) : (
                                /* FullCalendar React v7 Engine with Touch Swipe Support (Month, Week, Agenda) */
                                <div className="flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden">
                                    <ClinicCalendar
                                        ref={calendarRef}
                                        initialDate={currentDate}
                                        initialView={currentView}
                                        events={visibleAppointments}
                                        canEdit={effectiveCanReschedule}
                                        branchName={branch.name}
                                        onDateSelect={handleDateSelect}
                                        onDrillToDay={handleDrillToDay}
                                        onEventSelect={handleEventSelect}
                                        onEventDrop={handleEventDrop}
                                        onDatesSet={handleDatesSet}
                                    />
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Mobile floating create button (Legacy V1 navy + gold FAB) */}
                    {effectiveCanCreate && !isCreateModalOpen && selectedAppointment === null && (
                        <button
                            type="button"
                            data-testid="btnNewAppointmentFab"
                            aria-label="Quick add"
                            onClick={() => {
                                setReschedulingAppointment(null);
                                setDuplicatingAppointment(null);
                                setModalDefaultSlot('');
                                setIsCreateModalOpen(true);
                            }}
                            style={{
                                bottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
                                right: 'calc(1.25rem + env(safe-area-inset-right, 0px))',
                            }}
                            className="fixed z-40 flex h-13.5 w-13.5 cursor-pointer items-center justify-center rounded-full bg-[#122a50] text-[#c5a059] shadow-[0_6px_18px_rgba(18,42,80,0.35)] transition-transform active:scale-95 md:hidden"
                        >
                            <i className="bi bi-plus-lg text-2xl font-bold" aria-hidden="true" />
                        </button>
                    )}
                </div>

                {/* Right-Hand Appointment Details Slide-Over Drawer */}
                <AppointmentQuickView
                    isOpen={selectedAppointment !== null}
                    appointment={selectedAppointment}
                    branchName={branch.name}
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
                        if (activeRangeRef.current.start && activeRangeRef.current.end) {
                            fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
                        } else {
                            router.reload({ only: ['appointments'] });
                        }
                    }}
                    onCheckedIn={() => {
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
                        branchName={branch.name}
                        rescheduleAppointment={reschedulingAppointment}
                        duplicateFrom={duplicatingAppointment}
                        onAppointmentCreated={handleAppointmentCreated}
                    />
                )}
            </div>
        </AppShellLayout>
    );
}
