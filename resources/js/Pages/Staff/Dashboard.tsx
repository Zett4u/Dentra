import React, { useState, useEffect, useMemo } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar, type TableToolbarFilterBadge } from '@/Components/ui/TableToolbar';
import { ThermalTicketSlip } from '@/Components/Queue/ThermalTicketSlip';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatClinicTime } from '@/lib/clinicTimezone';
import type { SharedInertiaProps } from '@/types/inertia';
import { useIsMobile } from '@/hooks/useIsMobile';

interface DentistOption {
    id: number;
    name: string;
    specialization: string;
    license_number: string;
    queue_status: 'available' | 'idle' | 'break_time' | 'rest_day';
    assigned_room?: string;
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
    is_no_show?: boolean;
    rescheduled_day?: string | null;
    notes?: string;
}

interface AppointmentItem {
    id: number;
    scheduling_type: string;
    scheduled_start_at: string | null;
    scheduled_end_at: string | null;
    time_display: string;
    status: string;
    rescheduled_day?: string | null;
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
        waiting_patients?: number;
        appointments_today?: number;
        walkins_today?: number;
        available_dentists?: number;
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

type AppointmentFilter = 'all' | 'in_consultation' | 'scheduled' | 'waiting' | 'walkin' | 'completed' | 'rescheduled' | 'no_show';

export default function StaffDashboard({
    metrics,
    queueTickets = [],
    appointments = [],
    pendingWalkIns,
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
    const [pageSize, setPageSize] = useState<number>(10);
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
    const [patientSearchQuery, setPatientSearchQuery] = useState('');
    const [isPatientDropdownOpen, setIsPatientDropdownOpen] = useState(false);

    const filteredPatientOptions = useMemo(() => {
        const q = patientSearchQuery.trim().toLowerCase();
        if (!q) return patientOptions;
        return patientOptions.filter((p) =>
            p.name.toLowerCase().includes(q) ||
            (p.chart_number && p.chart_number.toLowerCase().includes(q))
        );
    }, [patientOptions, patientSearchQuery]);

    const selectedPatientObj = useMemo(() => {
        return patientOptions.find((p) => String(p.id) === selectedPatientId) || null;
    }, [patientOptions, selectedPatientId]);

    // Modals state
    const [isWalkInModalOpen, setIsWalkInModalOpen] = useState(false);
    const [dentistSearch, setDentistSearch] = useState('');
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
                    only: ['metrics', 'queueTickets', 'appointments', 'pendingWalkIns', 'dentists'],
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
                const timeStr = (typeof res.data.check_in_time_label === 'string' && res.data.check_in_time_label) ? res.data.check_in_time_label : formatClinicTime(new Date(), { branch: branch as { timezone?: string } | null });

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
                return true;
            } else {
                setErrorMessage(res.data?.message || res.data?.error || 'Failed to admit walk-in ticket.');
                return false;
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error admitting walk-in.'));
            return false;
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleAdmitPendingIntake = async (intakeId: number) => {
        if (isSubmitting || !allowQueueWrites) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post('/app/queue/tickets', {
                walk_in_intake_id: intakeId,
                is_walk_in: true,
                queue_type: 'walk_in',
            });

            if (res.data && res.data.success) {
                setActionMessage(`Pending walk-in admitted to queue! Ticket Code: ${res.data.queue_code}`);
                router.reload({ only: ['metrics', 'queueTickets', 'appointments', 'pendingWalkIns'] });
            } else {
                setErrorMessage(res.data?.message || res.data?.error || 'Failed to admit pending walk-in.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error admitting pending walk-in.'));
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

    const isCheckInEligibleStatus = (status: string) => ['pending_confirmation', 'confirmed', 'needs_reschedule', 'scheduled'].includes(status);

    const formatAppointmentStatusLabel = (status: string): string => {
        const normalized = (status || '').toLowerCase();
        const statusMap: Record<string, string> = {
            pending_confirmation: 'Pending',
            confirmed: 'Confirmed',
            scheduled: 'Confirmed',
            needs_reschedule: 'Rescheduled',
            checked_in: 'Checked In',
            in_progress: 'In Consultation',
            in_consultation: 'In Consultation',
            completed: 'Completed',
            cancelled: 'Cancelled',
            no_show: 'No Show',
        };
        if (statusMap[normalized]) {
            return statusMap[normalized];
        }
        return normalized
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (ch) => ch.toUpperCase());
    };

    // Merge today's appointments and standalone walk-in queue tickets into Today's Appointments rows
    const unifiedAppointments = useMemo<AppointmentItem[]>(() => {
        const apptLinkedTicketIds = new Set(
            appointments.map((a) => a.active_ticket_id).filter((id): id is number => typeof id === 'number')
        );
        const standaloneWalkIns: AppointmentItem[] = queueTickets
            .filter(
                (t) =>
                    t.is_walk_in &&
                    !t.appointment_id &&
                    !apptLinkedTicketIds.has(t.id) &&
                    (t.status !== 'cancelled' || Boolean(t.is_no_show))
            )
            .map((t) => ({
                id: -t.id, // negative ID distinguishes standalone walk-in ticket rows
                scheduling_type: 'walk_in',
                scheduled_start_at: t.check_in_time,
                scheduled_end_at: null,
                time_display: t.check_in_time ? `Arrived ${t.check_in_time}` : 'Walk-in Arrival',
                status:
                    t.status === 'current'
                        ? 'in_consultation'
                        : t.status === 'done'
                            ? 'completed'
                            : t.is_no_show && t.rescheduled_day
                                ? 'needs_reschedule'
                                : t.is_no_show
                                    ? 'no_show'
                                    : 'checked_in',
                rescheduled_day: t.rescheduled_day ?? null,
                patient_id: t.patient_id,
                patient_name: t.patient_name,
                patient_phone: t.patient_phone,
                chart_number: t.chart_number,
                dentist_user_id: t.dentist_user_id ?? 0,
                dentist_name: t.dentist_user_id ? t.dentist_name : 'First Available Doctor',
                has_active_ticket: ['waiting', 'current', 'pending'].includes(t.status),
                active_ticket_code: t.queue_code,
                active_ticket_id: t.id,
            }));

        return [...appointments, ...standaloneWalkIns];
    }, [appointments, queueTickets]);

    // Filter appointments and counts in memoized passes
    const {
        waitingApptsCount,
        inConsultApptsCount,
        walkinApptsCount,
        completedApptsCount,
        confirmedApptsCount,
        rescheduledApptsCount,
        noShowApptsCount,
    } = useMemo(() => {
        let waiting = 0;
        let inConsult = 0;
        let walkin = 0;
        let completed = 0;
        let confirmed = 0;
        let rescheduled = 0;
        let noShow = 0;
        for (const a of unifiedAppointments) {
            const linkedTicket = queueTickets.find(
                (t) =>
                    (a.active_ticket_id && t.id === a.active_ticket_id) ||
                    (a.id > 0 && t.appointment_id === a.id && ['waiting', 'current', 'pending'].includes(t.status))
            );
            const isCurrentlyServing =
                linkedTicket?.status === 'current' || a.status === 'in_consultation' || a.status === 'in_progress';
            const isWaitingInQueue =
                !isCurrentlyServing && (a.status === 'checked_in' || a.has_active_ticket);
            const isActiveWalkIn =
                (a.scheduling_type === 'walk_in' || Boolean(linkedTicket?.is_walk_in)) &&
                !isCurrentlyServing &&
                !['completed', 'needs_reschedule', 'no_show', 'cancelled'].includes(a.status);

            if (isCurrentlyServing) inConsult += 1;
            if (isWaitingInQueue) waiting += 1;
            if (isActiveWalkIn) walkin += 1;
            if (a.status === 'completed') completed += 1;
            if (['confirmed', 'scheduled', 'pending_confirmation'].includes(a.status) && !a.has_active_ticket) confirmed += 1;
            if (a.status === 'needs_reschedule') rescheduled += 1;
            if (a.status === 'no_show' || a.status === 'cancelled') noShow += 1;
        }
        return {
            waitingApptsCount: waiting,
            inConsultApptsCount: inConsult,
            walkinApptsCount: walkin,
            completedApptsCount: completed,
            confirmedApptsCount: confirmed,
            rescheduledApptsCount: rescheduled,
            noShowApptsCount: noShow,
        };
    }, [unifiedAppointments, queueTickets]);

    const filteredAppointments = useMemo(() => {
        const q = apptSearch.trim().toLowerCase();
        return unifiedAppointments.filter((appt) => {
            const linkedTicket = queueTickets.find(
                (t) =>
                    (appt.active_ticket_id && t.id === appt.active_ticket_id) ||
                    (appt.id > 0 && t.appointment_id === appt.id && ['waiting', 'current', 'pending'].includes(t.status))
            );
            const isCurrentlyServing =
                linkedTicket?.status === 'current' || appt.status === 'in_consultation' || appt.status === 'in_progress';
            const isWaitingInQueue =
                !isCurrentlyServing && (appt.status === 'checked_in' || appt.has_active_ticket);
            const isActiveWalkIn =
                (appt.scheduling_type === 'walk_in' || Boolean(linkedTicket?.is_walk_in)) &&
                !isCurrentlyServing &&
                !['completed', 'needs_reschedule', 'no_show', 'cancelled'].includes(appt.status);

            const matchesStatus = (() => {
                if (apptFilter === 'all') return true;
                if (apptFilter === 'in_consultation') return isCurrentlyServing;
                if (apptFilter === 'scheduled') {
                    return ['confirmed', 'scheduled', 'pending_confirmation'].includes(appt.status) && !appt.has_active_ticket;
                }
                if (apptFilter === 'waiting') return isWaitingInQueue;
                if (apptFilter === 'walkin') return isActiveWalkIn;
                if (apptFilter === 'completed') return appt.status === 'completed';
                if (apptFilter === 'rescheduled') return appt.status === 'needs_reschedule';
                if (apptFilter === 'no_show') return appt.status === 'no_show' || appt.status === 'cancelled';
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
    }, [unifiedAppointments, queueTickets, apptFilter, apptSearch]);

    // Deterministic client-side pagination with selectable rows-per-page [10, 25, 50, 100]
    const totalFilteredAppointments = filteredAppointments.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredAppointments / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const pageStartIndex = (safePage - 1) * pageSize;
    const paginatedAppointments = useMemo(
        () => filteredAppointments.slice(pageStartIndex, pageStartIndex + pageSize),
        [filteredAppointments, pageStartIndex, pageSize]
    );

    useEffect(() => {
        setCurrentPage(1);
    }, [apptFilter, apptSearch, pageSize]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const appointmentFilterBadges = useMemo<TableToolbarFilterBadge[]>(
        () => [
            {
                key: 'all',
                label: 'All',
                count: unifiedAppointments.length,
                active: apptFilter === 'all',
                onClick: () => setApptFilter('all'),
            },
            {
                key: 'in_consultation',
                label: 'In Consult',
                ariaLabel: 'In Consultation',
                count: inConsultApptsCount,
                active: apptFilter === 'in_consultation',
                tone: 'info',
                onClick: () => setApptFilter('in_consultation'),
            },
            {
                key: 'scheduled',
                label: 'Confirmed',
                count: confirmedApptsCount,
                active: apptFilter === 'scheduled',
                tone: 'brand',
                onClick: () => setApptFilter('scheduled'),
            },
            {
                key: 'waiting',
                label: 'Waiting',
                count: waitingApptsCount,
                active: apptFilter === 'waiting',
                tone: 'warning',
                onClick: () => setApptFilter('waiting'),
            },
            {
                key: 'walkin',
                label: 'Walk-In',
                count: walkinApptsCount,
                active: apptFilter === 'walkin',
                tone: 'warning',
                onClick: () => setApptFilter('walkin'),
            },
            {
                key: 'completed',
                label: 'Done',
                count: completedApptsCount,
                active: apptFilter === 'completed',
                tone: 'success',
                onClick: () => setApptFilter('completed'),
            },
            {
                key: 'rescheduled',
                label: 'Rescheduled',
                count: rescheduledApptsCount,
                active: apptFilter === 'rescheduled',
                tone: 'warning',
                onClick: () => setApptFilter('rescheduled'),
            },
            {
                key: 'no_show',
                label: 'No Show',
                count: noShowApptsCount,
                active: apptFilter === 'no_show',
                tone: 'danger',
                onClick: () => setApptFilter('no_show'),
            },
        ],
        [
            unifiedAppointments.length,
            inConsultApptsCount,
            confirmedApptsCount,
            waitingApptsCount,
            walkinApptsCount,
            completedApptsCount,
            rescheduledApptsCount,
            noShowApptsCount,
            apptFilter,
        ]
    );

    const resolveAppointmentTicket = (appt: AppointmentItem): QueueTicketItem | undefined =>
        queueTickets.find(
            (t) =>
                (appt.active_ticket_id && t.id === appt.active_ticket_id) ||
                (appt.id > 0 && t.appointment_id === appt.id && ['waiting', 'current', 'pending'].includes(t.status))
        );

    const renderAppointmentStatusBadge = (appt: AppointmentItem, ticket?: QueueTicketItem) => {
        if (ticket?.status === 'current' || appt.status === 'in_consultation' || appt.status === 'in_progress') {
            return (
                <StatusBadge tone="info" size="sm" dot>
                    In Consultation
                </StatusBadge>
            );
        }
        if (appt.status === 'checked_in' || appt.has_active_ticket) {
            return (
                <StatusBadge tone="warning" size="sm" dot>
                    Waiting
                </StatusBadge>
            );
        }
        if (appt.status === 'completed') {
            return (
                <StatusBadge tone="success" size="sm">
                    Completed
                </StatusBadge>
            );
        }
        if (appt.status === 'pending_confirmation') {
            return (
                <StatusBadge tone="warning" size="sm">
                    Pending
                </StatusBadge>
            );
        }
        if (appt.status === 'confirmed') {
            return (
                <StatusBadge tone="brand" size="sm">
                    Confirmed
                </StatusBadge>
            );
        }
        if (appt.status === 'no_show' || appt.status === 'cancelled') {
            return (
                <StatusBadge tone="danger" size="sm">
                    {formatAppointmentStatusLabel(appt.status)}
                </StatusBadge>
            );
        }
        return (
            <StatusBadge status={appt.status} size="sm">
                {formatAppointmentStatusLabel(appt.status)}
            </StatusBadge>
        );
    };

    const appointmentColumns: DataTableColumn<AppointmentItem>[] = [
        {
            key: 'patient',
            header: 'Patient',
            kind: 'text',
            sortValue: (appt) => appt.patient_name,
            render: (appt) => (
                <div className="font-semibold text-slate-900 leading-tight truncate max-w-[200px]" title={appt.patient_name}>
                    {appt.patient_name}
                </div>
            ),
        },
        {
            key: 'schedule',
            header: 'Schedule',
            kind: 'datetime',
            sortValue: (appt) => appt.scheduled_start_at ?? appt.time_display,
            render: (appt) => {
                const ticket = resolveAppointmentTicket(appt);
                const isWalkInRow = appt.scheduling_type === 'walk_in' || Boolean(ticket?.is_walk_in);
                const isOpenTime = appt.scheduling_type === 'open_time';
                const compactTimeDisplay = isOpenTime
                    ? 'Flexible Slot'
                    : (appt.time_display || 'Flexible').replace('Open Time (Anytime)', 'Flexible Slot');
                return (
                    <div>
                        <div className="font-semibold text-slate-900 tabular-nums text-xs leading-tight">
                            {compactTimeDisplay}
                        </div>
                        <span
                            className={`text-[10px] font-semibold uppercase tracking-wide ${isWalkInRow ? 'text-amber-700' : 'text-slate-400'
                                }`}
                        >
                            {isWalkInRow ? 'Walk-in' : isOpenTime ? 'Open Time' : 'Fixed Time'}
                        </span>
                    </div>
                );
            },
        },
        {
            key: 'doctor',
            header: 'Doctor',
            kind: 'text',
            nowrap: true,
            sortValue: (appt) => appt.dentist_name,
            render: (appt) => (
                <span className="text-slate-700 font-medium text-xs">{appt.dentist_name}</span>
            ),
        },
        {
            key: 'status',
            header: 'Status',
            kind: 'status',
            render: (appt) => renderAppointmentStatusBadge(appt, resolveAppointmentTicket(appt)),
        },
        {
            key: 'action',
            header: 'Action',
            kind: 'actions',
            render: (appt) => {
                const ticket = resolveAppointmentTicket(appt) ?? (
                    (appt.active_ticket_id || appt.id < 0)
                        ? ({
                            id: appt.active_ticket_id ?? Math.abs(appt.id),
                            queue_code: appt.active_ticket_code ?? 'W-00',
                            status: 'waiting',
                            patient_name: appt.patient_name,
                            dentist_user_id: appt.dentist_user_id,
                            dentist_name: appt.dentist_name,
                            is_walk_in: true,
                        } as QueueTicketItem)
                        : undefined
                );
                const isTicketWaitingOrPending =
                    (ticket && (ticket.status === 'waiting' || ticket.status === 'pending')) ||
                    (appt.scheduling_type === 'walk_in' &&
                        (appt.status === 'checked_in' || appt.status === 'waiting') &&
                        ticket?.status !== 'current');

                return (
                    <RowActionsCell>
                        {!allowQueueWrites ? (
                            <Link
                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                data-testid={`staff-appt-view-${appt.id}`}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                            >
                                View
                            </Link>
                        ) : isTicketWaitingOrPending && ticket ? (
                            <>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setReassignTicket(ticket);
                                        setNewDentistId(ticket.dentist_user_id ? String(ticket.dentist_user_id) : '');
                                    }}
                                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors whitespace-nowrap cursor-pointer"
                                    title="Reassign to another available dentist"
                                >
                                    Reassign
                                </button>
                                <button
                                    type="button"
                                    data-testid={`staff-appt-cancel-${appt.id}`}
                                    onClick={() => setCancelTicket(ticket)}
                                    className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg text-[11px] transition-colors whitespace-nowrap cursor-pointer"
                                    title="Cancel ticket / walk-in"
                                >
                                    Cancel
                                </button>
                                <Link
                                    href={`/app/patients?patient_id=${appt.patient_id}`}
                                    data-testid={`staff-appt-view-${appt.id}`}
                                    className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                                >
                                    View
                                </Link>
                            </>
                        ) : appt.status === 'needs_reschedule' ? (
                            <>
                                <Link
                                    href={`/app/calendar?date=${encodeURIComponent(appt.rescheduled_day || '')}&view=timeGridDay`}
                                    data-testid={`staff-appt-calendar-${appt.id}`}
                                    className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold rounded-lg text-[11px] transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                    <i className="bi bi-calendar3" aria-hidden="true" />
                                    <span>Calendar</span>
                                </Link>
                                <Link
                                    href={`/app/patients?patient_id=${appt.patient_id}`}
                                    data-testid={`staff-appt-view-${appt.id}`}
                                    className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                                >
                                    View
                                </Link>
                            </>
                        ) : !appt.has_active_ticket && !ticket && isCheckInEligibleStatus(appt.status) && appt.scheduling_type !== 'walk_in' ? (
                            <>
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => handleCheckInSubmit(appt)}
                                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs shadow-xs transition-all inline-flex items-center justify-center hover:shadow-sm whitespace-nowrap cursor-pointer"
                                >
                                    Check In
                                </button>
                                <Link
                                    href={`/app/patients?patient_id=${appt.patient_id}`}
                                    data-testid={`staff-appt-view-${appt.id}`}
                                    className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                                >
                                    View
                                </Link>
                            </>
                        ) : ['no_show', 'cancelled'].includes(appt.status) ? (
                            <>
                                {allowQueueWrites && (
                                    <Link
                                        href={
                                            appt.id > 0
                                                ? `/app/calendar?reschedule_id=${appt.id}`
                                                : `/app/calendar?patient_id=${appt.patient_id}${appt.active_ticket_id ? `&reschedule_ticket_id=${appt.active_ticket_id}` : ''}`
                                        }
                                        data-testid={`staff-appt-reschedule-${appt.id}`}
                                        className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                                    >
                                        Reschedule
                                    </Link>
                                )}
                                <Link
                                    href={`/app/patients?patient_id=${appt.patient_id}`}
                                    data-testid={`staff-appt-view-${appt.id}`}
                                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                                >
                                    View
                                </Link>
                            </>
                        ) : (
                            <Link
                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                data-testid={`staff-appt-view-${appt.id}`}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                            >
                                View
                            </Link>
                        )}
                    </RowActionsCell>
                );
            },
        },
    ];

    // Scalable searchable dentists list
    const filteredDentists = useMemo(() => {
        const q = dentistSearch.trim().toLowerCase();
        if (!q) return dentists;
        return dentists.filter(
            (d) =>
                d.name.toLowerCase().includes(q) ||
                d.specialization.toLowerCase().includes(q) ||
                (d.assigned_room && d.assigned_room.toLowerCase().includes(q))
        );
    }, [dentists, dentistSearch]);

    const getDentistCurrentAssignment = (dentistId: number, status: string) => {
        const active = queueTickets.find((t) => t.status === 'current' && t.dentist_user_id === dentistId);
        if (active) {
            return `Serving ${active.patient_name}`;
        }
        if (status === 'available') return 'Ready for Next Patient';
        if (status === 'break_time') return 'On Scheduled Break';
        if (status === 'rest_day') return 'Off Duty Today';
        return 'Idle in Clinic';
    };

    return (
        <AppShellLayout
            activeSection="reception"
            title="Reception & Queue"
        >
            <Head title="Staff Dashboard — Reception & Queue" />

            <div className="space-y-6 max-w-7xl mx-auto pb-36 sm:pb-12">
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

                {/* Header Action Bar */}
                <div className="flex items-center justify-end">
                    <button
                        type="button"
                        onClick={() => window.open('/app/queue/public-display', '_blank')}
                        className="inline-flex items-center justify-center px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold shadow-2xs hover:shadow-xs transition-all cursor-pointer"
                    >
                        <span>Open TV Display</span>
                    </button>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    1. ROW OF 4 UNIFORM KPI CARDS (Reception Workspace)
                    ═══════════════════════════════════════════════════════════ */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4">
                    {/* Waiting Patients */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:shadow-sm transition-all">
                        <div className="text-xs font-semibold text-slate-500 mb-0.5">
                            Waiting Patients
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-900 font-sans tracking-tight tabular-nums">
                            {metrics.waiting_patients ?? metrics.waiting}
                        </div>
                        <span className="inline-flex items-center px-2 py-0.5 mt-1.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 uppercase tracking-wide">
                            In Waiting Line
                        </span>
                    </div>

                    {/* Appointments Today */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:shadow-sm transition-all">
                        <div className="text-xs font-semibold text-slate-500 mb-0.5">
                            Appointments Today
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-900 font-sans tracking-tight tabular-nums">
                            {metrics.appointments_today ?? appointments.length}
                        </div>
                        <span className="inline-flex items-center px-2 py-0.5 mt-1.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-800 border border-purple-200/80 uppercase tracking-wide">
                            Scheduled Today
                        </span>
                    </div>

                    {/* Walk-ins Today */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:shadow-sm transition-all">
                        <div className="text-xs font-semibold text-slate-500 mb-0.5">
                            Walk-ins Today
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-900 font-sans tracking-tight tabular-nums">
                            {metrics.walkins_today ?? walkinApptsCount}
                        </div>
                        <span className="inline-flex items-center px-2 py-0.5 mt-1.5 rounded-md text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200/80 uppercase tracking-wide">
                            Front Desk Admitted
                        </span>
                    </div>

                    {/* Available Dentists */}
                    <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:shadow-sm transition-all">
                        <div className="text-xs font-semibold text-slate-500 mb-0.5">
                            Available Dentists
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-900 font-sans tracking-tight tabular-nums">
                            {metrics.available_dentists ?? dentists.filter((d) => d.queue_status === 'available').length}
                        </div>
                        <span className="inline-flex items-center px-2 py-0.5 mt-1.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80 uppercase tracking-wide">
                            On Duty Now
                        </span>
                    </div>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    2. OPERATIONS ROW: TWO COLUMNS
                    Left: Today's Appointments Table (Fitted Rows)
                    Right: Live Walk-in Queue Section + Dentist Duty & Availability
                    ═══════════════════════════════════════════════════════════ */}
                <div className="flex flex-col xl:flex-row gap-4 items-start">
                    {/* Left Master Column: Appointments & Walk-ins Table */}
                    <div className="flex-1 min-w-0 flex flex-col">
                        {!isMobile ? (
                            <DataTable
                                caption="Today's Appointments and Walk-ins"
                                columns={appointmentColumns}
                                data={paginatedAppointments}
                                getRowKey={(appt) => String(appt.id)}
                                density="compact"
                                testId="staff-appointments-table"
                                emptyState={{
                                    icon: 'bi-calendar2-x',
                                    title: 'No matching appointments found today',
                                    description: 'Scheduled appointments and front-desk walk-ins for today will appear here.',
                                    secondaryActionLabel:
                                        apptFilter !== 'all' || apptSearch !== '' ? 'Reset filters' : undefined,
                                    onSecondaryAction: () => {
                                        setApptFilter('all');
                                        setApptSearch('');
                                    },
                                }}
                                toolbar={
                                    <TableToolbar
                                        embedded
                                        search={{
                                            id: 'searchWorkspace',
                                            value: apptSearch,
                                            onChange: setApptSearch,
                                            placeholder: 'Search appointments...',
                                            label: 'Search appointments',
                                            testId: 'staff-appointments-search',
                                        }}
                                        filterBadges={appointmentFilterBadges}
                                        hasActiveFilters={apptFilter !== 'all' || apptSearch !== ''}
                                        onResetFilters={() => {
                                            setApptFilter('all');
                                            setApptSearch('');
                                        }}
                                    />
                                }
                                pagination={
                                    <div data-testid="staff-appointments-pagination">
                                        <TablePagination
                                            currentPage={safePage}
                                            totalPages={totalPages}
                                            totalItems={totalFilteredAppointments}
                                            pageSize={pageSize}
                                            pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                            onPageChange={setCurrentPage}
                                            onPageSizeChange={(size) => {
                                                setPageSize(size);
                                                setCurrentPage(1);
                                            }}
                                            itemLabel="appointments"
                                            embedded
                                            testId="staff-appointments"
                                        />
                                    </div>
                                }
                            />
                        ) : (
                            <div className="w-full max-w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs flex flex-col">
                                <TableToolbar
                                    embedded
                                    search={{
                                        id: 'searchWorkspace',
                                        value: apptSearch,
                                        onChange: setApptSearch,
                                        placeholder: 'Search appointments...',
                                        label: 'Search appointments',
                                        testId: 'staff-appointments-search',
                                    }}
                                    filterBadges={appointmentFilterBadges}
                                    hasActiveFilters={apptFilter !== 'all' || apptSearch !== ''}
                                    onResetFilters={() => {
                                        setApptFilter('all');
                                        setApptSearch('');
                                    }}
                                />

                                {/* Stacked Cards of Appointments (Mobile view) */}
                                <div className="divide-y divide-slate-100 flex-grow">
                                    {filteredAppointments.length === 0 ? (
                                        <div className="py-12 text-center text-slate-400 p-4">
                                            <p className="font-semibold text-slate-700 text-sm">No matching appointments found today.</p>
                                            <p className="text-xs text-slate-400 mt-0.5">Scheduled appointments for today will appear here.</p>
                                        </div>
                                    ) : (
                                        paginatedAppointments.map((appt) => {
                                            const ticket = resolveAppointmentTicket(appt) ?? (
                                                (appt.active_ticket_id || appt.id < 0)
                                                    ? ({
                                                        id: appt.active_ticket_id ?? Math.abs(appt.id),
                                                        queue_code: appt.active_ticket_code ?? 'W-00',
                                                        status: 'waiting',
                                                        patient_name: appt.patient_name,
                                                        dentist_user_id: appt.dentist_user_id,
                                                        dentist_name: appt.dentist_name,
                                                        is_walk_in: true,
                                                    } as QueueTicketItem)
                                                    : undefined
                                            );
                                            const isTicketWaitingOrPending =
                                                (ticket && (ticket.status === 'waiting' || ticket.status === 'pending')) ||
                                                (appt.scheduling_type === 'walk_in' &&
                                                    (appt.status === 'checked_in' || appt.status === 'waiting') &&
                                                    ticket?.status !== 'current');

                                            return (
                                                <div key={`m-staff-appt-${appt.id}`} className="p-4 space-y-2.5">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <div className="font-bold text-slate-900 text-sm truncate">
                                                                {appt.patient_name}
                                                            </div>
                                                            <span className="text-xs font-semibold text-slate-500 tabular-nums">
                                                                {appt.time_display}
                                                            </span>
                                                        </div>
                                                        <div className="text-right flex flex-col items-end gap-1 shrink-0">
                                                            {renderAppointmentStatusBadge(appt, ticket)}
                                                            <div className="text-[11px] text-slate-600 font-semibold">
                                                                {appt.dentist_name}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Mobile Card Quick Actions */}
                                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-100 w-full">
                                                        {allowQueueWrites && isTicketWaitingOrPending && ticket && (
                                                            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setReassignTicket(ticket);
                                                                        setNewDentistId(ticket.dentist_user_id ? String(ticket.dentist_user_id) : '');
                                                                    }}
                                                                    className="w-full sm:w-auto min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center"
                                                                >
                                                                    Reassign
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    data-testid={`staff-appt-cancel-mobile-${appt.id}`}
                                                                    onClick={() => setCancelTicket(ticket)}
                                                                    className="w-full sm:w-auto min-h-[40px] px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        )}
                                                        {appt.status === 'needs_reschedule' && (
                                                            <Link
                                                                href={`/app/calendar?date=${encodeURIComponent(appt.rescheduled_day || '')}&view=timeGridDay`}
                                                                data-testid={`staff-appt-calendar-mobile-${appt.id}`}
                                                                className="w-full sm:w-auto min-h-[40px] px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                                                            >
                                                                <i className="bi bi-calendar3" aria-hidden="true" />
                                                                <span>Calendar</span>
                                                            </Link>
                                                        )}
                                                        {allowQueueWrites && ['no_show', 'cancelled'].includes(appt.status) && (
                                                            <Link
                                                                href={
                                                                    appt.id > 0
                                                                        ? `/app/calendar?reschedule_id=${appt.id}`
                                                                        : `/app/calendar?patient_id=${appt.patient_id}`
                                                                }
                                                                data-testid={`staff-appt-reschedule-mobile-${appt.id}`}
                                                                className="w-full sm:w-auto min-h-[40px] px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center whitespace-nowrap"
                                                            >
                                                                Reschedule
                                                            </Link>
                                                        )}
                                                        <Link
                                                            href={`/app/patients?patient_id=${appt.patient_id}`}
                                                            data-testid={`staff-appt-view-mobile-${appt.id}`}
                                                            className="w-full sm:w-auto min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center whitespace-nowrap"
                                                        >
                                                            View
                                                        </Link>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>

                                <div data-testid="staff-appointments-pagination">
                                    <TablePagination
                                        currentPage={safePage}
                                        totalPages={totalPages}
                                        totalItems={totalFilteredAppointments}
                                        pageSize={pageSize}
                                        pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                        onPageChange={setCurrentPage}
                                        onPageSizeChange={(size) => {
                                            setPageSize(size);
                                            setCurrentPage(1);
                                        }}
                                        itemLabel="appointments"
                                        embedded
                                        testId="staff-appointments"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Right Column: Pending Walk-ins + Dentist Duty & Availability */}
                    <div className="w-full xl:w-[260px] 2xl:w-[270px] shrink-0 flex flex-col gap-3.5">
                        {pendingWalkIns && pendingWalkIns.pendingIntakes.length > 0 && (
                            <div className="bg-white rounded-2xl border border-amber-200/80 shadow-xs p-4 sm:p-4.5 flex flex-col" data-testid="staff-pending-walkins-card">
                                <div className="mb-3 pb-2.5 border-b border-amber-100 flex items-center justify-between">
                                    <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                                        Pending Walk-in Intakes
                                    </h3>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                        {pendingWalkIns.pendingIntakes.length}
                                    </span>
                                </div>
                                <div className="space-y-2">
                                    {pendingWalkIns.pendingIntakes.map((intake) => (
                                        <div key={intake.id} className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200/70 text-xs flex flex-col gap-1.5">
                                            <div className="font-bold text-slate-900 truncate">{intake.patient_name}</div>
                                            <div className="text-[11px] text-slate-500">
                                                {intake.preferred_dentist_name ? `Prefers ${intake.preferred_dentist_name}` : 'First Available Doctor'}
                                                {intake.arrived_at ? ` · ${intake.arrived_at}` : ''}
                                            </div>
                                            {allowQueueWrites && (
                                                <button
                                                    type="button"
                                                    disabled={isSubmitting}
                                                    data-testid={`staff-admit-intake-${intake.id}`}
                                                    onClick={() => handleAdmitPendingIntake(intake.id)}
                                                    className="mt-1 w-full py-1.5 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] transition-colors disabled:opacity-50 cursor-pointer"
                                                >
                                                    Admit to Queue
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Dentist on Duty Status Card */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-4.5 flex flex-col">
                            <div className="mb-3 pb-2.5 border-b border-slate-100">
                                <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                                    Dentist on Duty
                                    <span className="sr-only"> Dentist Duty &amp; Availability</span>
                                </h3>
                            </div>

                            {/* Search Filter for Dentists */}
                            <div className="mb-3">
                                <input
                                    type="text"
                                    value={dentistSearch}
                                    onChange={(e) => setDentistSearch(e.target.value)}
                                    placeholder="Filter dentists or specialty..."
                                    className="w-full text-xs rounded-xl border border-slate-200 bg-slate-50/60 p-2 text-slate-800 placeholder:text-slate-400 focus:border-[#122a50] focus:outline-none"
                                />
                            </div>

                            <div className="space-y-2.5">
                                {filteredDentists.length === 0 ? (
                                    <div className="p-4 text-center text-xs text-slate-400">
                                        No dentists match your filter.
                                    </div>
                                ) : (
                                    filteredDentists.map((doc) => {
                                        const currentAssignment = getDentistCurrentAssignment(doc.id, doc.queue_status);

                                        return (
                                            <div
                                                key={doc.id}
                                                className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70 text-xs hover:bg-slate-50 transition-colors flex flex-col gap-1.5"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <div className="h-7 w-7 rounded-full bg-[#122a50] text-[#c5a059] font-bold flex items-center justify-center text-[11px] shrink-0 shadow-2xs">
                                                            {doc.name.replace(/^(Dr\.|Doctor)\s*/i, '').charAt(0)}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <div className="font-bold text-slate-900 leading-tight truncate text-xs">{doc.name}</div>
                                                            <div className="text-[10px] text-slate-500 truncate">{doc.specialization}</div>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {doc.queue_status === 'available' ? (
                                                            <StatusBadge tone="success" size="sm">
                                                                Available
                                                            </StatusBadge>
                                                        ) : doc.queue_status === 'break_time' ? (
                                                            <StatusBadge tone="warning" size="sm">
                                                                Break Time
                                                            </StatusBadge>
                                                        ) : doc.queue_status === 'rest_day' ? (
                                                            <StatusBadge tone="danger" size="sm">
                                                                Rest Day
                                                            </StatusBadge>
                                                        ) : (
                                                            <StatusBadge tone="neutral" size="sm">
                                                                Idle
                                                            </StatusBadge>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Current Assignment / Activity */}
                                                <div className="pt-1 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-slate-500">
                                                    <span className="text-slate-400">Activity:</span>
                                                    <span className="font-medium text-slate-700 truncate max-w-[170px]">
                                                        {currentAssignment}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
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
                                <i className="bi bi-printer text-base" aria-hidden="true" />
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

            {/* MODAL: Primary Action "Add Walk-in" Modal */}
            {isWalkInModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Add Walk-In Patient"
                >
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
                            <h3 className="font-bold text-slate-900 text-base">
                                Add Walk-In Patient
                            </h3>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setIsWalkInModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer"
                            >
                                &times;
                            </button>
                        </div>

                        {!allowQueueWrites ? (
                            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                                <p className="font-bold">Read-Only Queue History</p>
                                <p className="text-amber-800 leading-relaxed">
                                    Walk-in admittance and queue check-in controls are disabled while the clinic subscription is in read-only mode.
                                </p>
                            </div>
                        ) : (
                            <form
                                onSubmit={async (e) => {
                                    const ok = await handleAddWalkIn(e);
                                    if (ok) {
                                        setIsWalkInModalOpen(false);
                                    }
                                }}
                                className="space-y-4"
                            >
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

                                    {/* Searchable Patient Combobox */}
                                    {selectedPatientObj ? (
                                        <div className="flex items-center justify-between p-2.5 rounded-xl bg-teal-50/70 border border-teal-200">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="h-8 w-8 rounded-lg bg-[#122a50] text-[#c5a059] flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                                                    {selectedPatientObj.name.charAt(0)}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="font-bold text-slate-900 text-xs truncate">
                                                        {selectedPatientObj.name}
                                                    </div>
                                                    {selectedPatientObj.chart_number && (
                                                        <div className="text-[10px] text-teal-800 font-semibold">
                                                            Chart #{selectedPatientObj.chart_number}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedPatientId('');
                                                    setPatientSearchQuery('');
                                                }}
                                                className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition-colors cursor-pointer"
                                            >
                                                Change
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="relative">
                                            <div className="relative">
                                                <i className="bi bi-search absolute left-3 top-2.5 text-slate-400 text-xs" aria-hidden="true" />
                                                <input
                                                    type="text"
                                                    data-testid="walkin-patient-search-input"
                                                    value={patientSearchQuery}
                                                    onChange={(e) => {
                                                        setPatientSearchQuery(e.target.value);
                                                        setIsPatientDropdownOpen(true);
                                                    }}
                                                    onFocus={() => setIsPatientDropdownOpen(true)}
                                                    placeholder="Type patient name or chart # to search..."
                                                    className="w-full text-xs rounded-xl border border-slate-200 shadow-2xs focus:border-[#122a50] pl-8 pr-7 py-2.5 bg-slate-50/60 font-medium text-slate-900 placeholder:text-slate-400"
                                                />
                                                {patientSearchQuery && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPatientSearchQuery('')}
                                                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                                                    >
                                                        &times;
                                                    </button>
                                                )}
                                            </div>

                                            {isPatientDropdownOpen && (
                                                <div className="absolute z-50 left-0 right-0 mt-1 max-h-52 overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-lg divide-y divide-slate-100">
                                                    {filteredPatientOptions.length === 0 ? (
                                                        <div className="p-3 text-center text-xs text-slate-500">
                                                            No patients matching &ldquo;{patientSearchQuery}&rdquo;
                                                        </div>
                                                    ) : (
                                                        filteredPatientOptions.slice(0, 30).map((p) => (
                                                            <button
                                                                key={p.id}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedPatientId(String(p.id));
                                                                    setIsPatientDropdownOpen(false);
                                                                    setPatientSearchQuery('');
                                                                }}
                                                                className="w-full text-left px-3 py-2 text-xs hover:bg-teal-50/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                                                            >
                                                                <span className="font-bold text-slate-900 truncate">
                                                                    {p.name}
                                                                </span>
                                                                {p.chart_number && (
                                                                    <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                                                                        #{p.chart_number}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Accessible synchronized select for automation & screen readers */}
                                    <select
                                        data-testid="walkin-patient-select"
                                        value={selectedPatientId}
                                        onChange={(e) => setSelectedPatientId(e.target.value)}
                                        className="sr-only"
                                        tabIndex={-1}
                                        aria-hidden="true"
                                    >
                                        <option value="">Select a patient...</option>
                                        {patientOptions.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name} {p.chart_number ? `(#${p.chart_number})` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>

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
                                            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:ring-offset-2 ${assignToPrimary ? 'bg-[#122a50]' : 'bg-slate-300'
                                                }`}
                                        >
                                            <span
                                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${assignToPrimary ? 'translate-x-5' : 'translate-x-0'
                                                    }`}
                                            />
                                        </button>
                                    </div>
                                </div>

                                {assignToPrimary && (
                                    <div className="pt-1">
                                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                            Select Attending Doctor
                                        </label>
                                        <select
                                            data-testid="walkin-doctor-select"
                                            value={selectedDoctorId}
                                            onChange={(e) => setSelectedDoctorId(e.target.value)}
                                            className="w-full text-xs rounded-xl border border-slate-200 shadow-2xs focus:border-[#122a50] p-2.5 bg-slate-50/60 font-medium"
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

                                <div className="flex items-center justify-end gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsWalkInModalOpen(false)}
                                        className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        data-testid="btnSubmitWalkIn"
                                        disabled={isSubmitting || !selectedPatientId}
                                        className="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#122a50] hover:bg-[#0c1f38] rounded-xl shadow-xs transition-colors disabled:opacity-50 inline-flex items-center justify-center cursor-pointer"
                                    >
                                        {isSubmitting ? 'Admitting...' : 'Admit Walk-In'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {/* Floating Action Button (+): Always accessible trigger for Add Walk-In modal */}
            {allowQueueWrites && (
                <button
                    type="button"
                    data-testid="btn-floating-add-walkin"
                    onClick={() => setIsWalkInModalOpen(true)}
                    title="Add Walk-In"
                    aria-label="Add Walk-In"
                    className="fixed bottom-20 right-5 sm:bottom-8 sm:right-8 z-[1050] inline-flex items-center justify-center h-13 w-13 sm:h-14 sm:w-14 rounded-full bg-[#122a50] text-white shadow-xl hover:bg-[#0c1f38] hover:scale-105 active:scale-95 transition-all duration-150 cursor-pointer"
                >
                    <i className="bi bi-plus text-3xl font-bold leading-none" aria-hidden="true" />
                </button>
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
