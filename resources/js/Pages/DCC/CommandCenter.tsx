import React, { useEffect, useMemo, useState } from 'react';
import { Head, router, Link, usePage } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar, type TableToolbarFilterBadge } from '@/Components/ui/TableToolbar';
import { ThermalTicketSlip } from '@/Components/Queue/ThermalTicketSlip';
import type { SharedInertiaProps } from '@/types/inertia';
import { useIsMobile } from '@/hooks/useIsMobile';

function formatScheduleTime(timeStr: string | null): string {
    if (!timeStr) return '';
    try {
        const parts = timeStr.trim().split(':');
        if (parts.length >= 2) {
            let hours = parseInt(parts[0] ?? '0', 10);
            const minutes = parseInt(parts[1] ?? '0', 10);
            if (!isNaN(hours) && !isNaN(minutes)) {
                const ampm = hours >= 12 ? 'PM' : 'AM';
                hours = hours % 12;
                if (hours === 0) hours = 12;
                const minStr = `:${minutes.toString().padStart(2, '0')}`;
                return `${hours}${minStr} ${ampm}`;
            }
        }
        return timeStr;
    } catch {
        return timeStr;
    }
}

interface PatientOption {
    id: number;
    name: string;
    chart_number?: string;
}

interface DCCPatient {
    id: number;
    queue_code: string;
    queue_number: number;
    status: 'pending' | 'waiting' | 'current' | 'done' | 'cancelled' | 'no_show';
    queue_type: string;
    patient_id: number;
    patient_name: string;
    patient_phone?: string;
    chart_number?: string;
    check_in_time: string | null;
    started_at: string | null;
    completed_time: string | null;
    appointment_id: number | null;
    visit_id?: number | null;
    is_walk_in: boolean;
    notes?: string;
    scheduled_dentist_name?: string;
    is_own_appointment?: boolean;
}

interface DCCAppointment {
    id: number;
    time: string;
    patient_id: number;
    patient_name: string;
    patient_phone?: string;
    chart_number?: string;
    status: string;
    scheduling_type: string;
    queue_code: string;
    queue_status: string | null;
    queue_id: number | null;
    visit_id?: number | null;
}

interface WalkInItem {
    id: number;
    queue_code: string;
    patient_id: number;
    patient_name: string;
    patient_phone?: string;
    check_in_time: string | null;
    notes?: string;
}

interface DoctorInfo {
    id: number;
    name: string;
    specialization: string;
    license_number?: string | null;
    verification_status?: 'unverified' | 'verified' | 'suspended' | 'revoked' | string;
    can_prescribe?: boolean;
    queue_status: 'available' | 'idle' | 'break_time' | 'rest_day';
}

interface TodaySchedule {
    branch_name: string;
    day_label: string;
    date: string;
    has_configured_schedule: boolean;
    is_working_day: boolean;
    is_on_leave_today: boolean;
    start_time: string | null;
    end_time: string | null;
    lunch_start: string | null;
    lunch_end: string | null;
    slot_duration_minutes: number;
    leave_dates: string[];
}

interface IncompleteNoteItem {
    visit_id: number;
    patient_id: number;
    patient_name: string;
    chart_number: string | null;
    visit_status: string;
    chief_complaint: string | null;
    started_at: string | null;
    has_note: boolean;
    is_locked: boolean;
}

interface PendingPlanItem {
    id: string;
    source_type: 'ledger' | 'odontogram';
    visit_id: number | null;
    patient_id: number;
    patient_name: string;
    chart_number: string | null;
    tooth_number: string | null;
    finding: string;
    fee: number;
    ledger_date: string | null;
}

interface FollowUpItem {
    id: number;
    patient_id: number;
    patient_name: string;
    chart_number: string | null;
    source_visit_id: number | null;
    recommended_due_date: string | null;
    followup_type: string;
    interval_label: string | null;
    status: string;
    notes: string | null;
}

interface DccCounters {
    waiting: number;
    inConsultation: number;
    totalAppointments: number;
    completed: number;
    incompleteNotes: number;
    pendingPlans: number;
    followUpsDue: number;
}

interface CommandCenterProps extends SharedInertiaProps {
    doctor: DoctorInfo;
    todaySchedule?: TodaySchedule;
    currentPatient: DCCPatient | null;
    waitingQueue: DCCPatient[];
    completedQueue?: DCCPatient[];
    availableWalkIns: WalkInItem[];
    appointments: DCCAppointment[];
    incompleteClinicalNotes?: IncompleteNoteItem[];
    pendingTreatmentPlans?: PendingPlanItem[];
    followUpCases?: FollowUpItem[];
    counters?: DccCounters;
    patientOptions?: PatientOption[];
    stats?: {
        totalScheduled: number;
        waiting: number;
        inConsultation: number;
        completed: number;
        availableWalkInsCount: number;
    };
    currentDate?: string;
    isReadOnly?: boolean;
}

type DCCApptFilter = 'all' | 'walkin' | 'waiting' | 'completed' | 'scheduled' | 'no_show';

interface WalkInSuccessTicket {
    queue_code: string;
    queue_number: number;
    patient_name: string;
    doctor_name: string;
    arrival_time: string;
}

