import React, { useState, useEffect, useMemo } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { ThermalTicketSlip } from '@/Components/Queue/ThermalTicketSlip';
import { extractAxiosError } from '@/lib/httpErrors';
import type { SharedInertiaProps } from '@/types/inertia';
import { useIsMobile } from '@/hooks/useIsMobile';

interface DentistOption {
    id: number;
    name: string;
    specialization: string;
    license_number: string;
    queue_status: 'available' | 'idle' | 'break_time' | 'rest_day';
}

interface WalkInSuccessTicket {
    queue_code: string;
    queue_number: number;
    patient_name: string;
    doctor_name: string;
    arrival_time: string;
}

interface PatientOption {
    id: number;
    name: string;
    chart_number?: string;
}

interface QueueTicketItem {
    id: number;
    queue_code: string;
    queue_number: number;
    status: 'pending' | 'waiting' | 'current' | 'done' | 'cancelled' | 'no_show';
    queue_type: string;
    is_walk_in: boolean;
    check_in_time: string | null;
    started_at: string | null;
    completed_time: string | null;
    patient_id: number;
    patient_name: string;
    patient_phone?: string;
    chart_number?: string;
    dentist_user_id: number | null;
    dentist_name: string;
    scheduled_dentist_user_id: number | null;
    scheduled_dentist_name: string | null;
    appointment_id: number | null;
    walk_in_intake_id: number | null;
    notes?: string;
}

interface AppointmentItem {
    id: number;
    scheduling_type: string;
    scheduled_start_at: string | null;
    scheduled_end_at: string | null;
    time_display: string;
    status: string;
    patient_id: number;
    patient_name: string;
    patient_phone?: string;
    chart_number?: string;
    dentist_user_id: number;
    dentist_name: string;
    has_active_ticket: boolean;
    active_ticket_code?: string;
    active_ticket_id?: number;
}

interface PendingWalkIns {
    unassignedTickets: QueueTicketItem[];
    pendingIntakes: Array<{
        id: number;
        patient_id: number;
        patient_name: string;
        patient_phone?: string;
        chart_number?: string;
        preferred_dentist_user_id: number | null;
        preferred_dentist_name: string | null;
        arrived_at: string | null;
        notes?: string;
    }>;
}

interface DashboardProps {
    metrics: {
        waiting: number;
        current: number;
        confirmed: number;
        done: number;
    };
    queueTickets: QueueTicketItem[];
    appointments: AppointmentItem[];
    pendingWalkIns?: PendingWalkIns;
    dentists: DentistOption[];
    patientOptions?: PatientOption[];
    branch?: {
        id: number;
        name: string;
    };
    currentDate?: string;
    isReadOnly?: boolean;
    canManageQueue?: boolean;
}

type AppointmentFilter = 'all' | 'in_consultation' | 'waiting' | 'walkin' | 'completed' | 'scheduled' | 'no_show';

