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
import { WalkInPatientSelector, type WalkInPatientOption } from '@/Components/Queue/WalkInPatientSelector';
import type { SharedInertiaProps } from '@/types/inertia';
import { useIsMobile } from '@/hooks/useIsMobile';
import { formatDccPatientName, formatDccTypeTime } from '@/lib/formatPatientName';

interface PatientOption {
    id: number;
    name: string;
    chart_number?: string;
}

interface DCCPatient {
    id: number;
    queue_code: string;
    queue_number: number;
    status: 'pending' | 'waiting' | 'called' | 'seated' | 'current' | 'done' | 'cancelled' | 'no_show';
    queue_type: string;
    patient_id: number;
    patient_name: string;
    patient_first_name?: string | null;
    patient_last_name?: string | null;
    patient_phone?: string;
    chart_number?: string;
    check_in_time: string | null;
    called_at?: string | null;
    seated_at?: string | null;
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
    id: number | null;
    row_key?: string;
    time: string;
    appointment_day?: string;
    patient_id: number;
    patient_name: string;
    patient_first_name?: string | null;
    patient_last_name?: string | null;
    patient_phone?: string;
    chart_number?: string;
    status: string;
    scheduling_type: string;
    purpose?: string | null;
    revision?: number | null;
    rescheduled_day?: string | null;
    dentist_user_id?: number | null;
    dentist_name?: string | null;
    is_assigned_to_me?: boolean;
    current_dentist_user_id?: number | null;
    is_walk_in_ticket?: boolean;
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
    patient_first_name?: string | null;
    patient_last_name?: string | null;
    patient_phone?: string;
    check_in_time: string | null;
    notes?: string;
    is_assigned_to_me?: boolean;
    assigned_label?: string;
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
    called?: number;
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

type DCCApptFilter = 'all' | 'confirmed' | 'waiting' | 'walkin' | 'completed' | 'rescheduled' | 'no_show';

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
    const walkInPageSize = 10;
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isActionLoading, setIsActionLoading] = useState(false);

    // Add Walk-In Modal
    const [isAddWalkInOpen, setIsAddWalkInOpen] = useState(false);
    const [walkInPatientId, setWalkInPatientId] = useState('');
    const [selectedWalkInPatient, setSelectedWalkInPatient] = useState<WalkInPatientOption | null>(null);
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
        return d.toLocaleDateString('en-CA');
    });
    const [rescheduleType, setRescheduleType] = useState<'fixed_one_hour' | 'open_time'>('fixed_one_hour');
    const [rescheduleSlotStart, setRescheduleSlotStart] = useState('09:00');
    const [rescheduleSlotEnd, setRescheduleSlotEnd] = useState('10:00');
    const [rescheduleReason, setRescheduleReason] = useState('');
    const [pendingConfirm, setPendingConfirm] = useState<{
        title: string;
        message: string;
        confirmLabel: string;
        tone: 'danger' | 'warning';
        onConfirm: () => void;
    } | null>(null);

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
                    'completedQueue',
                    'availableWalkIns',
                    'appointments',
                    'doctor',
                    'todaySchedule',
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
                if (
                    (typeof data.type === 'string' && data.type.startsWith('queue.')) ||
                    Boolean(data.change) ||
                    data.event === 'calendar.changed'
                ) {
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

    const extractAxiosError = (err: unknown, fallback: string): string => {
        if (axios.isAxiosError(err)) {
            if (typeof err.response?.data?.error === 'string') {
                return err.response.data.error;
            }
            if (typeof err.response?.data?.message === 'string') {
                return err.response.data.message;
            }
        }
        if (err instanceof Error) {
            return err.message;
        }
        return fallback;
    };

    const requestConfirmOrRun = (
        needsConfirm: boolean,
        config: { title: string; message: string; confirmLabel: string; tone: 'danger' | 'warning' },
        action: () => void
    ) => {
        if (isReadOnly || isActionLoading) return;
        if (!needsConfirm) {
            action();
            return;
        }
        setPendingConfirm({ ...config, onConfirm: action });
    };

    // Change Doctor Availability Status
    const executeStatusChange = async (newStatus: DoctorInfo['queue_status']) => {
        if (isReadOnly || newStatus === doctorStatus) return;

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
            setErrorMessage(extractAxiosError(err, 'Error changing doctor status.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleStatusChange = (newStatus: DoctorInfo['queue_status']) => {
        if (isReadOnly || newStatus === doctorStatus) return;
        requestConfirmOrRun(
            Boolean(currentPatient && (newStatus === 'idle' || newStatus === 'break_time')),
            {
                title: `Switch to ${newStatus === 'break_time' ? 'Break Time' : 'Idle'}?`,
                message: `You currently have ${currentPatient?.patient_name ?? 'an active patient'} in consultation. Switching status will pause the encounter, return the patient to the waiting queue, and release your chair.`,
                confirmLabel: 'Confirm Status Change',
                tone: 'warning',
            },
            () => void executeStatusChange(newStatus)
        );
    };

    const dccReloadProps = ['currentPatient', 'waitingQueue', 'completedQueue', 'availableWalkIns', 'appointments', 'counters', 'doctor'] as const;

    const promoteTicketToServingAndOpenWorkspace = (data: any) => {
        const ticket = data?.ticket;
        const visitId: number | null = data?.visit_id ?? ticket?.visit_id ?? null;
        const patientId: number | null = data?.patient_id ?? ticket?.patient_id ?? null;
        const firstName = ticket?.patient?.first_name || '';
        const lastName = ticket?.patient?.last_name || '';
        const formattedName = formatDccPatientName(
            [firstName, lastName].filter(Boolean).join(' ').trim() || 'Patient',
            firstName,
            lastName
        );

        if (ticket) {
            const promoted: DCCPatient = {
                id: Number(ticket.id),
                queue_code: ticket.queue_code || '',
                queue_number: Number(ticket.queue_number || 0),
                status: 'current',
                queue_type: ticket.queue_type || 'walk_in',
                patient_id: Number(patientId ?? ticket.patient_id),
                patient_name: formattedName,
                patient_first_name: firstName || null,
                patient_last_name: lastName || null,
                patient_phone: ticket.patient?.phone,
                chart_number: ticket.patient?.chart_number,
                check_in_time: null,
                started_at: 'Just now',
                completed_time: null,
                appointment_id: ticket.appointment_id ? Number(ticket.appointment_id) : null,
                visit_id: visitId,
                is_walk_in: Boolean(ticket.is_walk_in),
                notes: ticket.notes,
            };

            setCurrentPatient(promoted);
            setWaitingQueue((prev) => prev.filter((item) => item.id !== promoted.id));
            setAppointments((prev) =>
                prev.map((row) =>
                    row.queue_id === promoted.id
                        ? {
                              ...row,
                              queue_status: 'current',
                              visit_id: visitId ?? row.visit_id,
                              current_dentist_user_id: doctor.id,
                          }
                        : row
                )
            );
        }

        setActionMessage(`${formattedName} (${ticket?.queue_code ?? 'Ticket'}) is now being served. Opening patient workspace...`);

        if (visitId) {
            router.visit(`/app/clinical/encounters/${visitId}`);
        } else if (patientId) {
            router.visit(`/app/clinical/patients/${patientId}/workspace`);
        } else {
            router.reload({ only: [...dccReloadProps] });
        }
    };

    // Call Next Patient -> promotes directly to 'current' (Now Serving) and opens Patient Workspace
    const handleCallNext = async () => {
        if (isReadOnly || isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post('/app/queue/call-next');

            if (res.data && res.data.success) {
                promoteTicketToServingAndOpenWorkspace(res.data);
            } else if (res.data && res.data.no_patient) {
                setErrorMessage(res.data.message || 'No eligible waiting patients in queue.');
            } else {
                setErrorMessage(res.data?.error || 'Failed to call next patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error calling next patient.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    // Auto-call lifecycle when returning from completed workspace encounter (?auto_call=1)
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('auto_call') === '1' || urlParams.get('auto_call') === 'true') {
            const cleanUrl = window.location.pathname;
            window.history.replaceState({}, '', cleanUrl);
            if (!isReadOnly && !currentPatient && waitingQueue.length > 0) {
                void handleCallNext();
            }
        }
    }, []);

    // Call specific ticket -> promotes directly to 'current' (Now Serving) and opens Patient Workspace
    const executeCallTicket = async (ticketId: number) => {
        if (isReadOnly || isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${ticketId}/call`);

            if (res.data && res.data.success) {
                promoteTicketToServingAndOpenWorkspace(res.data);
            } else {
                setErrorMessage(res.data?.error || 'Failed to call patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Network error calling patient.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleCallTicket = (ticketId: number) => {
        if (currentPatient && currentPatient.id !== ticketId) {
            const workspaceHref = currentPatient.visit_id
                ? `/app/clinical/encounters/${currentPatient.visit_id}`
                : `/app/clinical/patients/${currentPatient.patient_id}/workspace`;

            setPendingConfirm({
                title: 'Active Consultation in Progress',
                message: `${currentPatient.patient_name} (${currentPatient.queue_code}) currently has an open consultation in Now Serving. Complete the visit in Workspace or Revert the patient to the waiting queue before calling another patient.`,
                confirmLabel: 'Open Active Workspace',
                tone: 'warning',
                onConfirm: () => {
                    router.visit(workspaceHref);
                },
            });
            return;
        }
        void executeCallTicket(ticketId);
    };

    // Unassign Walk-In back to branch First Available pool without cancelling ticket or dropping record access
    const handleUnassignWalkIn = async (ticketId: number) => {
        if (isReadOnly || isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.patch(`/app/queue/tickets/${ticketId}/assign`, {
                dentist_user_id: null,
                reason: 'Returned to branch unassigned walk-in queue from DCC',
            });
            if (res.data && res.data.success) {
                setActionMessage(`Walk-in ticket ${res.data.ticket?.queue_code ?? ''} returned to Pending Walk-ins.`);
                router.reload({ only: [...dccReloadProps] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to unassign walk-in.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error unassigning walk-in.'));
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
                router.reload({ only: ['currentPatient', 'waitingQueue', 'completedQueue', 'availableWalkIns', 'appointments', 'counters', 'doctor'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to revert patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error reverting patient.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    // Mark Ticket as No Show (Legacy V1 doctor_revert_visit.php parity)
    const executeNoShowTicket = async (ticketId: number) => {
        if (isReadOnly || isActionLoading) return;
        setIsActionLoading(true);
        setActionMessage(null);
        setErrorMessage(null);

        try {
            const res = await axios.post(`/app/queue/tickets/${ticketId}/no-show`);

            if (res.data && res.data.success) {
                setActionMessage(res.data.message || 'Patient marked as no-show.');
                setIsWorkspaceOpen(false);
                router.reload({ only: ['currentPatient', 'waitingQueue', 'completedQueue', 'availableWalkIns', 'appointments', 'counters', 'doctor'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to mark as no-show.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error marking no-show.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleNoShowTicket = (ticketId: number) => {
        requestConfirmOrRun(
            true,
            {
                title: 'Mark Patient as No-Show?',
                message: 'This will cancel the queue ticket, release the chair, and mark the linked appointment as No-Show.',
                confirmLabel: 'Confirm No-Show',
                tone: 'danger',
            },
            () => void executeNoShowTicket(ticketId)
        );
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
                router.reload({ only: ['currentPatient', 'waitingQueue', 'completedQueue', 'availableWalkIns', 'appointments', 'counters', 'doctor'] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to accept walk-in.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error accepting walk-in.'));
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
                const patientObj =
                    selectedWalkInPatient && String(selectedWalkInPatient.id) === walkInPatientId
                        ? selectedWalkInPatient
                        : patientOptions.find((p) => String(p.id) === walkInPatientId);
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
                setSelectedWalkInPatient(null);
                router.reload({ only: [...dccReloadProps] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to admit walk-in ticket.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error submitting walk-in.'));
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
                router.reload({ only: [...dccReloadProps] });
            } else {
                setErrorMessage(res.data?.error || 'Failed to check in scheduled patient.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error checking in patient.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    const openRescheduleModal = (appt: DCCAppointment) => {
        if (isReadOnly || appt.scheduling_type === 'walk_in' || !appt.id) return;
        setRescheduleTarget(appt);
        setRescheduleType(appt.scheduling_type === 'open_time' ? 'open_time' : 'fixed_one_hour');
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        setRescheduleDate(tomorrow.toLocaleDateString('en-CA'));
        setRescheduleSlotStart('09:00');
        setRescheduleSlotEnd('10:00');
        setRescheduleReason('Rescheduled from Doctor Command Center');
    };

    const handleSubmitReschedule = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly || isActionLoading || !rescheduleTarget || !rescheduleTarget.id) return;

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
                        expected_revision: rescheduleTarget.revision ?? 1,
                        purpose: rescheduleTarget.purpose || 'Rescheduled from Doctor Command Center',
                        notes: rescheduleReason || 'Rescheduled from DCC',
                    }
                    : {
                        scheduling_type: 'fixed_one_hour',
                        appointment_day: rescheduleDate,
                        selected_slot: rescheduleSlotStart,
                        dentist_user_id: doctor.id,
                        expected_revision: rescheduleTarget.revision ?? 1,
                        purpose: rescheduleTarget.purpose || 'Rescheduled from Doctor Command Center',
                        notes: rescheduleReason || 'Rescheduled from DCC',
                    };

            const res = await axios.patch(`/app/appointments/${rescheduleTarget.id}/reschedule`, payload);
            if (res.data) {
                setActionMessage(`Appointment for ${rescheduleTarget.patient_name} rescheduled to ${rescheduleDate}.`);
                setRescheduleTarget(null);
                setIsTodaysAppointmentsModalOpen(false);
                router.reload({ only: ['appointments', 'counters', 'todaySchedule'] });
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error rescheduling appointment.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    // 3-Tier Appointment Sort Tier resolver (Milestone C: part 2.docx)
    // Tier 1: SERVING (active chairside consultation)
    // Tier 2: WAITING / CHECKED IN
    // Tier 3: UPCOMING / SCHEDULED / CONFIRMED / WALKIN
    // Tier 4: NO SHOW / CANCELLED
    // Tier 5: COMPLETED / DONE (strictly at bottom)
    const getApptTier = (appt: DCCAppointment): number => {
        if (appt.queue_status === 'current') return 1;
        if (['seated', 'called'].includes(appt.queue_status ?? '')) return 2;
        if (appt.queue_status === 'waiting' || appt.status === 'checked_in') return 2;
        if (appt.status === 'confirmed' || appt.scheduling_type === 'walk_in' || appt.status === 'pending') return 3;
        if (appt.status === 'no_show' || appt.status === 'cancelled') return 4;
        if (appt.status === 'completed' || appt.queue_status === 'done') return 5;
        return 3;
    };

    // Filter and 3-Tier Sort appointments
    const filteredAppointments = useMemo(() => {
        const q = apptSearch.trim().toLowerCase();
        const list = appointments.filter((appt) => {
            const matchesTab = (() => {
                if (apptFilter === 'all') return true;
                if (apptFilter === 'confirmed') {
                    return (
                        ['confirmed', 'scheduled', 'pending_confirmation'].includes(appt.status) &&
                        !appt.queue_status
                    );
                }
                if (apptFilter === 'waiting') {
                    return (
                        ['waiting', 'called', 'seated'].includes(appt.queue_status ?? '') ||
                        (appt.status === 'checked_in' && appt.queue_status !== 'current')
                    );
                }
                if (apptFilter === 'walkin') {
                    return (
                        appt.scheduling_type === 'walk_in' &&
                        appt.status !== 'completed' &&
                        appt.queue_status !== 'done' &&
                        appt.status !== 'needs_reschedule' &&
                        appt.status !== 'no_show' &&
                        appt.status !== 'cancelled'
                    );
                }
                if (apptFilter === 'completed') return appt.status === 'completed' || appt.queue_status === 'done';
                if (apptFilter === 'rescheduled') return appt.status === 'needs_reschedule';
                if (apptFilter === 'no_show') return appt.status === 'no_show' || appt.status === 'cancelled';
                return true;
            })();
            if (!matchesTab) return false;
            if (!q) return true;
            const formattedDisplay = formatDccPatientName(appt.patient_name, appt.patient_first_name, appt.patient_last_name);
            return (
                appt.patient_name.toLowerCase().includes(q) ||
                formattedDisplay.toLowerCase().includes(q) ||
                (appt.chart_number && appt.chart_number.toLowerCase().includes(q)) ||
                (appt.queue_code && appt.queue_code.toLowerCase().includes(q))
            );
        });

        return list.slice().sort((a, b) => {
            const tierA = getApptTier(a);
            const tierB = getApptTier(b);
            if (tierA !== tierB) {
                return tierA - tierB;
            }
            const ownA = a.is_assigned_to_me === false ? 1 : 0;
            const ownB = b.is_assigned_to_me === false ? 1 : 0;
            if (ownA !== ownB) {
                return ownA - ownB;
            }
            return 0; // preserve original appointment order within each tier
        });
    }, [appointments, apptFilter, apptSearch]);

    const walkinCount = appointments.filter(
        (a) =>
            a.scheduling_type === 'walk_in' &&
            a.status !== 'completed' &&
            a.queue_status !== 'done' &&
            a.status !== 'needs_reschedule' &&
            a.status !== 'no_show' &&
            a.status !== 'cancelled'
    ).length;
    const waitingCount = appointments.filter(
        (a) => ['waiting', 'called', 'seated'].includes(a.queue_status ?? '') || (a.status === 'checked_in' && a.queue_status !== 'current')
    ).length;
    const completedCount = appointments.filter((a) => a.status === 'completed' || a.queue_status === 'done').length;
    const confirmedCount = appointments.filter(
        (a) => ['confirmed', 'scheduled', 'pending_confirmation'].includes(a.status) && !a.queue_status
    ).length;
    const rescheduledCount = appointments.filter((a) => a.status === 'needs_reschedule').length;
    const noShowCount = appointments.filter((a) => a.status === 'no_show' || a.status === 'cancelled').length;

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
                <StatusBadge tone="success" size="sm" dot pulse>
                    Serving
                </StatusBadge>
            );
        }
        if (appt.queue_status === 'seated') {
            return (
                <StatusBadge tone="brand" size="sm" dot>
                    Seated
                </StatusBadge>
            );
        }
        if (appt.queue_status === 'called') {
            return (
                <StatusBadge tone="warning" size="sm" dot>
                    Called
                </StatusBadge>
            );
        }
        if (appt.queue_status === 'waiting' || appt.status === 'checked_in') {
            return (
                <StatusBadge tone="warning" size="sm" dot>
                    Waiting
                </StatusBadge>
            );
        }
        if (appt.status === 'completed' || appt.queue_status === 'done') {
            return (
                <StatusBadge tone="neutral" size="sm" icon="bi-check-circle-fill">
                    Done
                </StatusBadge>
            );
        }
        if (appt.status === 'needs_reschedule') {
            return (
                <StatusBadge tone="warning" size="sm" dot>
                    Rescheduled
                </StatusBadge>
            );
        }
        if (appt.status === 'no_show' || appt.status === 'cancelled') {
            return (
                <StatusBadge tone="danger" size="sm" dot>
                    {appt.status === 'no_show' ? 'No Show' : 'Cancelled'}
                </StatusBadge>
            );
        }
        if (appt.status === 'pending_confirmation') {
            return (
                <StatusBadge tone="warning" size="sm" dot>
                    Pending Confirmation
                </StatusBadge>
            );
        }
        return (
            <StatusBadge tone="info" size="sm" dot>
                Confirmed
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
                key: 'confirmed',
                label: 'Confirmed',
                count: confirmedCount,
                tone: 'info' as const,
                active: apptFilter === 'confirmed',
                onClick: () => setApptFilter('confirmed'),
            },
            {
                key: 'waiting',
                label: 'Waiting',
                count: waitingCount,
                tone: 'warning' as const,
                active: apptFilter === 'waiting',
                onClick: () => setApptFilter('waiting'),
            },
            {
                key: 'walkin',
                label: 'Walk-In',
                count: walkinCount,
                tone: 'neutral' as const,
                active: apptFilter === 'walkin',
                onClick: () => setApptFilter('walkin'),
            },
            {
                key: 'completed',
                label: 'Done',
                count: completedCount,
                tone: 'neutral' as const,
                active: apptFilter === 'completed',
                onClick: () => setApptFilter('completed'),
            },
            {
                key: 'rescheduled',
                label: 'Rescheduled',
                count: rescheduledCount,
                tone: 'warning' as const,
                active: apptFilter === 'rescheduled',
                onClick: () => setApptFilter('rescheduled'),
            },
            {
                key: 'no_show',
                label: 'No Show',
                count: noShowCount,
                tone: 'danger' as const,
                active: apptFilter === 'no_show',
                onClick: () => setApptFilter('no_show'),
            },
        ],
        [appointments.length, confirmedCount, waitingCount, walkinCount, completedCount, rescheduledCount, noShowCount, apptFilter]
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
                <div className="font-bold text-slate-900 truncate max-w-[160px]">
                    {formatDccPatientName(w.patient_name, w.patient_first_name, w.patient_last_name)}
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
                        disabled={isReadOnly || isActionLoading}
                        onClick={() => handleCallTicket(w.id)}
                        className="px-3 py-1 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white font-bold rounded-lg text-[11px] transition-colors border border-blue-200 hover:border-transparent cursor-pointer disabled:opacity-50"
                    >
                        Call
                    </button>
                    {w.is_walk_in && (
                        <button
                            type="button"
                            disabled={isReadOnly || isActionLoading}
                            data-testid={`btn-dcc-unassign-walkin-queue-${w.id}`}
                            onClick={() => handleUnassignWalkIn(w.id)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                        >
                            Unassign
                        </button>
                    )}
                </RowActionsCell>
            ),
        },
    ];

    const dccAppointmentColumns: DataTableColumn<DCCAppointment>[] = [
        {
            key: 'patient',
            header: 'Patient',
            kind: 'text',
            sortValue: (appt) => formatDccPatientName(appt.patient_name, appt.patient_first_name, appt.patient_last_name),
            render: (appt) => (
                <div className="min-w-0">
                    <div
                        className="font-bold text-slate-900 leading-tight truncate"
                        data-testid={`dcc-appt-patient-${appt.row_key ?? appt.id}`}
                    >
                        {formatDccPatientName(appt.patient_name, appt.patient_first_name, appt.patient_last_name)}
                    </div>
                    {appt.dentist_name && (
                        <span
                            title={appt.is_assigned_to_me === false ? appt.dentist_name : undefined}
                            className={`inline-block mt-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded whitespace-nowrap truncate max-w-[140px] ${appt.is_assigned_to_me === false
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-blue-50 text-blue-700'
                                }`}
                        >
                            {appt.is_assigned_to_me === false ? appt.dentist_name : 'Assigned to You'}
                        </span>
                    )}
                </div>
            ),
        },
        {
            key: 'type_time',
            header: 'Type · Time',
            kind: 'datetime',
            sortValue: (appt) => `${appt.scheduling_type ?? ''} ${appt.time ?? ''}`,
            render: (appt) => {
                const { typeLabel, timeLabel } = formatDccTypeTime(appt.scheduling_type, appt.time);
                const badgeTone =
                    typeLabel === 'WALK-IN'
                        ? 'bg-purple-50 text-purple-700 border-purple-200/80'
                        : typeLabel === 'OPEN TIME'
                            ? 'bg-teal-50 text-teal-700 border-teal-200/80'
                            : 'bg-slate-100 text-slate-700 border-slate-200';
                return (
                    <div
                        className="inline-flex flex-wrap items-center gap-1.5 text-xs font-sans tabular-nums"
                        data-testid={`dcc-appt-type-time-${appt.row_key ?? appt.id}`}
                    >
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wide whitespace-nowrap ${badgeTone}`}>
                            {typeLabel}
                        </span>
                        <span className="text-slate-300 font-bold" aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800 whitespace-nowrap">{timeLabel}</span>
                    </div>
                );
            },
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
                    {appt.queue_status === 'current' && appt.current_dentist_user_id && appt.current_dentist_user_id !== doctor.id ? (
                        <Link
                            href={`/app/patients?patient_id=${appt.patient_id}`}
                            data-testid={`dcc-appt-view-record-${appt.row_key ?? appt.id}`}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                        >
                            View Record
                        </Link>
                    ) : appt.queue_status === 'current' && (appt.visit_id || currentPatient?.visit_id) ? (
                        <Link
                            href={`/app/clinical/encounters/${appt.visit_id || currentPatient?.visit_id}`}
                            data-testid={`dcc-appt-workspace-${appt.id}`}
                            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                        >
                            Workspace
                        </Link>
                    ) : appt.queue_id && (appt.queue_status === 'waiting' || appt.queue_status === 'called' || appt.queue_status === 'seated') ? (
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                            <button
                                type="button"
                                disabled={isReadOnly || isActionLoading}
                                data-testid={`dcc-appt-call-${appt.row_key ?? appt.id}`}
                                onClick={() => handleCallTicket(appt.queue_id!)}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                            >
                                Call
                            </button>
                            {appt.is_walk_in_ticket && appt.is_assigned_to_me !== false && (
                                <button
                                    type="button"
                                    disabled={isReadOnly || isActionLoading}
                                    data-testid={`dcc-appt-unassign-${appt.row_key ?? appt.id}`}
                                    onClick={() => handleUnassignWalkIn(appt.queue_id!)}
                                    className="px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                    Unassign
                                </button>
                            )}
                        </div>
                    ) : appt.queue_id && appt.queue_status === 'pending' ? (
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                            <button
                                type="button"
                                disabled={isReadOnly || isActionLoading}
                                data-testid={`dcc-appt-claim-${appt.row_key ?? appt.id}`}
                                onClick={() => handleAcceptWalkIn(appt.queue_id!)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                            >
                                Claim
                            </button>
                            <Link
                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                data-testid={`dcc-appt-view-record-${appt.row_key ?? appt.id}`}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center justify-center"
                            >
                                View
                            </Link>
                        </div>
                    ) : appt.status === 'needs_reschedule' ? (
                        <Link
                            href={`/app/calendar?date=${encodeURIComponent(appt.rescheduled_day || appt.appointment_day || '')}&view=timeGridDay`}
                            data-testid={`dcc-appt-calendar-${appt.row_key ?? appt.id}`}
                            className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold rounded-xl text-xs transition-colors inline-flex items-center gap-1.5 justify-center cursor-pointer"
                        >
                            <i className="bi bi-calendar3" aria-hidden="true" />
                            <span>Calendar</span>
                        </Link>
                    ) : !appt.queue_id && ['pending_confirmation', 'confirmed', 'scheduled'].includes(appt.status) ? (
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                            <button
                                type="button"
                                disabled={isReadOnly || isActionLoading}
                                data-testid={`dcc-appt-checkin-${appt.id}`}
                                onClick={() => handleDoctorCheckInScheduled(appt)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] shadow-xs transition-all inline-flex items-center justify-center hover:shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                                Check In
                            </button>
                            <button
                                type="button"
                                disabled={isReadOnly || isActionLoading}
                                data-testid={`dcc-appt-reschedule-${appt.id}`}
                                onClick={() => openRescheduleModal(appt)}
                                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center justify-center cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                                Reschedule
                            </button>
                        </div>
                    ) : appt.status === 'completed' || appt.queue_status === 'done' ? (
                        <Link
                            href={`/app/patients?patient_id=${appt.patient_id}`}
                            data-testid={`dcc-appt-view-record-${appt.id}`}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                        >
                            View Record
                        </Link>
                    ) : ['no_show', 'cancelled'].includes(appt.status) ? (
                        <Link
                            href={
                                appt.id
                                    ? `/app/calendar?reschedule_id=${appt.id}`
                                    : `/app/calendar?patient_id=${appt.patient_id}${appt.queue_id ? `&reschedule_ticket_id=${appt.queue_id}` : ''}`
                            }
                            data-testid={`dcc-appt-reschedule-${appt.row_key ?? appt.id}`}
                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                        >
                            Reschedule
                        </Link>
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
            className: 'w-7 px-2',
            headerClassName: 'w-7 px-2',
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
            sortValue: (wi) => formatDccPatientName(wi.patient_name, wi.patient_first_name, wi.patient_last_name),
            render: (wi) => (
                <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                        {formatDccPatientName(wi.patient_name, wi.patient_first_name, wi.patient_last_name)}
                    </div>
                    <span
                        className={`inline-block mt-0.5 text-[10px] font-semibold whitespace-nowrap ${wi.is_assigned_to_me
                            ? 'text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200/80'
                            : 'text-slate-500'
                            }`}
                    >
                        {wi.assigned_label || (wi.is_assigned_to_me ? 'Assigned to You' : 'Unassigned')}
                    </span>
                </div>
            ),
        },
        {
            key: 'check_in',
            header: 'Check-In',
            kind: 'datetime',
            className: 'whitespace-nowrap',
            headerClassName: 'whitespace-nowrap',
            sortValue: (wi) => wi.check_in_time ?? '',
            render: (wi) => (
                <span className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {wi.check_in_time || '—'}
                </span>
            ),
        },
        {
            key: 'action',
            header: 'Action',
            kind: 'actions',
            className: 'w-16 whitespace-nowrap',
            headerClassName: 'w-16 whitespace-nowrap',
            render: (wi) => (
                <RowActionsCell>
                    <button
                        type="button"
                        disabled={isReadOnly || isActionLoading}
                        data-testid={`btn-dcc-claim-walkin-${wi.id}`}
                        title="Accept / Claim Walk-in"
                        onClick={() => handleAcceptWalkIn(wi.id)}
                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] shadow-xs transition-colors hover:shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                        {wi.is_assigned_to_me ? 'Accept' : 'Claim'}
                    </button>
                    <Link
                        href={`/app/patients?patient_id=${wi.patient_id}`}
                        data-testid={`btn-dcc-walkin-view-${wi.id}`}
                        className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-[11px] transition-colors inline-flex items-center whitespace-nowrap"
                    >
                        Record
                    </Link>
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

            <div className="space-y-6 max-w-7xl mx-auto pb-36 sm:pb-12">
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
                                disabled={isReadOnly || isActionLoading}
                                onClick={() => handleStatusChange('available')}
                                className={`min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center disabled:opacity-50 ${doctorStatus === 'available'
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                    }`}
                            >
                                Available
                            </button>

                            <button
                                type="button"
                                disabled={isReadOnly || isActionLoading}
                                onClick={() => handleStatusChange('idle')}
                                className={`min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center disabled:opacity-50 ${doctorStatus === 'idle'
                                    ? 'bg-slate-700 text-white shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                    }`}
                            >
                                Idle
                            </button>

                            <button
                                type="button"
                                disabled={isReadOnly || isActionLoading}
                                onClick={() => handleStatusChange('break_time')}
                                className={`min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center disabled:opacity-50 ${doctorStatus === 'break_time'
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
                                            <Link
                                                href={currentPatient.visit_id ? `/app/clinical/encounters/${currentPatient.visit_id}` : `/app/clinical/patients/${currentPatient.patient_id}/workspace`}
                                                data-testid="btnDccWorkspace"
                                                className="px-5 py-2.5 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all flex items-center justify-center hover:shadow-sm"
                                            >
                                                Workspace
                                            </Link>

                                            <button
                                                type="button"
                                                data-testid="btnDccRevert"
                                                disabled={isReadOnly || isActionLoading}
                                                onClick={() => handleRevertTicket(currentPatient.id)}
                                                className="px-3.5 py-2.5 min-h-[44px] bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center disabled:opacity-50"
                                            >
                                                Revert
                                            </button>

                                            <button
                                                type="button"
                                                data-testid="btnDccNoShow"
                                                disabled={isReadOnly || isActionLoading}
                                                onClick={() => handleNoShowTicket(currentPatient.id)}
                                                className="px-3.5 py-2.5 min-h-[44px] bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center disabled:opacity-50"
                                            >
                                                No Show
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
                                            disabled={isReadOnly || isActionLoading || waitingQueue.length === 0}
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
                                                            <span className="font-bold text-slate-900 text-sm">
                                                                {formatDccPatientName(w.patient_name, w.patient_first_name, w.patient_last_name)}
                                                            </span>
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
                                                <div className="pt-2 w-full flex justify-end">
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
                <div className="grid grid-cols-12 gap-4 xl:gap-5" data-testid="dcc-operations-grid">
                    {/* Left Master Column: Today's Appointments (~67% width: 8/12) */}
                    <div className="col-span-12 lg:col-span-8 min-w-0 flex flex-col gap-2" data-testid="dcc-appointments-column">
                        <div className="flex justify-end">
                            <button
                                type="button"
                                onClick={() => setIsTodaysAppointmentsModalOpen(true)}
                                className="text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                            >
                                Full Modal List ({appointments.length})
                            </button>
                        </div>
                        {!isMobile ? (
                            <DataTable
                                caption="Doctor Today's Appointments"
                                columns={dccAppointmentColumns}
                                data={paginatedAppointments}
                                getRowKey={(appt) => appt.row_key ?? String(appt.id)}
                                getRowTestId={(appt) => `dcc-appointment-row-${appt.row_key ?? appt.id}`}
                                rowClassName={(appt) =>
                                    appt.queue_status === 'current'
                                        ? 'bg-emerald-50/70 border-l-4 border-l-emerald-500 font-semibold text-emerald-950'
                                        : ''
                                }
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
                                        mobileMaxBadges={2}
                                        hasActiveFilters={apptFilter !== 'all' || apptSearch !== ''}
                                        onResetFilters={() => {
                                            setApptFilter('all');
                                            setApptSearch('');
                                        }}
                                    />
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
                                    mobileMaxBadges={2}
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
                                            <div
                                                key={`m-dcc-appt-${appt.id}`}
                                                className={`p-3.5 space-y-2.5 ${appt.queue_status === 'current'
                                                    ? 'bg-emerald-50/70 border-l-4 border-l-emerald-500 font-semibold text-emerald-950'
                                                    : ''
                                                    }`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-mono font-bold text-xs text-blue-700">
                                                                {appt.queue_code || '—'}
                                                            </span>
                                                            <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                                                                {formatDccTypeTime(appt.scheduling_type, appt.time).combined}
                                                            </span>
                                                        </div>
                                                        <div className="font-bold text-slate-900 text-sm mt-0.5">
                                                            {formatDccPatientName(appt.patient_name, appt.patient_first_name, appt.patient_last_name)}
                                                        </div>
                                                        {appt.chart_number && (
                                                            <span className="text-[10px] text-slate-400 font-mono font-medium">#{appt.chart_number}</span>
                                                        )}
                                                    </div>
                                                    <div className="text-right flex flex-col items-end gap-1 shrink-0">
                                                        {renderDccApptStatusBadge(appt)}
                                                    </div>
                                                </div>

                                                <div className="pt-2 w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                                                    {appt.queue_status === 'current' && appt.current_dentist_user_id && appt.current_dentist_user_id !== doctor.id ? (
                                                        <Link
                                                            href={`/app/patients?patient_id=${appt.patient_id}`}
                                                            data-testid={`dcc-appt-view-record-${appt.row_key ?? appt.id}`}
                                                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors inline-flex items-center justify-center cursor-pointer"
                                                        >
                                                            View Record
                                                        </Link>
                                                    ) : appt.queue_status === 'current' && (appt.visit_id || currentPatient?.visit_id) ? (
                                                        <Link
                                                            href={`/app/clinical/encounters/${appt.visit_id || currentPatient?.visit_id}`}
                                                            className="w-full sm:w-auto min-h-[38px] px-4 py-2 bg-[#122a50] hover:bg-[#1b3d6f] active:bg-[#0c1d38] text-white font-bold rounded-xl text-xs shadow-2xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            Workspace
                                                        </Link>
                                                    ) : appt.queue_id && (appt.queue_status === 'waiting' || appt.queue_status === 'called' || appt.queue_status === 'seated') ? (
                                                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                                                            <button
                                                                type="button"
                                                                disabled={isReadOnly || isActionLoading}
                                                                onClick={() => handleCallTicket(appt.queue_id!)}
                                                                className="flex-1 sm:flex-initial min-h-[38px] px-4 py-2 bg-[#122a50] hover:bg-[#1b3d6f] active:bg-[#0c1d38] text-white font-bold rounded-xl text-xs shadow-2xs transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                                                            >
                                                                Call
                                                            </button>
                                                            {appt.is_walk_in_ticket && appt.is_assigned_to_me !== false && (
                                                                <button
                                                                    type="button"
                                                                    disabled={isReadOnly || isActionLoading}
                                                                    onClick={() => handleUnassignWalkIn(appt.queue_id!)}
                                                                    className="min-h-[38px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                                                                >
                                                                    Unassign
                                                                </button>
                                                            )}
                                                        </div>
                                                    ) : appt.queue_id && appt.queue_status === 'pending' ? (
                                                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                                                            <button
                                                                type="button"
                                                                disabled={isReadOnly || isActionLoading}
                                                                onClick={() => handleAcceptWalkIn(appt.queue_id!)}
                                                                className="flex-1 sm:flex-initial min-h-[38px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                                                            >
                                                                Claim
                                                            </button>
                                                            <Link
                                                                href={`/app/patients?patient_id=${appt.patient_id}`}
                                                                className="min-h-[38px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
                                                            >
                                                                Record
                                                            </Link>
                                                        </div>
                                                    ) : appt.status === 'needs_reschedule' ? (
                                                        <Link
                                                            href={`/app/calendar?date=${encodeURIComponent(appt.rescheduled_day || appt.appointment_day || '')}&view=timeGridDay`}
                                                            data-testid={`dcc-appt-calendar-${appt.row_key ?? appt.id}`}
                                                            className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold rounded-xl text-xs transition-colors inline-flex items-center gap-1.5 justify-center cursor-pointer"
                                                        >
                                                            <i className="bi bi-calendar3" aria-hidden="true" />
                                                            <span>Calendar</span>
                                                        </Link>
                                                    ) : !appt.queue_id && ['pending_confirmation', 'confirmed', 'scheduled'].includes(appt.status) ? (
                                                        <button
                                                            type="button"
                                                            disabled={isReadOnly || isActionLoading}
                                                            onClick={() => handleDoctorCheckInScheduled(appt)}
                                                            className="w-full sm:w-auto min-h-[38px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-2xs transition-all flex items-center justify-center hover:shadow-xs cursor-pointer disabled:opacity-50"
                                                        >
                                                            Check In
                                                        </button>
                                                    ) : appt.status === 'completed' || appt.queue_status === 'done' ? (
                                                        <Link
                                                            href={`/app/patients?patient_id=${appt.patient_id}`}
                                                            className="w-full sm:w-auto min-h-[38px] px-4 py-2 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            View Record
                                                        </Link>
                                                    ) : ['no_show', 'cancelled'].includes(appt.status) ? (
                                                        <Link
                                                            href={
                                                                appt.id
                                                                    ? `/app/calendar?reschedule_id=${appt.id}`
                                                                    : `/app/calendar?patient_id=${appt.patient_id}${appt.queue_id ? `&reschedule_ticket_id=${appt.queue_id}` : ''}`
                                                            }
                                                            className="w-full sm:w-auto min-h-[38px] px-4 py-2 bg-amber-50 hover:bg-amber-100 active:bg-amber-200 text-amber-800 border border-amber-200 font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
                                                        >
                                                            Reschedule
                                                        </Link>
                                                    ) : (
                                                        <Link
                                                            href={`/app/patients?patient_id=${appt.patient_id}`}
                                                            className="w-full sm:w-auto min-h-[38px] px-4 py-2 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center cursor-pointer"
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

                    {/* Right Column: Pending Walk-ins (~33% width: 4/12) */}
                    <div className="col-span-12 lg:col-span-4 min-w-0 flex flex-col" data-testid="dcc-walkins-column">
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
                                            <h3 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
                                                Pending Walk-ins
                                            </h3>
                                            <span className="px-2 py-0.5 rounded-full text-xs font-bold font-sans tabular-nums bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                                                {availableWalkIns.length}
                                            </span>
                                        </div>
                                    </div>
                                }
                                pagination={
                                    <TablePagination
                                        currentPage={safeWalkInPage}
                                        totalPages={walkInTotalPages}
                                        totalItems={availableWalkIns.length}
                                        pageSize={walkInPageSize}
                                        hidePageSizeSelector
                                        onPageChange={setWalkInPage}
                                        itemLabel="walk-ins"
                                        embedded
                                        className="px-4 py-2.5"
                                        testId="dcc-walkins-pagination"
                                    />
                                }
                            />
                        ) : (
                            <div className="w-full max-w-full min-w-0 bg-white rounded-xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
                                <div className="p-3.5 sm:p-4 px-4 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <h3 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
                                            Pending Walk-ins
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-full text-xs font-bold font-sans tabular-nums bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                                            {availableWalkIns.length}
                                        </span>
                                    </div>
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
                                                        <div className="font-bold text-slate-900 text-sm mt-0.5">
                                                            {formatDccPatientName(wi.patient_name, wi.patient_first_name, wi.patient_last_name)}
                                                        </div>
                                                    </div>
                                                    <div className="text-right">
                                                        <span
                                                            className={`text-[11px] font-semibold ${wi.is_assigned_to_me
                                                                ? 'text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200'
                                                                : 'text-slate-500'
                                                                }`}
                                                        >
                                                            {wi.assigned_label || (wi.is_assigned_to_me ? 'Assigned to You' : 'Unassigned')}
                                                        </span>
                                                        <div className="text-[11px] font-sans tabular-nums text-slate-400 mt-0.5">{wi.check_in_time || '—'}</div>
                                                    </div>
                                                </div>
                                                <div className="pt-2 w-full flex flex-wrap items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={isReadOnly || isActionLoading}
                                                        title="Accept / Claim Walk-in"
                                                        onClick={() => handleAcceptWalkIn(wi.id)}
                                                        className="flex-1 sm:flex-initial sm:w-auto min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                                                    >
                                                        {wi.is_assigned_to_me ? 'Accept' : 'Claim'}
                                                    </button>
                                                    <Link
                                                        href={`/app/patients?patient_id=${wi.patient_id}`}
                                                        className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center"
                                                    >
                                                        Record
                                                    </Link>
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
                                        hidePageSizeSelector
                                        onPageChange={setWalkInPage}
                                        itemLabel="walk-ins"
                                        embedded
                                        className="px-4 py-2.5"
                                        testId="dcc-walkins-pagination"
                                    />
                                )}
                            </div>
                        )}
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
                            <WalkInPatientSelector
                                patientOptions={patientOptions}
                                value={walkInPatientId}
                                onChange={(id, patient) => {
                                    setWalkInPatientId(id);
                                    setSelectedWalkInPatient(patient ?? null);
                                }}
                            />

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
                                        className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${assignToMe ? 'bg-blue-600' : 'bg-slate-300'
                                            }`}
                                    >
                                        <span
                                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${assignToMe ? 'translate-x-5' : 'translate-x-0'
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
                                <Link
                                    href={currentPatient.visit_id ? `/app/clinical/encounters/${currentPatient.visit_id}` : `/app/clinical/patients/${currentPatient.patient_id}/workspace`}
                                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors"
                                >
                                    Open Full Clinical Workspace →
                                </Link>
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
                        <div className="flex flex-wrap items-center gap-1.5 py-3 border-b border-slate-100 flex-shrink-0 text-xs">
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
                                        className={`px-3 py-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap ${isActive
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
                                                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isCurrent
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
                                                        {formatDccPatientName(appt.patient_name, appt.patient_first_name, appt.patient_last_name)}
                                                    </h4>
                                                    {appt.chart_number && (
                                                        <span className="text-[11px] text-slate-400 font-mono">
                                                            #{appt.chart_number}
                                                        </span>
                                                    )}
                                                </div>
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${appt.scheduling_type === 'walk_in'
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
                                                    {appt.scheduling_type !== 'walk_in' && (
                                                        <button
                                                            type="button"
                                                            data-testid={`dcc-modal-reschedule-${appt.id}`}
                                                            onClick={() => openRescheduleModal(appt)}
                                                            className="text-slate-600 hover:text-blue-600 font-semibold px-2.5 py-1.5 min-h-[44px] rounded-lg hover:bg-slate-100 transition-colors inline-flex items-center justify-center cursor-pointer"
                                                        >
                                                            Reschedule
                                                        </button>
                                                    )}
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

            {/* Slide-over Calendar Scheduling Drawer (Milestone D: part 2.docx) */}
            {rescheduleTarget && (
                <div
                    data-testid="dcc-reschedule-drawer"
                    className="fixed inset-0 z-[1120] overflow-hidden"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Reschedule Appointment"
                >
                    {/* Backdrop */}
                    <div
                        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity duration-300"
                        onClick={() => !isActionLoading && setRescheduleTarget(null)}
                        aria-hidden="true"
                    />

                    <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
                        <div className="w-screen max-w-md bg-white shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
                            {/* Drawer Header */}
                            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
                                <div>
                                    <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                                        <i className="bi bi-calendar-event text-blue-600" aria-hidden="true" />
                                        <span>Reschedule Appointment</span>
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {formatDccPatientName(rescheduleTarget.patient_name, rescheduleTarget.patient_first_name, rescheduleTarget.patient_last_name)}
                                        {rescheduleTarget.chart_number ? ` · #${rescheduleTarget.chart_number}` : ''}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setRescheduleTarget(null)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 text-lg transition-colors cursor-pointer"
                                    aria-label="Close drawer"
                                >
                                    &times;
                                </button>
                            </div>

                            {/* Drawer Form Body */}
                            <form onSubmit={handleSubmitReschedule} className="flex-1 flex flex-col justify-between overflow-y-auto">
                                <div className="p-5 space-y-5">
                                    {/* Patient & Original Time Badge */}
                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                                        <div className="text-slate-500 font-medium">Original Scheduled Slot:</div>
                                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                            <i className="bi bi-clock text-slate-400" aria-hidden="true" />
                                            <span>{rescheduleTarget.time}</span>
                                            <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 font-semibold">
                                                {rescheduleTarget.scheduling_type === 'open_time' ? 'Open Time' : 'Fixed'}
                                            </span>
                                        </div>
                                    </div>

                                    {/* New Date & Quick Presets */}
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-xs font-semibold text-slate-700">Target Date</label>
                                            <div className="flex items-center gap-1 text-[11px]">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const d = new Date();
                                                        d.setDate(d.getDate() + 1);
                                                        setRescheduleDate(d.toISOString().slice(0, 10));
                                                    }}
                                                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium transition-colors"
                                                >
                                                    Tomorrow
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const d = new Date();
                                                        d.setDate(d.getDate() + 7);
                                                        setRescheduleDate(d.toISOString().slice(0, 10));
                                                    }}
                                                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium transition-colors"
                                                >
                                                    +7 Days
                                                </button>
                                            </div>
                                        </div>
                                        <input
                                            type="date"
                                            required
                                            data-testid="dcc-reschedule-date"
                                            value={rescheduleDate}
                                            onChange={(e) => setRescheduleDate(e.target.value)}
                                            className="w-full text-xs rounded-xl border border-slate-300 p-2.5 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>

                                    {/* Scheduling Type */}
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">Scheduling Mode</label>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                disabled={rescheduleType !== 'fixed_one_hour'}
                                                onClick={() => setRescheduleType('fixed_one_hour')}
                                                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 ${rescheduleType === 'fixed_one_hour'
                                                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                    }`}
                                            >
                                                Fixed Time Slot
                                            </button>
                                            <button
                                                type="button"
                                                disabled={rescheduleType !== 'open_time'}
                                                onClick={() => setRescheduleType('open_time')}
                                                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 ${rescheduleType === 'open_time'
                                                    ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                    }`}
                                            >
                                                Open Time (Anytime)
                                            </button>
                                        </div>
                                    </div>

                                    {/* Fixed Slot Time Inputs & Quick Time Chips */}
                                    {rescheduleType === 'fixed_one_hour' && (
                                        <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Time</label>
                                                    <input
                                                        type="time"
                                                        required
                                                        data-testid="dcc-reschedule-start"
                                                        value={rescheduleSlotStart}
                                                        onChange={(e) => setRescheduleSlotStart(e.target.value)}
                                                        className="w-full text-xs rounded-lg border border-slate-300 p-2 bg-white"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">End Time</label>
                                                    <input
                                                        type="time"
                                                        required
                                                        data-testid="dcc-reschedule-end"
                                                        value={rescheduleSlotEnd}
                                                        onChange={(e) => setRescheduleSlotEnd(e.target.value)}
                                                        className="w-full text-xs rounded-lg border border-slate-300 p-2 bg-white"
                                                    />
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                <span className="text-[10px] text-slate-400 font-medium">Quick Slots:</span>
                                                {[
                                                    { label: '9:00 AM', start: '09:00', end: '09:30' },
                                                    { label: '10:00 AM', start: '10:00', end: '10:30' },
                                                    { label: '11:00 AM', start: '11:00', end: '11:30' },
                                                    { label: '2:00 PM', start: '14:00', end: '14:30' },
                                                    { label: '3:00 PM', start: '15:00', end: '15:30' },
                                                ].map((slot) => (
                                                    <button
                                                        key={slot.label}
                                                        type="button"
                                                        onClick={() => {
                                                            setRescheduleSlotStart(slot.start);
                                                            setRescheduleSlotEnd(slot.end);
                                                        }}
                                                        className="text-[10px] px-2 py-0.5 rounded bg-white hover:bg-blue-50 hover:text-blue-700 border border-slate-200 transition-colors font-medium cursor-pointer"
                                                    >
                                                        {slot.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Reschedule Reason */}
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">Reason / Clinical Notes</label>
                                        <textarea
                                            rows={2}
                                            value={rescheduleReason}
                                            onChange={(e) => setRescheduleReason(e.target.value)}
                                            placeholder="Reason for rescheduling (optional)..."
                                            className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>
                                </div>

                                {/* Drawer Footer */}
                                <div className="p-4 px-5 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/80">
                                    <button
                                        type="button"
                                        onClick={() => setRescheduleTarget(null)}
                                        className="px-4 py-2 min-h-[44px] text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        data-testid="btn-dcc-save-schedule"
                                        disabled={isActionLoading}
                                        className="px-5 py-2 min-h-[44px] text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 inline-flex items-center justify-center cursor-pointer"
                                    >
                                        {isActionLoading ? 'Saving...' : 'Save & Reschedule'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmation Modal for Destructive / Overwrite Queue Actions */}
            {pendingConfirm && (
                <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
                        <div className="space-y-1.5">
                            <h3 className="font-bold text-slate-900 text-base">{pendingConfirm.title}</h3>
                            <p className="text-xs text-slate-600 leading-relaxed">{pendingConfirm.message}</p>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setPendingConfirm(null)}
                                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                data-testid="btn-dcc-confirm-action"
                                onClick={() => {
                                    const run = pendingConfirm.onConfirm;
                                    setPendingConfirm(null);
                                    run();
                                }}
                                className={`px-4 py-2 min-h-[40px] text-xs font-bold text-white rounded-xl shadow-xs transition-colors cursor-pointer ${pendingConfirm.tone === 'danger'
                                    ? 'bg-rose-600 hover:bg-rose-700'
                                    : 'bg-amber-600 hover:bg-amber-700'
                                    }`}
                            >
                                {pendingConfirm.confirmLabel}
                            </button>
                        </div>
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

            {/* Floating Action Button (+): Always accessible trigger for Add Walk-In modal */}
            {!isReadOnly && (
                <button
                    type="button"
                    data-testid="btn-floating-add-walkin"
                    onClick={() => setIsAddWalkInOpen(true)}
                    title="Add Walk-In"
                    aria-label="Add Walk-In"
                    className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] right-4 lg:bottom-8 lg:right-8 z-[1020] inline-flex items-center justify-center h-13 w-13 sm:h-14 sm:w-14 rounded-full bg-[#122a50] text-white shadow-xl hover:bg-[#0c1f38] hover:scale-105 active:scale-95 transition-all duration-150 cursor-pointer"
                >
                    <i className="bi bi-plus text-3xl font-bold leading-none" aria-hidden="true" />
                </button>
            )}
        </AppShellLayout>
    );
}