export default function DoctorCommandCenter({
    doctor,
    todaySchedule,
    currentPatient: initialCurrentPatient,
    waitingQueue: initialWaitingQueue = [],
    availableWalkIns: initialWalkIns = [],
    appointments: initialAppointments = [],
    incompleteClinicalNotes = [],
    pendingTreatmentPlans = [],
    followUpCases = [],
    counters,
    patientOptions = [],
    isReadOnly: propIsReadOnly,
    ...restProps
}: CommandCenterProps) {
    const { props: sharedProps } = usePage<SharedInertiaProps>();
    const isReadOnly = Boolean(
        propIsReadOnly ??
        sharedProps?.navigation?.is_read_only ??
        (restProps as any)?.navigation?.is_read_only ??
        false
    );
    const isMobile = useIsMobile(768);

    const [currentPatient, setCurrentPatient] = useState<DCCPatient | null>(initialCurrentPatient);
    const [waitingQueue, setWaitingQueue] = useState<DCCPatient[]>(initialWaitingQueue);
    const [availableWalkIns, setAvailableWalkIns] = useState<WalkInItem[]>(initialWalkIns);
    const [appointments, setAppointments] = useState<DCCAppointment[]>(initialAppointments);
    const [doctorStatus, setDoctorStatus] = useState<DoctorInfo['queue_status']>(doctor.queue_status || 'available');

    const [apptFilter, setApptFilter] = useState<DCCApptFilter>('all');
    const [apptSearch, setApptSearch] = useState<string>('');
    const [apptPage, setApptPage] = useState<number>(1);
    const [apptPageSize, setApptPageSize] = useState<number>(25);
    const [walkInPage, setWalkInPage] = useState<number>(1);
    const [walkInPageSize, setWalkInPageSize] = useState<number>(10);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isActionLoading, setIsActionLoading] = useState(false);

    // Add Walk-In Modal
    const [isAddWalkInOpen, setIsAddWalkInOpen] = useState(false);
    const [walkInPatientId, setWalkInPatientId] = useState('');
    const [assignToMe, setAssignToMe] = useState(true);
    const [walkInSuccess, setWalkInSuccess] = useState<WalkInSuccessTicket | null>(null);

    // Today's Appointments Full Modal List (Legacy V1 Manual Parity)
    const [isTodaysAppointmentsModalOpen, setIsTodaysAppointmentsModalOpen] = useState(false);
    const [modalStatusFilter, setModalStatusFilter] = useState<'all' | 'scheduled' | 'current' | 'completed' | 'walkin' | 'no_show'>('all');

    // Consultation Workspace Modal (Legacy V1 Parity)
    const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);

    // Reschedule Appointment Modal State (Legacy V1 Manual p. 25 Parity)
    const [rescheduleTarget, setRescheduleTarget] = useState<DCCAppointment | null>(null);
    const [rescheduleDate, setRescheduleDate] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        return d.toISOString().slice(0, 10);
    });
    const [rescheduleType, setRescheduleType] = useState<'fixed_slot' | 'open_time'>('fixed_slot');
    const [rescheduleSlotStart, setRescheduleSlotStart] = useState('09:00');
    const [rescheduleSlotEnd, setRescheduleSlotEnd] = useState('09:30');
    const [rescheduleReason, setRescheduleReason] = useState('');

    // Sync state with props
    useEffect(() => {
        setCurrentPatient(initialCurrentPatient);
        setWaitingQueue(initialWaitingQueue);
        setAvailableWalkIns(initialWalkIns);
        setAppointments(initialAppointments);
        setDoctorStatus(doctor.queue_status || 'available');
    }, [initialCurrentPatient, initialWaitingQueue, initialAppointments, initialWalkIns, doctor.queue_status]);

    useEffect(() => {
        const hasModal =
            Boolean(rescheduleTarget) ||
            Boolean(walkInSuccess) ||
            isAddWalkInOpen ||
            isWorkspaceOpen ||
            isTodaysAppointmentsModalOpen;
        if (!hasModal) return;

        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (rescheduleTarget) {
                setRescheduleTarget(null);
                return;
            }
            if (walkInSuccess) {
                setWalkInSuccess(null);
                return;
            }
            if (isAddWalkInOpen) {
                setIsAddWalkInOpen(false);
                return;
            }
            if (isWorkspaceOpen) {
                setIsWorkspaceOpen(false);
                return;
            }
            if (isTodaysAppointmentsModalOpen) {
                setIsTodaysAppointmentsModalOpen(false);
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [
        rescheduleTarget,
        walkInSuccess,
        isAddWalkInOpen,
        isWorkspaceOpen,
        isTodaysAppointmentsModalOpen,
    ]);

    // Real-time SSE listener
    useEffect(() => {
        const eventSource = new EventSource(`/app/calendar/stream`);

        const handleCalendarChanged = () => {
            router.reload({
                only: [
                    'currentPatient',
                    'waitingQueue',
                    'availableWalkIns',
                    'appointments',
                    'stats',
                    'doctor',
                    'todaySchedule',
                    'incompleteClinicalNotes',
                    'pendingTreatmentPlans',
                    'followUpCases',
                    'counters',
                ],
            });
        };

        if (typeof eventSource.addEventListener === 'function') {
            eventSource.addEventListener('calendar.changed', handleCalendarChanged);
        }

        eventSource.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type && data.type.startsWith('queue.')) {
                    handleCalendarChanged();
                }
            } catch {
                // Ignore ping / malformed
            }
        };

        return () => {
            if (typeof eventSource.removeEventListener === 'function') {
                eventSource.removeEventListener('calendar.changed', handleCalendarChanged);
            }
            eventSource.close();
        };
    }, []);

    // Change Doctor Availability Status
    const handleStatusChange = async (newStatus: DoctorInfo['queue_status']) => {
        if (newStatus === doctorStatus) return;

        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.patch('/app/dentists/status', {
                dentist_user_id: doctor.id,
                status: newStatus,
                queue_status: newStatus,
            });

            if (res.data && res.data.success) {
                setDoctorStatus(newStatus);
                setActionMessage(`Status updated to ${newStatus.replace('_', ' ').toUpperCase()}`);
                router.reload({ only: ['doctor', 'currentPatient'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to update doctor status.');
            }
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : 'Error changing doctor status.');
        } finally {
            setIsActionLoading(false);
        }
    };

    // Call Next Patient (Server-Authoritative Legacy V1 3-Tier Priority)
    const handleCallNext = async () => {
        if (isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post('/app/queue/call-next');

            if (res.data && res.data.success) {
                const patientName = res.data.ticket?.patient ? `${res.data.ticket.patient.first_name} ${res.data.ticket.patient.last_name}` : 'Patient';
                setActionMessage(`Now Serving: ${patientName} (${res.data.ticket?.queue_code})`);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'appointments', 'availableWalkIns'] });
            } else if (res.data && res.data.no_patient) {
                setErrorMessage(res.data.message || 'No eligible waiting patients in queue.');
            } else {
                setErrorMessage(res.data?.error || 'Failed to call next patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : 'Network error calling next patient.');
        } finally {
            setIsActionLoading(false);
        }
    };

    // Call specific ticket
    const handleCallTicket = async (ticketId: number) => {
        if (isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${ticketId}/call`);

            if (res.data && res.data.success) {
                setActionMessage(`Now Serving: ${res.data.ticket?.patient?.first_name || 'Patient'} (${res.data.ticket?.queue_code})`);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'appointments', 'stats'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to call patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : 'Network error calling patient.');
        } finally {
            setIsActionLoading(false);
        }
    };

    // Revert Ticket back to Waiting (Legacy V1 doctor_revert_visit.php parity)
    const handleRevertTicket = async (ticketId: number) => {
        if (isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${ticketId}/revert`);

            if (res.data && res.data.success) {
                setActionMessage(res.data.message || 'Patient returned to waiting queue.');
                setIsWorkspaceOpen(false);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'appointments', 'stats', 'doctor'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to revert patient.');
            }
        } catch (err: unknown) {
            if (axios.isAxiosError(err) && err.response?.data?.error) {
                setErrorMessage(err.response.data.error);
            } else {
                setErrorMessage(err instanceof Error ? err.message : 'Error reverting patient.');
            }
        } finally {
            setIsActionLoading(false);
        }
    };

    // Mark Ticket as No Show (Legacy V1 doctor_revert_visit.php parity)
    const handleNoShowTicket = async (ticketId: number) => {
        if (isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${ticketId}/no-show`);

            if (res.data && res.data.success) {
                setActionMessage(res.data.message || 'Patient marked as no-show.');
                setIsWorkspaceOpen(false);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'appointments', 'stats', 'doctor'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to mark as no-show.');
            }
        } catch (err: unknown) {
            if (axios.isAxiosError(err) && err.response?.data?.error) {
                setErrorMessage(err.response.data.error);
            } else {
                setErrorMessage(err instanceof Error ? err.message : 'Error marking no-show.');
            }
        } finally {
            setIsActionLoading(false);
        }
    };

    // Accept / Claim Unassigned Walk-In
    const handleAcceptWalkIn = async (walkInId: number) => {
        if (isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${walkInId}/accept-walkin`);

            if (res.data && res.data.success) {
                setActionMessage(`Accepted Walk-in ticket ${res.data.ticket?.queue_code}.`);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'availableWalkIns', 'appointments'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to accept walk-in.');
            }
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : 'Error accepting walk-in.');
        } finally {
            setIsActionLoading(false);
        }
    };

    // Add Walk-In from DCC Modal
    const handleAddWalkInSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isActionLoading || !walkInPatientId) return;

        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post('/app/queue/tickets', {
                patient_id: parseInt(walkInPatientId, 10),
                dentist_user_id: assignToMe ? doctor.id : null,
                is_walk_in: true,
                queue_type: 'walk_in',
            });

            if (res.data && res.data.success) {
                const patientObj = patientOptions.find((p) => String(p.id) === walkInPatientId);
                const patName = patientObj ? patientObj.name : 'Valued Patient';
                const docName = assignToMe ? doctor.name : 'Unassigned / Branch Queue';
                const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

                setWalkInSuccess({
                    queue_code: res.data.queue_code,
                    queue_number: res.data.queue_number,
                    patient_name: patName,
                    doctor_name: docName,
                    arrival_time: timeStr,
                });
                setActionMessage(`Walk-in admitted! Ticket Code: ${res.data.queue_code}`);
                setIsAddWalkInOpen(false);
                setWalkInPatientId('');
                router.reload({ only: ['waitingQueue', 'availableWalkIns', 'appointments'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to admit walk-in ticket.');
            }
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : 'Error submitting walk-in.');
        } finally {
            setIsActionLoading(false);
        }
    };

    // Doctor Direct Check-In for Scheduled Patient (Legacy V1 Manual pp. 62–65)
    const handleDoctorCheckInScheduled = async (appt: DCCAppointment) => {
        if (isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post('/app/queue/tickets', {
                patient_id: appt.patient_id,
                appointment_id: appt.id,
                dentist_user_id: doctor.id,
                queue_type: appt.scheduling_type,
            });

            if (res.data && res.data.success) {
                const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
                setWalkInSuccess({
                    queue_code: res.data.queue_code,
                    queue_number: res.data.queue_number,
                    patient_name: appt.patient_name,
                    doctor_name: doctor.name,
                    arrival_time: timeStr,
                });
                setActionMessage(`Patient checked in! Ticket Code: ${res.data.queue_code}`);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'availableWalkIns', 'appointments'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to check in scheduled patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : 'Error checking in patient.');
        } finally {
            setIsActionLoading(false);
        }
    };

    const openRescheduleModal = (appt: DCCAppointment) => {
        setRescheduleTarget(appt);
        setRescheduleType(appt.scheduling_type === 'open_time' ? 'open_time' : 'fixed_slot');
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        setRescheduleDate(tomorrow.toISOString().slice(0, 10));
        setRescheduleSlotStart('09:00');
        setRescheduleSlotEnd('09:30');
        setRescheduleReason('Rescheduled from Doctor Command Center');
    };

    const handleSubmitReschedule = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isActionLoading || !rescheduleTarget) return;

        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const payload =
                rescheduleType === 'open_time'
                    ? {
                          scheduling_type: 'open_time',
                          appointment_day: rescheduleDate,
                          dentist_user_id: doctor.id,
                          reason: rescheduleReason || 'Rescheduled from DCC',
                      }
                    : {
                          scheduling_type: 'fixed_slot',
                          appointment_day: rescheduleDate,
                          scheduled_start_at: `${rescheduleDate} ${rescheduleSlotStart}:00`,
                          scheduled_end_at: `${rescheduleDate} ${rescheduleSlotEnd}:00`,
                          dentist_user_id: doctor.id,
                          reason: rescheduleReason || 'Rescheduled from DCC',
                      };

            const res = await axios.patch(`/app/appointments/${rescheduleTarget.id}/reschedule`, payload);
            if (res.data) {
                setActionMessage(`Appointment for ${rescheduleTarget.patient_name} rescheduled to ${rescheduleDate}.`);
                setRescheduleTarget(null);
                setIsTodaysAppointmentsModalOpen(false);
                router.reload({ only: ['appointments', 'stats'] });
            }
        } catch (err: unknown) {
            if (axios.isAxiosError(err) && err.response?.data?.message) {
                setErrorMessage(err.response.data.message);
            } else {
                setErrorMessage(err instanceof Error ? err.message : 'Error rescheduling appointment.');
            }
        } finally {
            setIsActionLoading(false);
        }
    };

    // Filter appointments
    const filteredAppointments = useMemo(() => {
        const q = apptSearch.trim().toLowerCase();
        return appointments.filter((appt) => {
            const matchesTab = (() => {
                if (apptFilter === 'all') return true;
                if (apptFilter === 'walkin') return appt.scheduling_type === 'walk_in';
                if (apptFilter === 'waiting') return appt.status === 'checked_in' || appt.queue_status === 'waiting';
                if (apptFilter === 'completed') return appt.status === 'completed' || appt.queue_status === 'done';
                if (apptFilter === 'scheduled') return appt.status === 'confirmed' && !appt.queue_status;
                if (apptFilter === 'no_show') return appt.status === 'no_show';
                return true;
            })();
            if (!matchesTab) return false;
            if (!q) return true;
            return (
                appt.patient_name.toLowerCase().includes(q) ||
                (appt.chart_number && appt.chart_number.toLowerCase().includes(q)) ||
                (appt.queue_code && appt.queue_code.toLowerCase().includes(q))
            );
        });
    }, [appointments, apptFilter, apptSearch]);

    const walkinCount = appointments.filter((a) => a.scheduling_type === 'walk_in').length;
    const waitingCount = appointments.filter((a) => a.status === 'checked_in' || a.queue_status === 'waiting').length;
    const completedCount = appointments.filter((a) => a.status === 'completed' || a.queue_status === 'done').length;
    const scheduledCount = appointments.filter((a) => a.status === 'confirmed' && !a.queue_status).length;
    const noShowCount = appointments.filter((a) => a.status === 'no_show').length;

    const apptTotalPages = Math.max(1, Math.ceil(filteredAppointments.length / apptPageSize));
    const safeApptPage = Math.min(apptPage, apptTotalPages);
    const paginatedAppointments = useMemo(
        () =>
            filteredAppointments.slice(
                (safeApptPage - 1) * apptPageSize,
                safeApptPage * apptPageSize
            ),
        [filteredAppointments, safeApptPage, apptPageSize]
    );

    const walkInTotalPages = Math.max(1, Math.ceil(availableWalkIns.length / walkInPageSize));
    const safeWalkInPage = Math.min(walkInPage, walkInTotalPages);
    const paginatedWalkIns = useMemo(
        () =>
            availableWalkIns.slice(
                (safeWalkInPage - 1) * walkInPageSize,
                safeWalkInPage * walkInPageSize
            ),
        [availableWalkIns, safeWalkInPage, walkInPageSize]
    );

    useEffect(() => {
        setApptPage(1);
    }, [apptFilter, apptSearch, apptPageSize]);

    useEffect(() => {
        setWalkInPage(1);
    }, [availableWalkIns.length, walkInPageSize]);

    const renderDccApptStatusBadge = (appt: DCCAppointment) => {
        if (appt.queue_status === 'current') {
            return (
                <StatusBadge tone="info" size="sm" dot>
                    Serving
                </StatusBadge>
            );
        }
        if (appt.queue_status === 'waiting') {
            return (
                <StatusBadge tone="warning" size="sm" dot>
                    Waiting
                </StatusBadge>
            );
        }
        if (appt.status === 'completed' || appt.queue_status === 'done') {
            return (
                <StatusBadge tone="success" size="sm">
                    Done
                </StatusBadge>
            );
        }
        if (appt.status === 'no_show' || appt.status === 'cancelled') {
            return (
                <StatusBadge tone="danger" size="sm">
                    {appt.status === 'no_show' ? 'No Show' : 'Cancelled'}
                </StatusBadge>
            );
        }
        return (
            <StatusBadge tone="brand" size="sm">
                Scheduled
            </StatusBadge>
        );
    };

    const dccApptFilterBadges = useMemo<TableToolbarFilterBadge[]>(
        () => [
            {
                key: 'all',
                label: 'All',
                count: appointments.length,
                active: apptFilter === 'all',
                onClick: () => setApptFilter('all'),
            },
            {
                key: 'walkin',
                label: 'Walk-in',
                count: walkinCount,
                tone: 'warning',
                active: apptFilter === 'walkin',
                onClick: () => setApptFilter('walkin'),
            },
            {
                key: 'waiting',
                label: 'Waiting',
                count: waitingCount,
                tone: 'warning',
                active: apptFilter === 'waiting',
                onClick: () => setApptFilter('waiting'),
            },
            {
                key: 'completed',
                label: 'Done',
                count: completedCount,
                tone: 'success',
                active: apptFilter === 'completed',
                onClick: () => setApptFilter('completed'),
            },
            {
                key: 'scheduled',
                label: 'Scheduled',
                count: scheduledCount,
                tone: 'brand',
                active: apptFilter === 'scheduled',
                onClick: () => setApptFilter('scheduled'),
            },
            {
                key: 'no_show',
                label: 'No Show',
                count: noShowCount,
                tone: 'danger',
                active: apptFilter === 'no_show',
                onClick: () => setApptFilter('no_show'),
            },
        ],
        [appointments.length, walkinCount, waitingCount, completedCount, scheduledCount, noShowCount, apptFilter]
    );

    const waitingQueueColumns: DataTableColumn<DCCPatient>[] = [
            {
                key: 'pos',
                header: '#',
                kind: 'number',
                align: 'left',
                className: 'w-10',
                render: (_w, idx) => (
                    <span className="font-sans tabular-nums font-bold text-slate-400">{idx + 1}</span>
                ),
            },
            {
                key: 'patient',
                header: 'Patient',
                kind: 'text',
                render: (w) => (
                    <div className="font-bold text-slate-900 truncate max-w-[160px]" title={w.patient_name}>
                        {w.patient_name}
                    </div>
                ),
            },
            {
                key: 'type',
                header: 'Type',
                kind: 'status',
                render: (w) => (
                    <StatusBadge
                        size="sm"
                        tone={w.is_walk_in ? 'warning' : 'info'}
                    >
                        {w.is_walk_in ? 'Walk-in' : w.queue_type === 'open_time' ? 'Open Time' : 'Fixed'}
                    </StatusBadge>
                ),
            },
            {
                key: 'time',
                header: 'Time',
                kind: 'datetime',
                render: (w) => w.check_in_time || '—',
            },
            {
                key: 'action',
                header: 'Action',
                kind: 'actions',
                render: (w) => (
                    <RowActionsCell>
                        <button
                            type="button"
                            disabled={isActionLoading}
                            onClick={() => handleCallTicket(w.id)}
                            className="px-3 py-1 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white font-bold rounded-lg text-[11px] transition-colors border border-blue-200 hover:border-transparent cursor-pointer disabled:opacity-50"
                        >
                            Call
                        </button>
                    </RowActionsCell>
                ),
            },
    ];

    const dccAppointmentColumns: DataTableColumn<DCCAppointment>[] = [
            {
                key: 'patient',
                header: 'Patient',
                kind: 'text',
                sortValue: (appt) => appt.patient_name,
                render: (appt) => (
                    <div className="font-bold text-slate-900 leading-tight">{appt.patient_name}</div>
                ),
            },
            {
                key: 'time',
                header: 'Time',
                kind: 'datetime',
                sortValue: (appt) => appt.time,
                render: (appt) => (
                    <span className="font-medium text-slate-900 font-sans tabular-nums">{appt.time}</span>
                ),
            },
            {
                key: 'type',
                header: 'Type',
                kind: 'text',
                render: (appt) => (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 uppercase">
                        {appt.scheduling_type === 'open_time'
                            ? 'Open Time'
                            : appt.scheduling_type === 'walk_in'
                              ? 'Walk-in'
                              : 'Fixed'}
                    </span>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                render: (appt) => renderDccApptStatusBadge(appt),
            },
            {
                key: 'action',
                header: 'Action',
                kind: 'actions',
                render: (appt) => (
                    <RowActionsCell>
                        {appt.queue_status === 'current' && (appt.visit_id || currentPatient?.visit_id) ? (
                            <Link
                                href={`/app/clinical/encounters/${appt.visit_id || currentPatient?.visit_id}`}
                                data-testid={`dcc-appt-workspace-${appt.id}`}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                            >
                                Workspace
                            </Link>
                        ) : appt.queue_id && appt.queue_status === 'waiting' ? (
                            <button
                                type="button"
                                disabled={isActionLoading}
                                data-testid={`dcc-appt-next-${appt.id}`}
                                onClick={() => handleCallTicket(appt.queue_id!)}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors cursor-pointer"
                            >
                                Next Patient
                            </button>
                        ) : !appt.queue_id && ['scheduled', 'confirmed'].includes(appt.status) ? (
                            <button
                                type="button"
                                disabled={isActionLoading}
                                data-testid={`dcc-appt-checkin-${appt.id}`}
                                onClick={() => handleDoctorCheckInScheduled(appt)}
                                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all inline-flex items-center justify-center hover:shadow-sm cursor-pointer"
                            >
                                Check In
                            </button>
                        ) : appt.status === 'completed' || appt.queue_status === 'done' ? (
                            <Link
                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                data-testid={`dcc-appt-view-record-${appt.id}`}
                                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                            >
                                View Record
                            </Link>
                        ) : ['no_show', 'cancelled'].includes(appt.status) ? (
                            <button
                                type="button"
                                data-testid={`dcc-appt-reschedule-${appt.id}`}
                                onClick={() => openRescheduleModal(appt)}
                                className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                            >
                                Reschedule
                            </button>
                        ) : (
                            <Link
                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                data-testid={`dcc-appt-view-record-${appt.id}`}
                                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                            >
                                View Record
                            </Link>
                        )}
                    </RowActionsCell>
                ),
            },
    ];

    const walkInColumns: DataTableColumn<WalkInItem>[] = [
            {
                key: 'pos',
                header: '#',
                kind: 'number',
                align: 'left',
                className: 'w-8',
                render: (_wi, idx) => (
                    <span className="font-sans tabular-nums font-bold text-slate-400">
                        {(safeWalkInPage - 1) * walkInPageSize + idx + 1}
                    </span>
                ),
            },
            {
                key: 'patient',
                header: 'Patient',
                kind: 'text',
                sortValue: (wi) => wi.patient_name,
                render: (wi) => (
                    <div className="font-bold text-slate-900 truncate max-w-[130px]" title={wi.patient_name}>
                        {wi.patient_name}
                    </div>
                ),
            },
            {
                key: 'doctor',
                header: 'Doctor',
                kind: 'text',
                render: () => <span className="text-slate-500 text-[11px]">Unassigned</span>,
            },
            {
                key: 'check_in',
                header: 'Check-In',
                kind: 'datetime',
                sortValue: (wi) => wi.check_in_time ?? '',
                render: (wi) => wi.check_in_time || '—',
            },
            {
                key: 'action',
                header: 'Action',
                kind: 'actions',
                render: (wi) => (
                    <RowActionsCell>
                        <button
                            type="button"
                            disabled={isActionLoading}
                            data-testid={`btn-dcc-claim-walkin-${wi.id}`}
                            title="Accept / Claim Walk-in"
                            onClick={() => handleAcceptWalkIn(wi.id)}
                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] shadow-xs transition-colors hover:shadow-sm cursor-pointer disabled:opacity-50"
                        >
                            Claim
                        </button>
                    </RowActionsCell>
                ),
            },
    ];

    return (
        <AppShellLayout
            activeSection="dcc"
            title="Doctor Command Center"
        >
            <Head title="Doctor Command Center (DCC)" />

            <div className="space-y-6 max-w-7xl mx-auto">
                {/* DCC Readonly Banner (FE-S6-07) */}
                {isReadOnly && (
                    <div
                        data-testid="dcc-readonly-banner"
                        className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
                    >
                        <p className="font-semibold">Read-Only Mode</p>
                        <p className="text-xs text-amber-800">
                            Queue mutation controls and doctor actions are disabled because this clinic subscription is in read-only mode.
                        </p>
                    </div>
                )}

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
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-xl font-black text-slate-900 tracking-tight">Doctor Command Center</h2>
                        <p className="text-xs text-slate-500 font-medium">Chairside queue management, consultation workspace, and daily appointment roster.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => window.open('/app/queue/public-display', '_blank')}
                            className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
                        >
                            <svg className="w-3.5 h-3.5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                            </svg>
                            <span>Open Public TV Display</span>
                        </button>
                    </div>
                </div>

                {/* Verified Practitioner & Today's Schedule Status Strip */}
                <div
                    data-testid="dcc-practitioner-strip"
                    className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                >
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-slate-900 text-white font-black text-sm flex items-center justify-center shrink-0">
                            {doctor.name.replace(/^Dr\.?\s*/i, '').slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">{doctor.name}</span>
                                <span
                                    data-testid="dcc-verification-badge"
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                        doctor.verification_status === 'verified'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                >
                                    {doctor.verification_status === 'verified' ? 'Verified Practitioner' : 'Verification Pending'}
                                </span>
                                {doctor.can_prescribe && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                        Rx Enabled
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                                {doctor.specialization}
                                {doctor.license_number ? ` · ${/^PRC/i.test(doctor.license_number) ? doctor.license_number : `PRC ${doctor.license_number}`}` : ''}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {todaySchedule && (
                            <div
                                data-testid="dcc-today-schedule-pill"
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-semibold ${
                                    todaySchedule.is_on_leave_today
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : todaySchedule.is_working_day
                                            ? 'bg-slate-50 text-slate-700 border-slate-200'
                                            : 'bg-slate-50 text-slate-500 border-slate-200'
                                }`}
                            >
                                <span className="font-bold text-slate-900">{todaySchedule.branch_name}:</span>
                                {todaySchedule.is_on_leave_today ? (
                                    <span>On Leave ({todaySchedule.date})</span>
                                ) : todaySchedule.is_working_day && todaySchedule.start_time && todaySchedule.end_time ? (
                                    <span>
                                        {todaySchedule.day_label} {formatScheduleTime(todaySchedule.start_time)} – {formatScheduleTime(todaySchedule.end_time)}
                                        {todaySchedule.lunch_start && todaySchedule.lunch_end
                                            ? ` (Lunch ${formatScheduleTime(todaySchedule.lunch_start)}–${formatScheduleTime(todaySchedule.lunch_end)})`
                                            : ''}
                                    </span>
                                ) : todaySchedule.has_configured_schedule ? (
                                    <span>{todaySchedule.day_label} — Rest Day</span>
                                ) : (
                                    <span>Schedule Pending</span>
                                )}
                            </div>
                        )}
                        {counters && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                                    Done: {counters.completed}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                                    Open Notes: {counters.incompleteNotes}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                                    Plans: {counters.pendingPlans}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                    Follow-Ups: {counters.followUpsDue}
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    SECTION 1: HERO AREA (LIVE QUEUE CARD) — Exact Legacy V1 Parity
                    ═══════════════════════════════════════════════════════════ */}
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                    {/* Live Queue Header */}
                    <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3.5 bg-slate-50/40">
                        <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 text-base tracking-tight">Live Queue</span>
                            <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                            </span>
                            <span className="text-[10px] font-extrabold tracking-wider uppercase px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                REAL-TIME
                            </span>
                        </div>

                        {/* Doctor Availability Status Segmented Toggle */}
                        <div className="grid grid-cols-3 sm:flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/60 w-full sm:w-auto">
                            <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleStatusChange('available')}
                                className={`min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center ${
                                    doctorStatus === 'available'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                }`}
                            >
                                Available
                            </button>

                            <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleStatusChange('idle')}
                                className={`min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center ${
                                    doctorStatus === 'idle'
                                        ? 'bg-slate-700 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                }`}
                            >
                                Idle
                            </button>

                            <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleStatusChange('break_time')}
                                className={`min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center ${
                                    doctorStatus === 'break_time'
                                        ? 'bg-amber-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                }`}
                            >
                                Break Time
                            </button>
                        </div>
                    </div>

                    {/* Live Queue Card Interior: Two Columns (Left: Serving, Right: Next in Queue) */}
                    <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                        {/* Left Half: NOW SERVING / ACTIVE PATIENT */}
                        <div className="border-b lg:border-b-0 lg:border-r border-slate-100 pb-5 lg:pb-0 lg:pr-6 flex flex-col justify-between">
                            <div>
                                <div className="text-[11px] font-bold tracking-wider uppercase text-blue-600 mb-3 flex items-center gap-1.5">
                                    <span className="relative flex h-2 w-2">
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                                        <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-600" />
                                    </span>
                                    <span>NOW SERVING</span>
                                </div>

                                {currentPatient ? (
                                    <div>
                                        <h3 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-2 truncate">
                                            {currentPatient.patient_name}
                                        </h3>

                                        <div className="flex items-center gap-2 mb-3.5">
                                            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-md border border-slate-200">
                                                {currentPatient.is_walk_in ? 'Walk-in Intake' : currentPatient.queue_type === 'open_time' ? 'Open-Time' : 'Fixed Appointment'}
                                            </span>
                                        </div>

                                        <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5 mb-6">
                                            <span>Started: {currentPatient.started_at || currentPatient.check_in_time || 'Just now'}</span>
                                        </div>

                                        {/* Action Buttons: Workspace, Revert, No Show, Refresh */}
                                        <div className="flex items-center gap-2 flex-wrap">
                                            {currentPatient.visit_id ? (
                                                <Link
                                                    href={`/app/clinical/encounters/${currentPatient.visit_id}`}
                                                    data-testid="btnDccWorkspace"
                                                    className="px-5 py-2.5 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all flex items-center justify-center hover:shadow-sm"
                                                >
                                                    Workspace
                                                </Link>
                                            ) : (
                                                <button
                                                    type="button"
                                                    data-testid="btnDccWorkspace"
                                                    onClick={() => setIsWorkspaceOpen(true)}
                                                    className="px-5 py-2.5 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all flex items-center justify-center hover:shadow-sm"
                                                >
                                                    Workspace
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                data-testid="btnDccRevert"
                                                disabled={isActionLoading}
                                                onClick={() => handleRevertTicket(currentPatient.id)}
                                                className="px-3.5 py-2.5 min-h-[44px] bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center disabled:opacity-50"
                                            >
                                                Revert
                                            </button>

                                            <button
                                                type="button"
                                                data-testid="btnDccNoShow"
                                                disabled={isActionLoading}
                                                onClick={() => handleNoShowTicket(currentPatient.id)}
                                                className="px-3.5 py-2.5 min-h-[44px] bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center disabled:opacity-50"
                                            >
                                                No Show
                                            </button>

                                            <button
                                                type="button"
                                                data-testid="btnDccRefresh"
                                                onClick={() => router.reload()}
                                                className="px-3.5 py-2.5 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center"
                                            >
                                                Refresh
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center justify-center text-center py-6 h-full">
                                        <h4 className="text-base font-bold text-slate-800 mb-1">
                                            No Active Patient in Consultation
                                        </h4>
                                        <p className="text-xs text-slate-500 max-w-sm mb-5">
                                            Select "Call Next" to advance the next waiting patient from your queue, or admit a walk-in below.
                                        </p>

                                        <button
                                            type="button"
                                            disabled={isActionLoading || waitingQueue.length === 0}
                                            onClick={handleCallNext}
                                            data-testid="btnDccCallNext"
                                            title={`Call Next (${waitingQueue.length})`}
                                            className="w-full sm:w-auto px-6 py-3 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs sm:text-sm shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center hover:shadow-sm cursor-pointer"
                                        >
                                            Next Patient
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Right Half: NEXT IN QUEUE */}
                        <div className="lg:pl-6 flex flex-col">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-extrabold tracking-wider uppercase text-blue-600">
                                    NEXT IN QUEUE
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                    Waiting: {waitingQueue.length}
                                </span>
                            </div>

                            {/* Waiting Queue: Conditional Mobile / Desktop Rendering (Eliminates DOM Duplication) */}
                            {isMobile ? (
                                <div className="divide-y divide-slate-100 flex-grow">
                                    {waitingQueue.length === 0 ? (
                                        <div className="py-8 text-center text-slate-400 text-xs">
                                            Queue is empty. New patient arrivals will appear here automatically.
                                        </div>
                                    ) : (
                                        waitingQueue.slice(0, 5).map((w, idx) => (
                                            <div key={`m-dcc-queue-${w.id}`} className="p-3.5 space-y-2">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono text-xs font-bold text-slate-400">#{idx + 1}</span>
                                                            <span className="font-bold text-slate-900 text-sm">{w.patient_name}</span>
                                                        </div>
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="text-[11px] font-medium text-slate-500">
                                                            {w.is_walk_in ? 'Walk-in' : w.queue_type === 'open_time' ? 'Open Time' : 'Fixed'}
                                                        </span>
                                                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                                            {w.check_in_time || '—'}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="pt-1 flex justify-end">
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => handleCallTicket(w.id)}
                                                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white font-bold rounded-xl text-xs transition-colors border border-blue-200 hover:border-transparent flex items-center justify-center cursor-pointer"
                                                    >
                                                        Call
                                                    </button>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            ) : (
                                <DataTable
                                    caption="Next Patients in Queue"
                                    columns={waitingQueueColumns}
                                    data={waitingQueue.slice(0, 5)}
                                    getRowKey={(w) => String(w.id)}
                                    density="compact"
                                    testId="dcc-waiting-queue-table"
                                    emptyState={{
                                        icon: 'bi-people',
                                        title: 'Queue is empty',
                                        description: 'New patient arrivals will appear here automatically.',
                                    }}
                                />
                            )}
                        </div>
                    </div>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    SECTION 2: OPERATIONS LAYOUT (TWO COLUMNS) — Exact Legacy V1 Parity
                    ═══════════════════════════════════════════════════════════ */}
                <div className="grid grid-cols-12 gap-6">
                    {/* Left Master Column: Today's Appointments (col-span-12 xl:col-span-8) */}
                    <div className="col-span-12 xl:col-span-8 min-w-0 flex flex-col gap-2">
                        {!isMobile ? (
                            <DataTable
                                caption="Doctor Today's Appointments"
                                columns={dccAppointmentColumns}
                                data={paginatedAppointments}
                                getRowKey={(appt) => String(appt.id)}
                                density="compact"
                                testId="dcc-appointments-table"
                                emptyState={{
                                    icon: 'bi-calendar2-x',
                                    title: 'No Appointments Scheduled',
                                    description: 'No appointments scheduled today matching the active filter.',
                                    secondaryActionLabel:
                                        apptFilter !== 'all' || apptSearch !== '' ? 'Reset filters' : undefined,
                                    onSecondaryAction: () => {
                                        setApptFilter('all');
                                        setApptSearch('');
                                    },
                                }}
                                toolbar={
                                    <>
                                        <div className="px-4 py-3 sm:px-6 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                                            <div className="flex items-center gap-2">
                                                <i className="bi bi-calendar3 text-blue-600 text-sm shrink-0" aria-hidden="true" />
                                                <h3 className="text-base font-bold text-slate-900 whitespace-nowrap">
                                                    Appointments
                                                </h3>
                                            </div>
                                            <div className="flex items-center gap-3 text-xs">
                                                <button
                                                    type="button"
                                                    onClick={() => setIsTodaysAppointmentsModalOpen(true)}
                                                    className="text-blue-600 hover:text-blue-800 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer transition-colors"
                                                >
                                                    Full Modal List &rarr;
                                                </button>
                                                <span className="text-slate-300">|</span>
                                                <Link
                                                    href="/app/calendar"
                                                    className="text-slate-600 hover:text-blue-600 font-medium hover:underline inline-flex items-center gap-1"
                                                >
                                                    Full Schedule Calendar &rarr;
                                                </Link>
                                            </div>
                                        </div>
                                        <TableToolbar
                                            embedded
                                            search={{
                                                value: apptSearch,
                                                onChange: setApptSearch,
                                                placeholder: 'Search patient, chart #, queue code...',
                                                label: 'Search appointments',
                                                testId: 'dcc-appointments-search',
                                            }}
                                            filterBadges={dccApptFilterBadges}
                                            hasActiveFilters={apptFilter !== 'all' || apptSearch !== ''}
                                            onResetFilters={() => {
                                                setApptFilter('all');
                                                setApptSearch('');
                                            }}
                                        />
                                    </>
                                }
                                pagination={
                                    <TablePagination
                                        currentPage={safeApptPage}
                                        totalPages={apptTotalPages}
                                        totalItems={filteredAppointments.length}
                                        pageSize={apptPageSize}
                                        pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                        onPageChange={setApptPage}
                                        onPageSizeChange={(size) => {
                                            setApptPageSize(size);
                                            setApptPage(1);
                                        }}
                                        itemLabel="appointments"
                                        embedded
                                        testId="dcc-appointments-pagination"
                                    />
                                }
                            />
                        ) : (
                            <div className="w-full max-w-full min-w-0 bg-white rounded-xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
                                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                                    <div className="flex items-center gap-2">
                                        <i className="bi bi-calendar3 text-blue-600 text-sm shrink-0" aria-hidden="true" />
                                        <h3 className="text-base font-bold text-slate-900 whitespace-nowrap">
                                            Appointments
                                        </h3>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsTodaysAppointmentsModalOpen(true)}
                                        className="text-blue-600 hover:text-blue-800 text-xs font-semibold hover:underline cursor-pointer"
                                    >
                                        Full Modal List &rarr;
                                    </button>
                                </div>
                                <TableToolbar
                                    embedded
                                    search={{
                                        value: apptSearch,
                                        onChange: setApptSearch,
                                        placeholder: 'Search patient, chart #...',
                                        label: 'Search appointments',
                                        testId: 'dcc-appointments-search',
                                    }}
                                    filterBadges={dccApptFilterBadges}
                                    hasActiveFilters={apptFilter !== 'all' || apptSearch !== ''}
                                    onResetFilters={() => {
                                        setApptFilter('all');
                                        setApptSearch('');
                                    }}
                                />

                                {/* Stacked Mobile Appointments Cards: Mobile view */}
                                <div className="divide-y divide-slate-100 flex-grow">
                                    {paginatedAppointments.length === 0 ? (
                                        <div className="py-12 text-center text-slate-400 p-4">
                                            <p className="font-semibold text-slate-700 text-sm">No Appointments Scheduled</p>
                                            <p className="text-xs text-slate-400 mt-0.5">No appointments scheduled today</p>
                                        </div>
                                    ) : (
                                        paginatedAppointments.map((appt) => (
                                            <div key={`m-dcc-appt-${appt.id}`} className="p-3.5 space-y-2.5">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono font-bold text-xs text-blue-700">
                                                                {appt.queue_code || '—'}
                                                            </span>
                                                            <span className="text-xs font-semibold text-slate-500 tabular-nums inline-flex items-center gap-1">
                                                                <i className="bi bi-clock text-[11px]" aria-hidden="true" />
                                                                <span>{appt.time}</span>
                                                            </span>
                                                        </div>
                                                        <div className="font-bold text-slate-900 text-sm mt-0.5">{appt.patient_name}</div>
                                                        {appt.chart_number && (
                                                            <span className="text-[10px] text-slate-400 font-mono font-medium">#{appt.chart_number}</span>
                                                        )}
                                                    </div>
                                                    <div className="text-right flex flex-col items-end gap-1">
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 uppercase">
                                                            {appt.scheduling_type === 'open_time' ? 'Open Time' : appt.scheduling_type === 'walk_in' ? 'Walk-in' : 'Fixed'}
                                                        </span>
                                                        {renderDccApptStatusBadge(appt)}
                                                    </div>
                                                </div>

                                                <div className="pt-1 flex items-center justify-end gap-2">
                                                    {appt.queue_status === 'current' && (appt.visit_id || currentPatient?.visit_id) ? (
                                                        <Link
                                                            href={`/app/clinical/encounters/${appt.visit_id || currentPatient?.visit_id}`}
                                                            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            Workspace
                                                        </Link>
                                                    ) : appt.queue_id && appt.queue_status === 'waiting' ? (
                                                        <button
                                                            type="button"
                                                            disabled={isActionLoading}
                                                            onClick={() => handleCallTicket(appt.queue_id!)}
                                                            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            Next Patient
                                                        </button>
                                                    ) : !appt.queue_id && ['scheduled', 'confirmed'].includes(appt.status) ? (
                                                        <button
                                                            type="button"
                                                            disabled={isActionLoading}
                                                            onClick={() => handleDoctorCheckInScheduled(appt)}
                                                            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all flex items-center justify-center hover:shadow-sm cursor-pointer"
                                                        >
                                                            Check In
                                                        </button>
                                                    ) : appt.status === 'completed' || appt.queue_status === 'done' ? (
                                                        <Link
                                                            href={`/app/patients?patient_id=${appt.patient_id}`}
                                                            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            View Record
                                                        </Link>
                                                    ) : ['no_show', 'cancelled'].includes(appt.status) ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => openRescheduleModal(appt)}
                                                            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            Reschedule
                                                        </button>
                                                    ) : (
                                                        <Link
                                                            href={`/app/patients?patient_id=${appt.patient_id}`}
                                                            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            View Record
                                                        </Link>
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>

                                {filteredAppointments.length > 0 && (
                                    <TablePagination
                                        currentPage={safeApptPage}
                                        totalPages={apptTotalPages}
                                        totalItems={filteredAppointments.length}
                                        pageSize={apptPageSize}
                                        pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                        onPageChange={setApptPage}
                                        onPageSizeChange={(size) => {
                                            setApptPageSize(size);
                                            setApptPage(1);
                                        }}
                                        itemLabel="appointments"
                                        embedded
                                        testId="dcc-appointments-pagination"
                                    />
                                )}

                                <div className="p-3.5 px-5 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50">
                                    <span className="font-medium text-slate-600">Master daily schedule</span>
                                    <Link
                                        href="/app/calendar"
                                        className="text-slate-600 hover:text-blue-600 font-medium hover:underline inline-flex items-center gap-1"
                                    >
                                        Full Schedule Calendar &rarr;
                                    </Link>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Right Column: Pending Walk-ins (col-span-12 xl:col-span-4) */}
                    <div className="col-span-12 xl:col-span-4 min-w-0 flex flex-col">
                        {!isMobile ? (
                            <DataTable
                                caption="Pending Unassigned Walk-ins"
                                columns={walkInColumns}
                                data={paginatedWalkIns}
                                getRowKey={(wi) => String(wi.id)}
                                density="compact"
                                testId="dcc-walkins-table"
                                emptyState={{
                                    icon: 'bi-person-check',
                                    title: 'No Pending Walk-ins',
                                    description: 'Walk-in queue is currently clear.',
                                }}
                                toolbar={
                                    <div className="p-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <i className="bi bi-person-walking text-blue-600 text-sm shrink-0" aria-hidden="true" />
                                            <h3 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
                                                Pending Walk-ins
                                            </h3>
                                            <span className="px-2 py-0.5 rounded-full text-xs font-bold font-sans tabular-nums bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                                                {availableWalkIns.length}
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            data-testid="btn-dcc-add-walkin"
                                            onClick={() => setIsAddWalkInOpen(true)}
                                            className="px-3 py-1.5 min-h-[36px] bg-[#122a50] hover:bg-[#1a3a6e] text-white font-bold rounded-lg text-xs shadow-xs transition-all inline-flex items-center justify-center gap-1.5 hover:shadow-sm cursor-pointer whitespace-nowrap shrink-0"
                                        >
                                            <span>+ Add Walk-In</span>
                                        </button>
                                    </div>
                                }
                                pagination={
                                    <TablePagination
                                        currentPage={safeWalkInPage}
                                        totalPages={walkInTotalPages}
                                        totalItems={availableWalkIns.length}
                                        pageSize={walkInPageSize}
                                        pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                        onPageChange={setWalkInPage}
                                        onPageSizeChange={(size) => {
                                            setWalkInPageSize(size);
                                            setWalkInPage(1);
                                        }}
                                        itemLabel="walk-ins"
                                        embedded
                                        testId="dcc-walkins-pagination"
                                    />
                                }
                            />
                        ) : (
                            <div className="w-full max-w-full min-w-0 bg-white rounded-xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
                                <div className="p-3.5 sm:p-4 px-4 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <i className="bi bi-person-walking text-blue-600 text-sm shrink-0" aria-hidden="true" />
                                        <h3 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
                                            Pending Walk-ins
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-full text-xs font-bold font-sans tabular-nums bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                                            {availableWalkIns.length}
                                        </span>
                                    </div>

                                    <button
                                        type="button"
                                        data-testid="btn-dcc-add-walkin"
                                        onClick={() => setIsAddWalkInOpen(true)}
                                        className="px-3 py-1.5 min-h-[44px] bg-[#122a50] hover:bg-[#1a3a6e] text-white font-bold rounded-xl text-xs shadow-xs transition-all inline-flex items-center justify-center gap-1.5 hover:shadow-sm cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                        <span>+ Add Walk-In</span>
                                    </button>
                                </div>

                                {/* Mobile Walk-Ins Cards: Mobile */}
                                <div className="divide-y divide-slate-100 flex-grow">
                                    {paginatedWalkIns.length === 0 ? (
                                        <div className="py-12 text-center text-slate-400 p-4">
                                            <p className="font-semibold text-slate-700 text-sm">No Pending Walk-ins</p>
                                            <p className="text-xs text-slate-400 mt-0.5">Walk-in queue is currently clear</p>
                                        </div>
                                    ) : (
                                        paginatedWalkIns.map((wi, idx) => (
                                            <div key={`m-dcc-wi-${wi.id}`} className="p-3.5 space-y-2.5">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-sans tabular-nums text-xs font-bold text-slate-400">
                                                                #{(safeWalkInPage - 1) * walkInPageSize + idx + 1}
                                                            </span>
                                                            <span className="text-xs font-mono font-bold text-blue-600">{wi.queue_code}</span>
                                                        </div>
                                                        <div className="font-bold text-slate-900 text-sm mt-0.5">{wi.patient_name}</div>
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="text-[11px] font-medium text-slate-500">Unassigned</span>
                                                        <div className="text-[11px] font-sans tabular-nums text-slate-400 mt-0.5">{wi.check_in_time || '—'}</div>
                                                    </div>
                                                </div>
                                                <div className="pt-1 flex justify-end">
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        title="Accept / Claim Walk-in"
                                                        onClick={() => handleAcceptWalkIn(wi.id)}
                                                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors flex items-center justify-center cursor-pointer"
                                                    >
                                                        Claim
                                                    </button>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>

                                {availableWalkIns.length > 0 && (
                                    <TablePagination
                                        currentPage={safeWalkInPage}
                                        totalPages={walkInTotalPages}
                                        totalItems={availableWalkIns.length}
                                        pageSize={walkInPageSize}
                                        pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                        onPageChange={setWalkInPage}
                                        onPageSizeChange={(size) => {
                                            setWalkInPageSize(size);
                                            setWalkInPage(1);
                                        }}
                                        itemLabel="walk-ins"
                                        embedded
                                        testId="dcc-walkins-pagination"
                                    />
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* ═══════════════════════════════════════════════════════════
                    SECTION 3: CLINICAL ACTION CENTER (DATABASE-BACKED QUEUE & CHART WORKLIST)
                    ═══════════════════════════════════════════════════════════ */}
                <div
                    data-testid="dcc-clinical-action-center"
                    className="grid grid-cols-1 lg:grid-cols-3 gap-6"
                >
                    {/* Card 1: Incomplete Clinical Notes */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
                        <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">Incomplete Clinical Notes</h3>
                                <p className="text-[11px] text-slate-500">Unsigned or active encounters needing SOAP completion</p>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                {incompleteClinicalNotes.length}
                            </span>
                        </div>
                        <div className="divide-y divide-slate-100 flex-grow">
                            {incompleteClinicalNotes.length === 0 ? (
                                <div className="p-6 text-center text-xs text-slate-400">
                                    All assigned encounters have signed SOAP documentation.
                                </div>
                            ) : (
                                incompleteClinicalNotes.slice(0, 6).map((item) => (
                                    <div key={item.visit_id} className="p-3.5 px-5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                                        <div className="min-w-0">
                                            <div className="text-xs font-bold text-slate-900 truncate">{item.patient_name}</div>
                                            <div className="text-[11px] text-slate-500 truncate">
                                                {item.chart_number ? `#${item.chart_number} · ` : ''}
                                                {item.chief_complaint || 'Consultation encounter'}
                                            </div>
                                            <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold uppercase">
                                                    {item.has_note ? 'Unsigned Draft' : item.visit_status}
                                                </span>
                                                {item.started_at && (
                                                    <span className="text-slate-400">{item.started_at}</span>
                                                )}
                                            </div>
                                        </div>
                                        <Link
                                            href={`/app/clinical/encounters/${item.visit_id}`}
                                            data-testid={`dcc-incomplete-note-${item.visit_id}`}
                                            className="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors"
                                        >
                                            Resume Chart
                                        </Link>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Card 2: Pending Treatment Plans */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
                        <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">Pending Treatment Plans</h3>
                                <p className="text-[11px] text-slate-500">Proposed procedures awaiting execution or billing</p>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                {pendingTreatmentPlans.length}
                            </span>
                        </div>
                        <div className="divide-y divide-slate-100 flex-grow">
                            {pendingTreatmentPlans.length === 0 ? (
                                <div className="p-6 text-center text-xs text-slate-400">
                                    No pending proposed treatment plans assigned to you.
                                </div>
                            ) : (
                                pendingTreatmentPlans.slice(0, 6).map((plan) => (
                                    <div key={plan.id} className="p-3.5 px-5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                                        <div className="min-w-0">
                                            <div className="text-xs font-bold text-slate-900 truncate">{plan.patient_name}</div>
                                            <div className="text-[11px] text-slate-600 truncate">
                                                {plan.tooth_number ? `Tooth ${plan.tooth_number}: ` : ''}
                                                {plan.finding}
                                            </div>
                                            <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                                                <span className="uppercase font-semibold text-blue-700">{plan.source_type}</span>
                                                {plan.ledger_date && <span>{plan.ledger_date}</span>}
                                                {plan.fee > 0 && <span className="font-mono text-slate-600">PHP {plan.fee.toFixed(2)}</span>}
                                            </div>
                                        </div>
                                        <Link
                                            href={plan.visit_id ? `/app/clinical/encounters/${plan.visit_id}` : `/app/patients?patient_id=${plan.patient_id}`}
                                            data-testid={`dcc-pending-plan-${plan.id}`}
                                            className="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white border border-blue-200 hover:border-transparent transition-colors"
                                        >
                                            Open Plan
                                        </Link>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Card 3: Follow-Up Cases */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
                        <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">Follow-Up Cases</h3>
                                <p className="text-[11px] text-slate-500">Scheduled recall and clinical follow-ups</p>
                            </div>
                            <Link
                                href="/app/follow-ups"
                                className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors"
                            >
                                {followUpCases.length} Due &rarr;
                            </Link>
                        </div>
                        <div className="divide-y divide-slate-100 flex-grow">
                            {followUpCases.length === 0 ? (
                                <div className="p-6 text-center text-xs text-slate-400">
                                    No pending clinical follow-ups scheduled for this branch.
                                </div>
                            ) : (
                                followUpCases.slice(0, 6).map((fu) => (
                                    <div key={fu.id} className="p-3.5 px-5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                                        <div className="min-w-0">
                                            <div className="text-xs font-bold text-slate-900 truncate">{fu.patient_name}</div>
                                            <div className="text-[11px] text-slate-600 truncate">
                                                {fu.interval_label || fu.followup_type}
                                                {fu.recommended_due_date ? ` · Due ${fu.recommended_due_date}` : ''}
                                            </div>
                                            {fu.notes && (
                                                <div className="text-[10px] text-slate-400 truncate mt-0.5">{fu.notes}</div>
                                            )}
                                        </div>
                                        <Link
                                            href={fu.source_visit_id ? `/app/clinical/encounters/${fu.source_visit_id}` : '/app/follow-ups'}
                                            data-testid={`dcc-followup-${fu.id}`}
                                            className="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 hover:border-transparent transition-colors"
                                        >
                                            Review
                                        </Link>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* MODAL: Doctor Add Walk-in (Legacy V1 docAddWalkinModal parity) */}
            {isAddWalkInOpen && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
                            <h3 className="font-bold text-slate-900 text-base">
                                Add Walk-In Patient
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsAddWalkInOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
                            >
                                &times;
                            </button>
                        </div>

                        <form onSubmit={handleAddWalkInSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                    Select Patient
                                </label>
                                <select
                                    value={walkInPatientId}
                                    onChange={(e) => setWalkInPatientId(e.target.value)}
                                    required
                                    className="w-full text-xs rounded-xl border-slate-200 shadow-2xs focus:border-blue-500 focus:ring-blue-500 p-2.5 bg-slate-50"
                                >
                                    <option value="">Choose a patient...</option>
                                    {patientOptions.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name} {p.chart_number ? `(#${p.chart_number})` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Modern Toggle: Assign to Me */}
                            <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <span className="text-xs font-bold text-slate-900 block">Assign to Me</span>
                                        <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                                            If on, patient enters your personal queue immediately.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={assignToMe}
                                        data-testid="toggle-dcc-assign-to-me"
                                        onClick={() => setAssignToMe(!assignToMe)}
                                        className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                                            assignToMe ? 'bg-blue-600' : 'bg-slate-300'
                                        }`}
                                    >
                                        <span
                                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                                                assignToMe ? 'translate-x-5' : 'translate-x-0'
                                            }`}
                                        />
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setIsAddWalkInOpen(false)}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-submit-dcc-walkin"
                                    disabled={isActionLoading || !walkInPatientId}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 inline-flex items-center justify-center cursor-pointer"
                                >
                                    {isActionLoading ? 'Adding...' : 'Add Walk-in'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {/* MODAL: Active Consultation Workspace (Legacy V1 Parity) */}
            {isWorkspaceOpen && currentPatient && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
                            <div>
                                <h3 className="font-bold text-slate-900 text-base">
                                    Consultation Workspace
                                </h3>
                                <p className="text-[11px] text-slate-500">
                                    Active encounter handoff for {currentPatient.patient_name}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsWorkspaceOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                                <div className="flex justify-between items-center">
                                    <span className="font-semibold text-slate-500">Patient:</span>
                                    <span className="font-bold text-slate-900 text-sm">{currentPatient.patient_name}</span>
                                </div>
                                {currentPatient.chart_number && (
                                    <div className="flex justify-between items-center">
                                        <span className="font-semibold text-slate-500">Chart Number:</span>
                                        <span className="font-mono text-slate-700">#{currentPatient.chart_number}</span>
                                    </div>
                                )}
                                <div className="flex justify-between items-center">
                                    <span className="font-semibold text-slate-500">Queue Code:</span>
                                    <span className="font-mono font-bold text-blue-700">{currentPatient.queue_code}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="font-semibold text-slate-500">Encounter / Visit ID:</span>
                                    <span className="font-mono text-slate-700">#{currentPatient.visit_id || 'Active'}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="font-semibold text-slate-500">Consultation Started:</span>
                                    <span className="text-slate-700">{currentPatient.started_at || currentPatient.check_in_time || 'Just now'}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="font-semibold text-slate-500">Chair Allocation:</span>
                                    <span className="font-medium text-emerald-700">Dental Chair 1 (Occupied)</span>
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800">
                                <span className="font-bold block mb-1">Chairside Clinical Summary</span>
                                <p className="text-[11px] leading-relaxed text-slate-600">
                                    Patient is actively seated in the operatory chair. Open the full clinical workspace to record SOAP notes, odontogram charting, treatment plans, prescriptions, and completed procedures.
                                </p>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsWorkspaceOpen(false)}
                                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                                >
                                    Close Workspace
                                </button>
                                {currentPatient.visit_id && (
                                    <Link
                                        href={`/app/clinical/encounters/${currentPatient.visit_id}`}
                                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors"
                                    >
                                        Open Full Clinical Workspace →
                                    </Link>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: Today's Appointments Full Modal List (Legacy V1 Parity) */}
            {isTodaysAppointmentsModalOpen && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between pb-4 border-b border-slate-100 flex-shrink-0">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-lg font-bold">
                                    <i className="bi bi-calendar-check" aria-hidden="true" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                                        Today's Appointments
                                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">
                                            {appointments.length}
                                        </span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500">
                                        Quick overview and direct chair check-in for today's scheduled roster
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsTodaysAppointmentsModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-2xl leading-none px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors"
                            >
                                &times;
                            </button>
                        </div>

                        {/* Status Filter Tabs */}
                        <div className="flex items-center gap-1.5 py-3 border-b border-slate-100 flex-shrink-0 overflow-x-auto text-xs">
                            {(['all', 'scheduled', 'current', 'completed', 'walkin', 'no_show'] as const).map((tab) => {
                                const labels: Record<string, string> = {
                                    all: 'All Statuses',
                                    scheduled: 'Scheduled',
                                    current: 'Current / Waiting',
                                    completed: 'Completed',
                                    walkin: 'Walk-ins',
                                    no_show: 'No Show',
                                };
                                const isActive = modalStatusFilter === tab;
                                return (
                                    <button
                                        key={tab}
                                        type="button"
                                        onClick={() => setModalStatusFilter(tab)}
                                        className={`px-3 py-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap ${
                                            isActive
                                                ? 'bg-blue-600 text-white shadow-xs'
                                                : 'text-slate-600 hover:bg-slate-100'
                                        }`}
                                    >
                                        {labels[tab]}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Appointment Cards List */}
                        <div className="py-4 space-y-3 overflow-y-auto flex-1 pr-1">
                            {(() => {
                                const list = appointments.filter((appt) => {
                                    if (modalStatusFilter === 'all') return true;
                                    if (modalStatusFilter === 'walkin') return appt.scheduling_type === 'walk_in';
                                    if (modalStatusFilter === 'scheduled') return appt.status === 'scheduled' || appt.status === 'confirmed';
                                    if (modalStatusFilter === 'current') return appt.status === 'checked_in' || appt.queue_status === 'current' || appt.queue_status === 'waiting';
                                    if (modalStatusFilter === 'completed') return appt.status === 'completed' || appt.queue_status === 'done';
                                    if (modalStatusFilter === 'no_show') return appt.status === 'no_show';
                                    return true;
                                });

                                if (list.length === 0) {
                                    return (
                                        <div className="text-center py-10 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
                                            <p className="text-sm font-semibold text-slate-700">No appointments found</p>
                                            <p className="text-xs text-slate-400 mt-1">There are no records matching the selected status filter.</p>
                                        </div>
                                    );
                                }

                                return list.map((appt) => {
                                    const isCurrent = appt.queue_status === 'current' || (currentPatient && currentPatient.appointment_id === appt.id);
                                    const isScheduled = appt.status === 'scheduled' || appt.status === 'confirmed';
                                    const effectiveVisitId = appt.visit_id || (isCurrent ? currentPatient?.visit_id : null);

                                    return (
                                        <div
                                            key={appt.id}
                                            className="p-4 rounded-2xl border border-slate-200/80 bg-white hover:border-blue-300 shadow-2xs hover:shadow-xs transition-all space-y-3"
                                        >
                                            {/* Top Row: Code, Time, Status */}
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-mono text-xs font-bold text-slate-800">
                                                        {appt.queue_code || `APT-${appt.id}`}
                                                    </span>
                                                    <span className="text-slate-300">&bull;</span>
                                                    <span className="text-xs text-slate-500 flex items-center gap-1 tabular-nums">
                                                        <i className="bi bi-clock text-[11px]" aria-hidden="true" />
                                                        <span>{appt.time}</span>
                                                    </span>
                                                </div>
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                                        isCurrent
                                                            ? 'bg-cyan-100 text-cyan-800'
                                                            : appt.status === 'completed' || appt.queue_status === 'done'
                                                            ? 'bg-emerald-100 text-emerald-800'
                                                            : appt.status === 'no_show'
                                                            ? 'bg-rose-100 text-rose-800'
                                                            : 'bg-amber-100 text-amber-800'
                                                    }`}
                                                >
                                                    {isCurrent ? 'Current' : appt.status.toUpperCase()}
                                                </span>
                                            </div>

                                            {/* Middle Row: Patient Name & Type Badge */}
                                            <div className="flex items-center justify-between gap-2">
                                                <div>
                                                    <h4 className="font-bold text-slate-900 text-sm">
                                                        {appt.patient_name}
                                                    </h4>
                                                    {appt.chart_number && (
                                                        <span className="text-[11px] text-slate-400 font-mono">
                                                            #{appt.chart_number}
                                                        </span>
                                                    )}
                                                </div>
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                                        appt.scheduling_type === 'walk_in'
                                                            ? 'bg-purple-100 text-purple-700'
                                                            : appt.scheduling_type === 'open_time'
                                                            ? 'bg-teal-100 text-teal-700'
                                                            : 'bg-blue-100 text-blue-700'
                                                    }`}
                                                >
                                                    {appt.scheduling_type === 'walk_in'
                                                        ? 'Walk-in'
                                                        : appt.scheduling_type === 'open_time'
                                                        ? 'Open Time'
                                                        : 'Fixed'}
                                                </span>
                                            </div>

                                            {/* Action Buttons Row */}
                                            <div className="pt-1 flex flex-col sm:flex-row items-center gap-2">
                                                {isCurrent ? (
                                                    effectiveVisitId ? (
                                                        <Link
                                                            href={`/app/clinical/encounters/${effectiveVisitId}`}
                                                            className="w-full sm:flex-1 py-2 px-3 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                                                        >
                                                            <i className="bi bi-folder2-open" aria-hidden="true" /> Open Workspace
                                                        </Link>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setIsTodaysAppointmentsModalOpen(false);
                                                                setIsWorkspaceOpen(true);
                                                            }}
                                                            className="w-full sm:flex-1 py-2 px-3 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                                                        >
                                                            <i className="bi bi-folder2-open" aria-hidden="true" /> View Active Visit
                                                        </button>
                                                    )
                                                ) : isScheduled ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setIsTodaysAppointmentsModalOpen(false);
                                                            handleDoctorCheckInScheduled(appt);
                                                        }}
                                                        disabled={isActionLoading}
                                                        className="w-full sm:flex-1 py-2 px-3 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                                                    >
                                                        <i className="bi bi-box-arrow-in-right" aria-hidden="true" /> Check In
                                                    </button>
                                                ) : null}

                                                <div className="flex items-center gap-2 w-full sm:w-auto justify-end text-xs">
                                                    <Link
                                                        href={`/app/patients?patient_id=${appt.patient_id}`}
                                                        data-testid={`dcc-modal-view-record-${appt.id}`}
                                                        className="text-slate-600 hover:text-blue-600 font-semibold px-2.5 py-1.5 min-h-[44px] rounded-lg hover:bg-slate-100 transition-colors inline-flex items-center justify-center cursor-pointer"
                                                    >
                                                        View Record
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        data-testid={`dcc-modal-reschedule-${appt.id}`}
                                                        onClick={() => openRescheduleModal(appt)}
                                                        className="text-slate-600 hover:text-blue-600 font-semibold px-2.5 py-1.5 min-h-[44px] rounded-lg hover:bg-slate-100 transition-colors inline-flex items-center justify-center cursor-pointer"
                                                    >
                                                        Reschedule
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                });
                            })()}
                        </div>

                        {/* Modal Footer */}
                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
                            <span className="text-xs font-semibold px-3 py-1 bg-slate-100 text-slate-700 rounded-lg">
                                Total items: {appointments.length}
                            </span>
                            <button
                                type="button"
                                onClick={() => setIsTodaysAppointmentsModalOpen(false)}
                                className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: Walk-In / Check-In Ticket Success & Thermal Print */}
            {walkInSuccess && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
                        <div className="text-center mb-5">
                            <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center text-xl font-bold mb-3 shadow-inner">
                                ✓
                            </div>
                            <h3 className="text-xl font-black text-slate-900 tracking-tight">
                                Queue Ticket Admitted
                            </h3>
                            <p className="text-xs text-slate-500 mt-1">
                                Patient is active in the clinic waiting and consultation queue.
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
                                data-testid="btn-dcc-print-ticket-slip"
                                onClick={() => window.print()}
                                className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <i className="bi bi-printer text-base" aria-hidden="true" />
                                <span>Print Ticket Slip</span>
                            </button>

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    data-testid="btn-dcc-public-screen"
                                    onClick={() => window.open('/app/queue/public-display', '_blank')}
                                    className="flex-1 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5"
                                >
                                    <span>Public Screen</span>
                                </button>
                                <button
                                    type="button"
                                    data-testid="btn-dcc-walkin-done"
                                    onClick={() => setWalkInSuccess(null)}
                                    className="flex-1 py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-colors"
                                >
                                    Done
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: Reschedule Appointment (Legacy V1 Manual p. 25 Parity) */}
            {rescheduleTarget && (
                <div
                    className="fixed inset-0 z-[1120] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Reschedule Appointment"
                >
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6">
                        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 mb-4">
                            <div>
                                <h3 className="font-bold text-slate-900 text-base">Reschedule Appointment</h3>
                                <p className="text-xs text-slate-500">{rescheduleTarget.patient_name}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRescheduleTarget(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
                            >
                                &times;
                            </button>
                        </div>

                        <form onSubmit={handleSubmitReschedule} className="space-y-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">New Date</label>
                                <input
                                    type="date"
                                    required
                                    data-testid="dcc-reschedule-date"
                                    value={rescheduleDate}
                                    onChange={(e) => setRescheduleDate(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-300 p-2.5"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Scheduling Type</label>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setRescheduleType('fixed_slot')}
                                        className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                                            rescheduleType === 'fixed_slot'
                                                ? 'bg-blue-600 text-white border-blue-600'
                                                : 'bg-white text-slate-700 border-slate-200'
                                        }`}
                                    >
                                        Fixed Time
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRescheduleType('open_time')}
                                        className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                                            rescheduleType === 'open_time'
                                                ? 'bg-teal-600 text-white border-teal-600'
                                                : 'bg-white text-slate-700 border-slate-200'
                                        }`}
                                    >
                                        Open Time
                                    </button>
                                </div>
                            </div>

                            {rescheduleType === 'fixed_slot' && (
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Start Time</label>
                                        <input
                                            type="time"
                                            required
                                            data-testid="dcc-reschedule-start"
                                            value={rescheduleSlotStart}
                                            onChange={(e) => setRescheduleSlotStart(e.target.value)}
                                            className="w-full text-xs rounded-xl border border-slate-300 p-2.5"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">End Time</label>
                                        <input
                                            type="time"
                                            required
                                            data-testid="dcc-reschedule-end"
                                            value={rescheduleSlotEnd}
                                            onChange={(e) => setRescheduleSlotEnd(e.target.value)}
                                            className="w-full text-xs rounded-xl border border-slate-300 p-2.5"
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setRescheduleTarget(null)}
                                    className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-dcc-save-schedule"
                                    disabled={isActionLoading}
                                    className="px-4 py-2 min-h-[44px] text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 inline-flex items-center justify-center cursor-pointer"
                                >
                                    {isActionLoading ? 'Saving...' : 'Save & Schedule'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Hidden Thermal Ticket Slip for 80mm Print */}
            {walkInSuccess && (
                <ThermalTicketSlip
                    clinicName={sharedProps?.tenant?.name}
                    subtitle={
                        sharedProps?.branch?.name
                            ? `${sharedProps.branch.name} · Doctor Command Center`
                            : 'Doctor Command Center · Queue Slip'
                    }
                    queueCode={walkInSuccess.queue_code}
                    queueNumber={walkInSuccess.queue_number}
                    arrivalTime={walkInSuccess.arrival_time}
                    doctorName={walkInSuccess.doctor_name}
                />
            )}
        </AppShellLayout>
    );
}