export default function StaffDashboard({
    metrics,
    queueTickets = [],
    appointments = [],
    dentists = [],
    patientOptions = [],
    branch,
    isReadOnly,
    canManageQueue,
}: DashboardProps) {
    const { props: sharedProps } = usePage<SharedInertiaProps>();
    const effectiveAccess = sharedProps.effectiveAccess ?? sharedProps.navigation?.effective_access ?? null;
    const resolvedReadOnly = Boolean(
        isReadOnly ??
            effectiveAccess?.is_read_only ??
            sharedProps.navigation?.is_read_only ??
            false
    );
    const allowQueueWrites = !resolvedReadOnly && (canManageQueue ?? effectiveAccess?.actions?.canCheckIn ?? true);
    const isMobile = useIsMobile(768);
    const [apptFilter, setApptFilter] = useState<AppointmentFilter>('all');
    const [apptSearch, setApptSearch] = useState<string>('');
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Walk-in form state
    const [selectedPatientId, setSelectedPatientId] = useState<string>(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            return params.get('patient_id') || '';
        }
        return '';
    });
    const [assignToPrimary, setAssignToPrimary] = useState<boolean>(true);
    const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');

    // Modals state
    const [walkInSuccess, setWalkInSuccess] = useState<WalkInSuccessTicket | null>(null);
    const [reassignTicket, setReassignTicket] = useState<QueueTicketItem | null>(null);
    const [newDentistId, setNewDentistId] = useState<string>('');
    const [reassignReason, setReassignReason] = useState<string>('');
    const [cancelTicket, setCancelTicket] = useState<QueueTicketItem | null>(null);
    const [cancelReason, setCancelReason] = useState<string>('');

    useEffect(() => {
        if (!walkInSuccess && !reassignTicket && !cancelTicket) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (walkInSuccess) {
                setWalkInSuccess(null);
                return;
            }
            if (cancelTicket) {
                setCancelTicket(null);
                return;
            }
            if (reassignTicket) {
                setReassignTicket(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [walkInSuccess, reassignTicket, cancelTicket]);

    // Real-time SSE synchronization with named `calendar.changed` listener & exponential backoff
    useEffect(() => {
        if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
            return;
        }

        let isMounted = true;
        let eventSource: EventSource | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let reloadDebounceTimer: ReturnType<typeof setTimeout> | null = null;
        let reconnectAttempt = 0;
        let isReloading = false;
        let unauthorized = false;

        const branchId = branch?.id || 1;
        const streamUrl = `/app/calendar/stream?branch_id=${branchId}`;

        const scheduleReload = () => {
            if (!isMounted) return;
            if (reloadDebounceTimer) {
                clearTimeout(reloadDebounceTimer);
            }
            reloadDebounceTimer = setTimeout(() => {
                if (!isMounted || isReloading) return;
                isReloading = true;
                router.reload({
                    only: ['metrics', 'queueTickets', 'appointments', 'pendingWalkIns'],
                    onFinish: () => {
                        isReloading = false;
                    },
                });
            }, 300);
        };

        const handleCalendarChanged = () => {
            reconnectAttempt = 0;
            scheduleReload();
        };

        const handleResyncRequired = () => {
            reconnectAttempt = 0;
            scheduleReload();
        };

        const handleReady = () => {
            reconnectAttempt = 0;
        };

        const cleanupSource = () => {
            if (eventSource) {
                if (typeof eventSource.removeEventListener === 'function') {
                    eventSource.removeEventListener('calendar.changed', handleCalendarChanged);
                    eventSource.removeEventListener('calendar.resync_required', handleResyncRequired);
                    eventSource.removeEventListener('calendar.ready', handleReady);
                    eventSource.removeEventListener('calendar.unauthorized', handleUnauthorized);
                }
                try {
                    eventSource.close();
                } catch {
                    // Safe close
                }
                eventSource = null;
            }
        };

        const handleUnauthorized = () => {
            unauthorized = true;
            cleanupSource();
        };

        const connect = () => {
            if (!isMounted || unauthorized) return;
            cleanupSource();

            const es = new EventSource(streamUrl, { withCredentials: true });
            eventSource = es;

            es.onopen = () => {
                reconnectAttempt = 0;
            };

            if (typeof es.addEventListener === 'function') {
                es.addEventListener('calendar.ready', handleReady);
                es.addEventListener('calendar.changed', handleCalendarChanged);
                es.addEventListener('calendar.resync_required', handleResyncRequired);
                es.addEventListener('calendar.unauthorized', handleUnauthorized);
            }

            es.onerror = () => {
                if (!isMounted || unauthorized) return;
                cleanupSource();
                const delayMs = Math.min(30000, 1000 * Math.pow(2, reconnectAttempt));
                reconnectAttempt += 1;
                reconnectTimer = setTimeout(() => {
                    if (isMounted && !unauthorized) {
                        connect();
                    }
                }, delayMs);
            };
        };

        connect();

        return () => {
            isMounted = false;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
            }
            if (reloadDebounceTimer) {
                clearTimeout(reloadDebounceTimer);
            }
            cleanupSource();
        };
    }, [branch?.id]);

    // Handle Quick Check-In from Table
    const handleCheckInSubmit = async (appt: AppointmentItem) => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post('/app/queue/tickets', {
                patient_id: appt.patient_id,
                appointment_id: appt.id,
                dentist_user_id: appt.dentist_user_id,
                queue_type: appt.scheduling_type,
            });

            if (res.data && res.data.success) {
                setActionMessage(`Checked in successfully! Queue Code: ${res.data.queue_code}`);
                router.reload({ only: ['metrics', 'queueTickets', 'appointments', 'pendingWalkIns'] });
            } else {
                setErrorMessage(res.data?.message || res.data?.error || 'Failed to check in appointment.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error during check-in.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    // Handle Add Walk-In Submit
    const handleAddWalkIn = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        if (!selectedPatientId) {
            setErrorMessage('Please select a patient.');
            return;
        }

        setIsSubmitting(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const docId = assignToPrimary && selectedDoctorId ? parseInt(selectedDoctorId, 10) : null;
            const res = await axios.post('/app/queue/tickets', {
                patient_id: parseInt(selectedPatientId, 10),
                dentist_user_id: docId,
                is_walk_in: true,
                queue_type: 'walk_in',
            });

            if (res.data && res.data.success) {
                const patientObj = patientOptions.find((p) => String(p.id) === selectedPatientId);
                const doctorObj = dentists.find((d) => String(d.id) === selectedDoctorId);
                const docName = assignToPrimary && doctorObj ? doctorObj.name : 'Next Available Doctor';
                const patName = patientObj ? patientObj.name : 'Valued Patient';
                const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

                setWalkInSuccess({
                    queue_code: res.data.queue_code,
                    queue_number: res.data.queue_number,
                    patient_name: patName,
                    doctor_name: docName,
                    arrival_time: timeStr,
                });
                setActionMessage(`Walk-in admitted! Ticket Code: ${res.data.queue_code}`);
                setSelectedPatientId('');
                router.reload({ only: ['metrics', 'queueTickets', 'appointments', 'pendingWalkIns'] });
            } else {
                setErrorMessage(res.data?.message || res.data?.error || 'Failed to admit walk-in ticket.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error admitting walk-in.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    // Handle Substitute Reassignment
    const handleReassignSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        if (!reassignTicket || !newDentistId) return;

        setIsSubmitting(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.patch(`/app/queue/tickets/${reassignTicket.id}/assign`, {
                dentist_user_id: parseInt(newDentistId, 10),
                reason: reassignReason || 'Reassigned at front desk',
            });

            if (res.data && res.data.success) {
                const rawDentistFirst = String(res.data.ticket?.dentist?.first_name || 'selected dentist').trim();
                const cleanDentistFirst = rawDentistFirst.replace(/^(?:dr\.?\s+)+/i, '').trim() || 'selected dentist';
                setActionMessage(`Ticket ${reassignTicket.queue_code} reassigned to Dr. ${cleanDentistFirst}`);
                setReassignTicket(null);
                setReassignReason('');
                setNewDentistId('');
                router.reload({ only: ['metrics', 'queueTickets', 'appointments'] });
            } else {
                setErrorMessage(res.data?.message || res.data?.error || 'Failed to reassign dentist.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error during reassignment.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    // Handle Ticket Cancellation
    const handleCancelSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        if (!cancelTicket) return;

        setIsSubmitting(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${cancelTicket.id}/cancel`, {
                reason: cancelReason || 'Cancelled at front desk',
            });

            if (res.data && res.data.success) {
                setActionMessage(`Ticket ${cancelTicket.queue_code} has been cancelled.`);
                setCancelTicket(null);
                setCancelReason('');
                router.reload({ only: ['metrics', 'queueTickets', 'appointments'] });
            } else {
                setErrorMessage(res.data?.message || res.data?.error || 'Failed to cancel ticket.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error cancelling ticket.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const isScheduledStatus = (status: string) => ['scheduled', 'confirmed'].includes(status);

    // Filter appointments and counts in memoized passes
    const {
        waitingApptsCount,
        inConsultApptsCount,
        walkinApptsCount,
        completedApptsCount,
        scheduledApptsCount,
        noShowApptsCount,
    } = useMemo(() => {
        let waiting = 0;
        let inConsult = 0;
        let walkin = 0;
        let completed = 0;
        let scheduled = 0;
        let noShow = 0;
        for (const a of appointments) {
            if (a.status === 'checked_in' || a.has_active_ticket) waiting += 1;
            if (a.status === 'in_consultation') inConsult += 1;
            if (a.scheduling_type === 'walk_in') walkin += 1;
            if (a.status === 'completed') completed += 1;
            if (isScheduledStatus(a.status) && !a.has_active_ticket) scheduled += 1;
            if (a.status === 'no_show') noShow += 1;
        }
        return {
            waitingApptsCount: waiting,
            inConsultApptsCount: inConsult,
            walkinApptsCount: walkin,
            completedApptsCount: completed,
            scheduledApptsCount: scheduled,
            noShowApptsCount: noShow,
        };
    }, [appointments]);

    const filteredAppointments = useMemo(() => {
        const q = apptSearch.trim().toLowerCase();
        return appointments.filter((appt) => {
            const matchesStatus = (() => {
                if (apptFilter === 'all') return true;
                if (apptFilter === 'waiting') return appt.status === 'checked_in' || appt.has_active_ticket;
                if (apptFilter === 'in_consultation') return appt.status === 'in_consultation';
                if (apptFilter === 'walkin') return appt.scheduling_type === 'walk_in';
                if (apptFilter === 'completed') return appt.status === 'completed';
                if (apptFilter === 'scheduled') return isScheduledStatus(appt.status) && !appt.has_active_ticket;
                if (apptFilter === 'no_show') return appt.status === 'no_show';
                return true;
            })();
            if (!matchesStatus) return false;
            if (!q) return true;
            const haystack = [
                appt.patient_name,
                appt.chart_number,
                appt.dentist_name,
                appt.active_ticket_code,
                appt.scheduling_type,
                appt.status,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return haystack.includes(q);
        });
    }, [appointments, apptFilter, apptSearch]);

    // Deterministic client-side pagination (REQ-MODA-181 — 5 rows/page per Staff Manual p. 1)
    const APPOINTMENTS_PER_PAGE = 5;
    const totalFilteredAppointments = filteredAppointments.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredAppointments / APPOINTMENTS_PER_PAGE));
    const safePage = Math.min(currentPage, totalPages);
    const pageStartIndex = (safePage - 1) * APPOINTMENTS_PER_PAGE;
    const pageEndIndex = Math.min(pageStartIndex + APPOINTMENTS_PER_PAGE, totalFilteredAppointments);
    const paginatedAppointments = useMemo(
        () => filteredAppointments.slice(pageStartIndex, pageStartIndex + APPOINTMENTS_PER_PAGE),
        [filteredAppointments, pageStartIndex]
    );

    useEffect(() => {
        setCurrentPage(1);
    }, [apptFilter, apptSearch]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const visiblePageNumbers = useMemo(() => {
        const pages: number[] = [];
        const maxButtons = 5;
        let start = Math.max(1, safePage - 2);
        const end = Math.min(totalPages, start + maxButtons - 1);
        start = Math.max(1, end - maxButtons + 1);
        for (let p = start; p <= end; p += 1) {
            pages.push(p);
        }
        return pages;
    }, [safePage, totalPages]);

    return (
        <AppShellLayout
            activeSection="reception"
        >
            <Head title="Staff Dashboard — Reception & Queue" />

            <div className="space-y-6 max-w-7xl mx-auto">
                {/* State Feedback Banners */}
                {actionMessage && (
                    <AlertBanner
                        tone="success"
                        title="Success"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionMessage(null)}
                                className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 underline"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionMessage}
                    </AlertBanner>
                )}
                {errorMessage && (
                    <AlertBanner
                        tone="danger"
                        title="Notice"
                        action={
                            <button
                                type="button"
                                onClick={() => setErrorMessage(null)}
                                className="text-xs font-semibold text-rose-800 hover:text-rose-950 underline"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {errorMessage}
                    </AlertBanner>
                )}

                {/* Header Action Bar (Fix QC-VIS-04) */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h2 className="text-xl font-black text-slate-900 tracking-tight">Reception & Queue Operations</h2>
                        <p className="text-xs text-slate-500 font-medium">Live patient check-in, walk-in admittance, and doctor queue management.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => window.open('/app/queue/public-display', '_blank')}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
                        >
                            <svg className="w-4 h-4 text-blue-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                            </svg>
                            <span>Open Public TV Display</span>
                        </button>
                    </div>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    1. ROW OF 4 UNIFORM KPI CARDS (Legacy V1 Parity)
                    ═══════════════════════════════════════════════════════════ */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4">
                    {/* Patients Waiting */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs hover:shadow-md transition-all flex items-center justify-between">
                        <div>
                            <div className="text-xs font-semibold text-slate-500 mb-1">
                                Patients Waiting
                            </div>
                            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums">
                                {metrics.waiting}
                            </div>
                            <span className="inline-flex items-center px-2 py-0.5 mt-2 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/70">
                                In Reception
                            </span>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center shrink-0 shadow-xs">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        </div>
                    </div>

                    {/* In Consultation */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs hover:shadow-md transition-all flex items-center justify-between">
                        <div>
                            <div className="text-xs font-semibold text-slate-500 mb-1">
                                In Consultation
                            </div>
                            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums">
                                {metrics.current}
                            </div>
                            <span className="inline-flex items-center px-2 py-0.5 mt-2 rounded-md text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/70">
                                With Doctor
                            </span>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0 shadow-xs">
                            <svg className="w-5 h-5 fill-current" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" />
                            </svg>
                        </div>
                    </div>

                    {/* Completed Visits */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs hover:shadow-md transition-all flex items-center justify-between">
                        <div>
                            <div className="text-xs font-semibold text-slate-500 mb-1">
                                Completed Visits
                            </div>
                            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums">
                                {metrics.done}
                            </div>
                            <span className="inline-flex items-center px-2 py-0.5 mt-2 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                Done Today
                            </span>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0 shadow-xs">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        </div>
                    </div>

                    {/* Today's Confirmed */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs hover:shadow-md transition-all border-l-4 border-l-purple-600 flex items-center justify-between">
                        <div>
                            <div className="text-xs font-semibold text-slate-500 mb-1">
                                Today's Confirmed
                            </div>
                            <div className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums">
                                {metrics.confirmed}
                            </div>
                            <span className="inline-flex items-center px-2 py-0.5 mt-2 rounded-md text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/70">
                                Scheduled
                            </span>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center shrink-0 shadow-xs">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        </div>
                    </div>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    2. OPERATIONS ROW: TWO COLUMNS (Legacy V1 Parity)
                    ═══════════════════════════════════════════════════════════ */}
                <div className="grid grid-cols-12 gap-6">
                    {/* Left Master Column: Today's Appointments (col-span-12 xl:col-span-8) */}
                    <div className="col-span-12 xl:col-span-8 flex flex-col">
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col h-full overflow-hidden">
                            {/* Card Header with Title, Search, and Segmented Status Pills */}
                            <div className="p-3 sm:p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 bg-slate-50/40">
                                <div className="flex items-center gap-3 flex-wrap">
                                    <div className="flex items-center gap-2">
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                        </svg>
                                        <h2 className="text-base font-bold text-slate-900 whitespace-nowrap">
                                            Appointments
                                        </h2>
                                    </div>
                                    <input
                                        id="searchWorkspace"
                                        data-testid="staff-appointments-search"
                                        type="search"
                                        value={apptSearch}
                                        onChange={(e) => setApptSearch(e.target.value)}
                                        placeholder="Search appointments..."
                                        aria-label="Search appointments"
                                        className="px-3 py-1 text-xs rounded-full border border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-44 sm:w-52"
                                    />
                                </div>

                                {/* Segmented Filter Pills Rail (Single-line, horizontally scrollable on mobile) */}
                                <div className="bg-slate-100/90 p-0.5 rounded-full border border-slate-200/80 inline-flex items-center gap-0.5 flex-nowrap overflow-x-auto pb-0 shrink-0 max-w-full">
                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('all')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'all'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>All</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'all' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {appointments.length}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('in_consultation')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'in_consultation'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>In Consultation</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'in_consultation' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {inConsultApptsCount}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('waiting')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'waiting'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>Waiting</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'waiting' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {waitingApptsCount}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('walkin')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'walkin'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>Walk-in</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'walkin' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {walkinApptsCount}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('completed')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'completed'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>Done</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'completed' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {completedApptsCount}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('scheduled')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'scheduled'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>Scheduled</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'scheduled' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {scheduledApptsCount}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setApptFilter('no_show')}
                                        className={`px-2 py-0.5 rounded-full text-[11px] transition-all flex items-center gap-1 whitespace-nowrap ${
                                            apptFilter === 'no_show'
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-semibold'
                                        }`}
                                    >
                                        <span>No Show</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${apptFilter === 'no_show' ? 'bg-blue-600 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                                            {noShowApptsCount}
                                        </span>
                                    </button>
                                </div>
                            </div>

                            {/* Table of Appointments (Desktop view) */}
                            {!isMobile && (
                            <div className="overflow-x-auto flex-grow">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50/90 text-slate-500 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200/80">
                                        <tr>
                                            <th className="py-3 px-3.5">CODE</th>
                                            <th className="py-3 px-3.5">TIME</th>
                                            <th className="py-3 px-4">PATIENT</th>
                                            <th className="py-3 px-3.5">DOCTOR</th>
                                            <th className="py-3 px-3.5">TYPE</th>
                                            <th className="py-3 px-3.5">STATUS</th>
                                            <th className="py-3 px-4 text-right">ACTION</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-slate-700">
                                        {filteredAppointments.length === 0 ? (
                                            <tr>
                                                <td colSpan={7} className="py-14 text-center text-slate-400">
                                                    <div className="flex flex-col items-center justify-center">
                                                        <svg className="w-10 h-10 mb-2.5 text-slate-300 stroke-[1.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
                                                        </svg>
                                                        <p className="font-semibold text-slate-700 text-sm">No matching appointments found today.</p>
                                                        <p className="text-xs text-slate-400 mt-0.5">Appointments scheduled or walk-ins registered for today will appear here.</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        ) : (
                                            paginatedAppointments.map((appt) => {
                                                const ticket = queueTickets.find((t) => t.appointment_id === appt.id && ['waiting', 'current', 'pending'].includes(t.status));

                                                return (
                                                    <tr key={appt.id} className="hover:bg-slate-50/70 transition-colors">
                                                        <td className="py-3.5 px-3.5 font-mono font-bold text-blue-700">
                                                            {appt.active_ticket_code || ticket?.queue_code || (
                                                                <span className="text-slate-300 font-normal">—</span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-3.5 font-medium text-slate-900 whitespace-nowrap tabular-nums">
                                                            {appt.time_display}
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            <div className="font-bold text-slate-900 leading-tight">{appt.patient_name}</div>
                                                            {appt.chart_number && (
                                                                <span className="text-[10px] text-slate-400 font-mono font-medium">#{appt.chart_number}</span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-3.5 text-slate-700 font-medium whitespace-nowrap">
                                                            {appt.dentist_name}
                                                        </td>
                                                        <td className="py-3.5 px-3.5">
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 uppercase">
                                                                {appt.scheduling_type === 'open_time' ? 'Open Time' : appt.scheduling_type === 'walk_in' ? 'Walk-in' : 'Fixed'}
                                                            </span>
                                                        </td>
                                                        <td className="py-3.5 px-3.5 whitespace-nowrap">
                                                            {appt.status === 'checked_in' || appt.has_active_ticket ? (
                                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
                                                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                                                                    <span>Waiting ({ticket?.queue_code || appt.active_ticket_code})</span>
                                                                </span>
                                                            ) : appt.status === 'in_consultation' ? (
                                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80">
                                                                    <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
                                                                    <span>In Consultation</span>
                                                                </span>
                                                            ) : appt.status === 'completed' ? (
                                                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                                                                    Done
                                                                </span>
                                                            ) : isScheduledStatus(appt.status) ? (
                                                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/80">
                                                                    Scheduled
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                                    {appt.status}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                                            {!allowQueueWrites ? (
                                                                <Link
                                                                    href={`/app/patients?patient_id=${appt.patient_id}`}
                                                                    data-testid={`staff-appt-view-${appt.id}`}
                                                                    className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center"
                                                                >
                                                                    View
                                                                </Link>
                                                            ) : (!appt.has_active_ticket && isScheduledStatus(appt.status)) ? (
                                                                <button
                                                                    type="button"
                                                                    disabled={isSubmitting}
                                                                    onClick={() => handleCheckInSubmit(appt)}
                                                                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all inline-flex items-center justify-center hover:shadow-sm"
                                                                >
                                                                    Check In
                                                                </button>
                                                            ) : ticket ? (
                                                                <div className="inline-flex items-center gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setReassignTicket(ticket);
                                                                            setNewDentistId(ticket.dentist_user_id ? String(ticket.dentist_user_id) : '');
                                                                        }}
                                                                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors"
                                                                    >
                                                                        Reassign
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setCancelTicket(ticket)}
                                                                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg text-[11px] transition-colors"
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <Link
                                                                    href={`/app/patients?patient_id=${appt.patient_id}`}
                                                                    data-testid={`staff-appt-view-${appt.id}`}
                                                                    className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center"
                                                                >
                                                                    View
                                                                </Link>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            )}

                            {/* Stacked Cards of Appointments (Mobile view) */}
                            {isMobile && (
                            <div className="divide-y divide-slate-100 flex-grow">
                                {filteredAppointments.length === 0 ? (
                                    <div className="py-12 text-center text-slate-400 p-4">
                                        <p className="font-semibold text-slate-700 text-sm">No matching appointments found today.</p>
                                        <p className="text-xs text-slate-400 mt-0.5">Appointments scheduled or walk-ins registered for today will appear here.</p>
                                    </div>
                                ) : (
                                    paginatedAppointments.map((appt) => {
                                        const ticket = queueTickets.find((t) => t.appointment_id === appt.id && ['waiting', 'current', 'pending'].includes(t.status));

                                        return (
                                            <div key={`m-staff-appt-${appt.id}`} className="p-4 space-y-3">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono font-bold text-xs text-blue-700">
                                                                {appt.active_ticket_code || ticket?.queue_code || '—'}
                                                            </span>
                                                            <span className="text-xs font-semibold text-slate-900 tabular-nums">
                                                                {appt.time_display}
                                                            </span>
                                                        </div>
                                                        <div className="font-bold text-slate-900 text-sm mt-0.5">
                                                            {appt.patient_name}
                                                        </div>
                                                        {appt.chart_number && (
                                                            <span className="text-[10px] text-slate-400 font-mono font-medium">#{appt.chart_number}</span>
                                                        )}
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 uppercase">
                                                            {appt.scheduling_type === 'open_time' ? 'Open Time' : appt.scheduling_type === 'walk_in' ? 'Walk-in' : 'Fixed'}
                                                        </span>
                                                        <div className="text-[11px] text-slate-500 mt-1 font-medium">
                                                            {appt.dentist_name}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-50">
                                                    <div>
                                                        {appt.status === 'checked_in' || appt.has_active_ticket ? (
                                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
                                                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                                                                <span>Waiting ({ticket?.queue_code || appt.active_ticket_code})</span>
                                                            </span>
                                                        ) : appt.status === 'in_consultation' ? (
                                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80">
                                                                <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
                                                                <span>In Consultation</span>
                                                            </span>
                                                        ) : appt.status === 'completed' ? (
                                                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                                                                Done
                                                            </span>
                                                        ) : isScheduledStatus(appt.status) ? (
                                                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/80">
                                                                Scheduled
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                                {appt.status}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="flex items-center gap-2">
                                                        {!allowQueueWrites ? (
                                                            <Link
                                                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                                                className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center"
                                                            >
                                                                View
                                                            </Link>
                                                        ) : (!appt.has_active_ticket && isScheduledStatus(appt.status)) ? (
                                                            <button
                                                                type="button"
                                                                disabled={isSubmitting}
                                                                onClick={() => handleCheckInSubmit(appt)}
                                                                className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all inline-flex items-center justify-center hover:shadow-sm disabled:opacity-50"
                                                            >
                                                                Check In
                                                            </button>
                                                        ) : ticket ? (
                                                            <div className="inline-flex items-center gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setReassignTicket(ticket);
                                                                        setNewDentistId(ticket.dentist_user_id ? String(ticket.dentist_user_id) : '');
                                                                    }}
                                                                    className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center"
                                                                >
                                                                    Reassign
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setCancelTicket(ticket)}
                                                                    className="min-h-[44px] px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <Link
                                                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                                                className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center"
                                                            >
                                                                View
                                                            </Link>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                            )}

                            {/* Card Footer with REQ-MODA-181 Pagination Stepper */}
                            <div className="p-3.5 px-5 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                                <span data-testid="staff-appointments-summary" className="font-medium">
                                    {totalFilteredAppointments === 0
                                        ? 'Showing 0 of 0 appointments'
                                        : `Showing ${pageStartIndex + 1}–${pageEndIndex} of ${totalFilteredAppointments} appointments`}
                                </span>
                                <div className="flex flex-wrap items-center gap-3">
                                    <nav
                                        aria-label="Appointments pagination"
                                        data-testid="staff-appointments-pagination"
                                        className="inline-flex items-center gap-1"
                                    >
                                        <button
                                            type="button"
                                            data-testid="staff-appointments-prev"
                                            aria-label="Previous page"
                                            disabled={safePage <= 1}
                                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition-colors"
                                        >
                                            &laquo;
                                        </button>
                                        {visiblePageNumbers.map((pageNum) => (
                                            <button
                                                key={pageNum}
                                                type="button"
                                                data-testid={`staff-appointments-page-${pageNum}`}
                                                aria-current={pageNum === safePage ? 'page' : undefined}
                                                onClick={() => setCurrentPage(pageNum)}
                                                className={`min-w-[28px] px-2 py-1 rounded-lg border text-xs font-bold transition-colors ${
                                                    pageNum === safePage
                                                        ? 'bg-[#122a50] text-white border-[#122a50] shadow-2xs'
                                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                {pageNum}
                                            </button>
                                        ))}
                                        <button
                                            type="button"
                                            data-testid="staff-appointments-next"
                                            aria-label="Next page"
                                            disabled={safePage >= totalPages}
                                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition-colors"
                                        >
                                            &raquo;
                                        </button>
                                    </nav>
                                    <span className="text-[11px] text-slate-400 hidden sm:inline-flex items-center gap-1">
                                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                                        Auto-synchronized via Server-Sent Events
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Right Column: Walk-in Widget (col-span-12 xl:col-span-4) */}
                    <div className="col-span-12 xl:col-span-4 flex flex-col gap-6">
                        {/* 1. Walk-In Intake Form Card (Legacy V1 Parity) */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col">
                            <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
                                <svg className="w-4 h-4 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                                <h3 className="font-bold text-slate-900 text-base">
                                    Walk-in
                                </h3>
                            </div>

                            {!allowQueueWrites ? (
                                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                                    <p className="font-bold">Read-Only Queue History</p>
                                    <p className="text-amber-800 leading-relaxed">
                                        Walk-in admittance and queue check-in controls are disabled while the clinic subscription is in read-only mode.
                                    </p>
                                </div>
                            ) : (
                            <form onSubmit={handleAddWalkIn} className="space-y-4">
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="block text-xs font-semibold text-slate-700">
                                            Select Patient
                                        </label>
                                        <a
                                            href="/app/patients"
                                            className="text-[11px] font-semibold text-[#354a78] hover:underline"
                                        >
                                            + Register / Directory
                                        </a>
                                    </div>
                                    <select
                                        data-testid="walkin-patient-select"
                                        value={selectedPatientId}
                                        onChange={(e) => setSelectedPatientId(e.target.value)}
                                        className="w-full text-xs rounded-xl border-slate-200 shadow-2xs focus:border-blue-500 focus:ring-blue-500 p-2.5 bg-slate-50/60 font-medium"
                                    >
                                        <option value="">Select a patient...</option>
                                        {patientOptions.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name} {p.chart_number ? `(#${p.chart_number})` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Modern Toggle: Assign to Primary Doctor */}
                                <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <span className="text-xs font-bold text-slate-900 block">Assign to Primary Doctor</span>
                                            <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                                                If off, placed in Unassigned Queue for any available doctor.
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={assignToPrimary}
                                            onClick={() => setAssignToPrimary(!assignToPrimary)}
                                            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                                                assignToPrimary ? 'bg-blue-600' : 'bg-slate-300'
                                            }`}
                                        >
                                            <span
                                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                                                    assignToPrimary ? 'translate-x-5' : 'translate-x-0'
                                                }`}
                                            />
                                        </button>
                                    </div>
                                </div>

                                {/* Doctor Selection (if assigned) */}
                                {assignToPrimary && (
                                    <div className="pt-1">
                                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                            Select Attending Doctor
                                        </label>
                                        <select
                                            data-testid="walkin-doctor-select"
                                            value={selectedDoctorId}
                                            onChange={(e) => setSelectedDoctorId(e.target.value)}
                                            className="w-full text-xs rounded-xl border-slate-200 shadow-2xs focus:border-blue-500 focus:ring-blue-500 p-2.5 bg-slate-50/60 font-medium"
                                        >
                                            <option value="">Choose doctor on duty...</option>
                                            {dentists.map((d) => (
                                                <option key={d.id} value={d.id}>
                                                    {d.name} ({d.specialization}) — {d.queue_status === 'available' ? 'Available' : d.queue_status === 'break_time' ? 'Break' : 'Busy'}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    data-testid="btnSubmitWalkIn"
                                    disabled={isSubmitting || !selectedPatientId}
                                    className="w-full py-3 px-4 min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center mt-2 cursor-pointer"
                                >
                                    <span>{isSubmitting ? 'Admitting...' : '+ Add Walk-in'}</span>
                                </button>

                                <p className="text-[11px] text-slate-400 text-center leading-tight">
                                    Unassigned walk-ins appear in the queue for any doctor to claim.
                                </p>
                            </form>
                            )}
                        </div>

                        {/* 2. Dentist Duty & Availability Status Card */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col">
                            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-100">
                                <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                                    Dentist Duty & Availability
                                </h3>
                                <span className="text-[11px] text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded-full">
                                    {dentists.length} Doctors
                                </span>
                            </div>

                            <div className="space-y-2">
                                {dentists.map((doc) => (
                                    <div key={doc.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70 text-xs hover:bg-slate-50 transition-colors">
                                        <div className="flex items-center gap-2.5">
                                            <div className="h-7 w-7 rounded-full bg-blue-100 text-blue-800 font-bold flex items-center justify-center text-[11px]">
                                                {doc.name.replace(/^(Dr\.|Doctor)\s*/i, '').charAt(0)}
                                            </div>
                                            <div>
                                                <div className="font-bold text-slate-900 leading-tight">{doc.name}</div>
                                                <div className="text-[10px] text-slate-500">{doc.specialization}</div>
                                            </div>
                                        </div>
                                        <div>
                                            {doc.queue_status === 'available' ? (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    Available
                                                </span>
                                            ) : doc.queue_status === 'break_time' ? (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                    Break Time
                                                </span>
                                            ) : doc.queue_status === 'rest_day' ? (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                                    Rest Day
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                    Idle
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* MODAL: Alternate Dentist Reassignment */}
            {reassignTicket && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Reassign Substitute Dentist"
                >
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
                            <h3 className="font-bold text-slate-900 text-base">
                                Reassign Substitute Dentist
                            </h3>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setReassignTicket(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
                            >
                                &times;
                            </button>
                        </div>

                        <form onSubmit={handleReassignSubmit} className="space-y-4">
                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                                <div className="font-semibold text-slate-800">
                                    Ticket: <span className="font-mono text-blue-700">{reassignTicket.queue_code}</span>
                                </div>
                                <div className="text-slate-600 mt-1 font-medium">Patient: {reassignTicket.patient_name}</div>
                                <div className="text-slate-500 text-[11px] mt-0.5">
                                    Originally Assigned: {reassignTicket.dentist_name}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Select Alternate Dentist
                                </label>
                                <select
                                    value={newDentistId}
                                    onChange={(e) => setNewDentistId(e.target.value)}
                                    required
                                    className="w-full text-xs rounded-xl border-slate-200 shadow-2xs focus:border-blue-500 focus:ring-blue-500 p-2.5 bg-slate-50"
                                >
                                    <option value="">Choose an available dentist...</option>
                                    {dentists
                                        .filter((d) => d.id !== reassignTicket.dentist_user_id)
                                        .map((d) => (
                                            <option key={d.id} value={d.id} disabled={d.queue_status === 'rest_day'}>
                                                {d.name} ({d.specialization}) — {d.queue_status === 'available' ? 'Available' : d.queue_status === 'break_time' ? 'Break' : d.queue_status === 'rest_day' ? 'Rest Day' : 'Idle'}
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Reason for Reassignment
                                </label>
                                <textarea
                                    value={reassignReason}
                                    onChange={(e) => setReassignReason(e.target.value)}
                                    placeholder="e.g. Scheduled dentist delayed or accommodating walk-in flow..."
                                    rows={2}
                                    className="w-full text-xs rounded-xl border-slate-200 shadow-2xs focus:border-blue-500 focus:ring-blue-500 p-2.5 bg-slate-50"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setReassignTicket(null)}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors inline-flex items-center justify-center"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting || !newDentistId}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 inline-flex items-center justify-center"
                                >
                                    {isSubmitting ? 'Reassigning...' : 'Confirm Reassignment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: Cancel Queue Ticket */}
            {cancelTicket && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Cancel Queue Ticket"
                >
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
                            <h3 className="font-bold text-rose-700 text-base">
                                Cancel Queue Ticket
                            </h3>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setCancelTicket(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
                            >
                                &times;
                            </button>
                        </div>

                        <form onSubmit={handleCancelSubmit} className="space-y-4">
                            <p className="text-xs text-slate-600">
                                Are you sure you want to cancel ticket <strong className="font-mono text-slate-900">{cancelTicket.queue_code}</strong> for patient <strong className="text-slate-900">{cancelTicket.patient_name}</strong>?
                            </p>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Cancellation Reason
                                </label>
                                <textarea
                                    value={cancelReason}
                                    onChange={(e) => setCancelReason(e.target.value)}
                                    placeholder="e.g. Patient left clinic, emergency cancellation..."
                                    rows={2}
                                    required
                                    className="w-full text-xs rounded-xl border-slate-200 shadow-2xs focus:border-rose-500 focus:ring-rose-500 p-2.5 bg-slate-50"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setCancelTicket(null)}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors inline-flex items-center justify-center"
                                >
                                    Keep Ticket
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 inline-flex items-center justify-center"
                                >
                                    {isSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: Walk-In Ticket Success & Thermal Print */}
            {walkInSuccess && (
                <div
                    id="walkinSuccessModal"
                    data-testid="walkin-success-modal"
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Walk-In Ticket Created"
                >
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="text-center mb-5">
                            <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center text-xl font-bold mb-3 shadow-inner">
                                ✓
                            </div>
                            <h3 className="text-xl font-black text-slate-900 tracking-tight">
                                Walk-In Ticket Created
                            </h3>
                            <p className="text-xs text-slate-500 mt-1">
                                Patient is now registered in the live queue.
                            </p>
                        </div>

                        {/* High-Contrast Ticket Slip Preview */}
                        <div className="rounded-2xl bg-gradient-to-br from-blue-50/80 to-slate-50 border-2 border-dashed border-blue-200 p-5 text-center mb-6 shadow-inner">
                            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1">
                                Queue Ticket Number
                            </div>
                            <div className="text-5xl font-black font-mono text-blue-700 tracking-tight py-1">
                                {walkInSuccess.queue_code}
                            </div>
                            <div className="text-xs font-semibold text-blue-600 mt-0.5">
                                Position #{walkInSuccess.queue_number} in Waiting Line
                            </div>

                            <div className="mt-4 pt-3.5 border-t border-blue-200/60 text-left space-y-1.5 text-xs">
                                <div className="flex justify-between">
                                    <span className="text-slate-500 font-medium">Patient:</span>
                                    <span className="font-bold text-slate-900">{walkInSuccess.patient_name}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500 font-medium">Attending:</span>
                                    <span className="font-bold text-slate-900">{walkInSuccess.doctor_name}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500 font-medium">Arrival Time:</span>
                                    <span className="font-mono text-slate-700">{walkInSuccess.arrival_time}</span>
                                </div>
                            </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="space-y-2.5">
                            <button
                                type="button"
                                data-testid="btn-print-ticket-slip"
                                onClick={() => window.print()}
                                className="w-full py-3 px-4 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                </svg>
                                <span>Print Ticket Slip</span>
                            </button>

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    data-testid="btn-public-screen"
                                    onClick={() => window.open('/app/queue/public-display', '_blank')}
                                    className="flex-1 py-2.5 px-3 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5"
                                >
                                    <span>Public Screen</span>
                                </button>
                                <button
                                    type="button"
                                    data-testid="btn-walkin-done"
                                    onClick={() => setWalkInSuccess(null)}
                                    className="flex-1 py-2.5 px-3 min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center"
                                >
                                    Done
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Hidden Thermal Ticket Slip for 80mm Print */}
            {walkInSuccess && (
                <ThermalTicketSlip
                    clinicName={sharedProps.tenant?.name}
                    subtitle={branch?.name || 'Main Branch'}
                    queueCode={walkInSuccess.queue_code}
                    queueNumber={walkInSuccess.queue_number}
                    arrivalTime={walkInSuccess.arrival_time}
                    doctorName={walkInSuccess.doctor_name}
                />
            )}
        </AppShellLayout>
    );
}
