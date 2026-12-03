import React, { useEffect, useRef, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import { Button } from '@/Components/ui/Button';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { CalendarEventProps } from '@/Pages/Appointments/Components/AppointmentEvent';
import type { SharedInertiaProps } from '@/types/inertia';
import { getCsrfToken } from '@/lib/csrf';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';

export interface DentistOption {
    id: number;
    name: string;
    specialization: string;
    license_number: string;
}

export interface PatientOption {
    id: number;
    chart_number: string;
    name: string;
    dob?: string;
}

export interface TimeSlot {
    time: string;
    start_at: string;
    end_at: string;
    label: string;
    available: boolean;
    conflict_reason?: string | null;
}

interface CreateAppointmentModalProps {
    isOpen: boolean;
    onClose: () => void;
    dentists: DentistOption[];
    patients: PatientOption[];
    procedureSuggestions?: string[];
    defaultDentistId?: number;
    defaultPatientId?: number;
    defaultDate?: string;
    defaultSlot?: string;
    defaultPurpose?: string;
    lockPatient?: boolean;
    disablePageReload?: boolean;
    zIndexClass?: string;
    branchName?: string;
    rescheduleAppointment?: CalendarEventProps | null;
    rescheduleTicketId?: number | null;
    duplicateFrom?: CalendarEventProps | null;
    onAppointmentCreated?: (appointment: Record<string, unknown>, isReschedule?: boolean) => void;
}

interface DayCountInfo {
    total_day_count: number;
    dentist_day_count: number;
    patient_same_day_count: number;
    has_patient_same_day: boolean;
}

const UNAVAILABLE_REASON_MESSAGES: Record<string, string> = {
    branch_closed: 'This branch is closed on the selected date.',
    off_duty: 'Selected dentist is off duty on this day.',
    on_leave: 'Selected dentist is on scheduled leave on this date.',
    outside_branch_hours: 'Selected dentist has no hours overlapping this branch on this date.',
    past_date: 'Appointments cannot be scheduled on past dates.',
};

export const CreateAppointmentModal: React.FC<CreateAppointmentModalProps> = ({
    isOpen,
    onClose,
    dentists,
    patients,
    procedureSuggestions = [
        'Consultation',
        'Dental Prophylaxis',
        'Tooth Extraction',
        'Composite Restoration',
        'Root Canal Therapy',
        'Orthodontic Adjustment',
        'Follow-Up Checkup',
        'Periapical X-Ray',
    ],
    defaultDentistId,
    defaultPatientId,
    defaultDate,
    defaultSlot,
    defaultPurpose,
    lockPatient = false,
    disablePageReload = false,
    zIndexClass = 'z-[1100]',
    branchName,
    rescheduleAppointment,
    rescheduleTicketId,
    duplicateFrom,
    onAppointmentCreated,
}) => {
    const isReschedule = Boolean(rescheduleAppointment && rescheduleAppointment.id > 0);

    const page = usePage<SharedInertiaProps>();
    const currentUser = page.props.auth?.user;
    const effectiveRole = page.props.effectiveAccess?.role ?? page.props.tenant?.role ?? currentUser?.role;
    const isDoctor = effectiveRole === 'doctor';
    const activeBranchId = page.props.branch?.id ?? 0;
    const branchTimezone = page.props.branch?.timezone ?? undefined;

    const today = React.useMemo(() => {
        try {
            return new Intl.DateTimeFormat(
                'en-CA',
                branchTimezone ? { timeZone: branchTimezone } : undefined
            ).format(new Date());
        } catch {
            return new Date().toLocaleDateString('en-CA');
        }
    }, [branchTimezone]);

    const resolvedInitialDentistId = isDoctor && currentUser?.id
        ? currentUser.id
        : (defaultDentistId ?? (dentists[0]?.id ?? ''));

    const [patientId, setPatientId] = useState<number | string>(() => {
        if (defaultPatientId) {
            return defaultPatientId;
        }
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const qPid = params.get('patient_id');
            if (qPid && patients.some((p) => String(p.id) === qPid)) {
                return Number(qPid);
            }
        }
        return patients[0]?.id ?? '';
    });
    const [dentistId, setDentistId] = useState<number | string>(resolvedInitialDentistId);
    const [appointmentDay, setAppointmentDay] = useState<string>(defaultDate ?? today);
    const [schedulingType, setSchedulingType] = useState<'fixed_one_hour' | 'open_time' | 'walk_in'>('fixed_one_hour');
    const [patientSearch, setPatientSearch] = useState<string>('');
    const [remotePatients, setRemotePatients] = useState<PatientOption[] | null>(null);
    const [isSearchingPatients, setIsSearchingPatients] = useState<boolean>(false);
    const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);
    const [selectedSlot, setSelectedSlot] = useState<string>('');
    const [purpose, setPurpose] = useState<string>('');
    const [requiresConfirmation, setRequiresConfirmation] = useState<boolean>(true);
    const [notes, setNotes] = useState<string>('');
    const [dayCountInfo, setDayCountInfo] = useState<DayCountInfo | null>(null);

    const [slots, setSlots] = useState<TimeSlot[]>([]);
    const [slotUnavailableReason, setSlotUnavailableReason] = useState<string | null>(null);
    const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [conflictWarning, setConflictWarning] = useState<string | null>(null);

    const allKnownPatients = React.useMemo(() => {
        const merged = new Map<number, PatientOption>();
        for (const p of patients) {
            merged.set(p.id, p);
        }
        if (remotePatients) {
            for (const rp of remotePatients) {
                if (!merged.has(rp.id)) {
                    merged.set(rp.id, rp);
                }
            }
        }
        return Array.from(merged.values());
    }, [patients, remotePatients]);

    const filteredPatients = React.useMemo(() => {
        const selectedMatch = allKnownPatients.find((p) => p.id === Number(patientId));
        if (!patientSearch.trim()) {
            if (selectedMatch && !patients.some((p) => p.id === selectedMatch.id)) {
                return [selectedMatch, ...patients];
            }
            return patients;
        }
        const q = patientSearch.toLowerCase();
        const matches = allKnownPatients.filter(
            (p) =>
                p.name.toLowerCase().includes(q) ||
                p.chart_number.toLowerCase().includes(q)
        );
        if (selectedMatch && !matches.some((m) => m.id === selectedMatch.id)) {
            return [selectedMatch, ...matches];
        }
        return matches;
    }, [allKnownPatients, patients, patientSearch, patientId]);

    const previousFocusRef = useRef<HTMLElement | null>(null);
    const patientSelectRef = useRef<HTMLSelectElement | null>(null);
    const dateInputRef = useRef<HTMLInputElement | null>(null);

    // Sync defaults when drawer opens & manage keyboard Escape / focus return
    const lastInitializedApptRef = useRef<string | null>(null);
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!isOpen) {
            lastInitializedApptRef.current = null;
            return;
        }

        const apptKey = rescheduleAppointment
            ? `resched-${rescheduleAppointment.id}`
            : duplicateFrom
                ? `dup-${duplicateFrom.id}`
                : 'create';
        if (lastInitializedApptRef.current === apptKey) {
            return; // Already initialized for this modal session
        }
        lastInitializedApptRef.current = apptKey;

        setErrorMessage(null);
        setConflictWarning(null);
        setPatientSearch('');
        setRemotePatients(null);

        if (rescheduleAppointment) {
            setPatientId(rescheduleAppointment.patient_id);
            setDentistId(rescheduleAppointment.dentist_user_id);
            setSchedulingType(rescheduleAppointment.scheduling_type === 'open_time' ? 'open_time' : 'fixed_one_hour');
            const apptDate =
                rescheduleAppointment.appointment_day ||
                (rescheduleAppointment.scheduled_start_at
                    ? rescheduleAppointment.scheduled_start_at.substring(0, 10)
                    : defaultDate || today);
            setAppointmentDay(apptDate);
            setPurpose(rescheduleAppointment.purpose || '');
            setRequiresConfirmation(true);
            setNotes(rescheduleAppointment.notes || '');
        } else if (duplicateFrom) {
            setPatientId(duplicateFrom.patient_id);
            setDentistId(isDoctor && currentUser?.id ? currentUser.id : duplicateFrom.dentist_user_id);
            setSchedulingType(duplicateFrom.scheduling_type === 'open_time' ? 'open_time' : 'fixed_one_hour');
            setAppointmentDay(defaultDate || today);
            setPurpose(duplicateFrom.purpose || '');
            setRequiresConfirmation(true);
            setNotes(duplicateFrom.notes || '');
        } else {
            if (isDoctor && currentUser?.id) {
                setDentistId(currentUser.id);
            } else if (defaultDentistId) {
                setDentistId(defaultDentistId);
            }
            if (defaultDate) setAppointmentDay(defaultDate);
            if (defaultPatientId) {
                setPatientId(defaultPatientId);
            } else if (patients.length > 0 && !patientId && patients[0]) {
                setPatientId(patients[0].id);
            }
            setSchedulingType('fixed_one_hour');
            setPurpose(defaultPurpose || '');
            setRequiresConfirmation(true);
            setNotes('');
        }
    }, [isOpen, defaultDentistId, defaultPatientId, defaultDate, defaultPurpose, patients, patientId, rescheduleAppointment, duplicateFrom, isDoctor, currentUser?.id, today]);

    useEffect(() => {
        if (!isOpen) {
            return;
        }

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        const focusTimer = window.setTimeout(() => {
            if (isReschedule) {
                dateInputRef.current?.focus();
            } else {
                patientSelectRef.current?.focus();
            }
        }, 10);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onCloseRef.current();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown);
            if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
                previousFocusRef.current.focus();
            }
        };
    }, [isOpen, isReschedule]);

    // Debounced async patient search against /app/calendar/patients?q=...
    useEffect(() => {
        if (!isOpen || isReschedule) return;
        const trimmed = patientSearch.trim();
        if (!trimmed) {
            setRemotePatients(null);
            setIsSearchingPatients(false);
            return;
        }

        let isMounted = true;
        setIsSearchingPatients(true);

        const timer = window.setTimeout(() => {
            fetch(`/app/calendar/patients?q=${encodeURIComponent(trimmed)}`, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            })
                .then(async (res) => {
                    if (!res) return null;
                    const parsed = await safeJson<{ success?: boolean; patients?: PatientOption[] }>(res);
                    return parsed.ok ? parsed.data : null;
                })
                .then((json) => {
                    if (!isMounted) return;
                    setIsSearchingPatients(false);
                    if (json && json.success && Array.isArray(json.patients)) {
                        setRemotePatients(json.patients);
                    }
                })
                .catch(() => {
                    if (isMounted) setIsSearchingPatients(false);
                });
        }, 220);

        return () => {
            isMounted = false;
            window.clearTimeout(timer);
        };
    }, [isOpen, isReschedule, patientSearch]);

    // Fetch live day booking count and same-day patient duplicate warning
    useEffect(() => {
        if (!isOpen || !appointmentDay || schedulingType === 'walk_in') {
            setDayCountInfo(null);
            return;
        }

        let isMounted = true;
        const params = new URLSearchParams({
            date: appointmentDay,
            dentist_user_id: String(dentistId || 0),
            patient_id: String(patientId || 0),
        });
        if (rescheduleAppointment?.id) {
            params.set('exclude_appointment_id', String(rescheduleAppointment.id));
        }

        fetch(`/app/calendar/day-count?${params.toString()}`, {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
        })
            .then(async (res) => {
                if (!res) return null;
                const parsed = await safeJson<{ success?: boolean } & Partial<DayCountInfo>>(res);
                return parsed.ok ? parsed.data : null;
            })
            .then((json) => {
                if (!isMounted) return;
                if (json && json.success && typeof json.total_day_count === 'number') {
                    setDayCountInfo({
                        total_day_count: json.total_day_count,
                        dentist_day_count: typeof json.dentist_day_count === 'number' ? json.dentist_day_count : json.total_day_count,
                        patient_same_day_count: typeof json.patient_same_day_count === 'number' ? json.patient_same_day_count : 0,
                        has_patient_same_day: Boolean(json.has_patient_same_day),
                    });
                }
            })
            .catch(() => {
                // Non-blocking UI badge
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen, appointmentDay, dentistId, patientId, schedulingType, rescheduleAppointment?.id]);

    // Fetch available slots whenever branch, dentist, date, or scheduling type changes
    useEffect(() => {
        if (!isOpen || !dentistId || !appointmentDay || schedulingType !== 'fixed_one_hour') {
            return;
        }

        let isMounted = true;
        setIsLoadingSlots(true);
        setSlots([]);
        setSelectedSlot('');
        setSlotUnavailableReason(null);
        setErrorMessage(null);

        const excludeParam = rescheduleAppointment?.id
            ? `&exclude_appointment_id=${encodeURIComponent(String(rescheduleAppointment.id))}`
            : '';

        fetch(
            `/app/calendar/slots?dentist_user_id=${dentistId}&appointment_day=${appointmentDay}${excludeParam}`,
            {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            }
        )
            .then(async (res) => {
                const parsed = await safeJson<Record<string, unknown>>(res);
                return {
                    status: parsed.status,
                    isOk: parsed.ok,
                    json: parsed.data ?? {},
                };
            })
            .then(({ status, isOk, json }) => {
                if (!isMounted) return;
                setIsLoadingSlots(false);

                if (!isOk) {
                    setSlots([]);
                    setSlotUnavailableReason(null);
                    if (status === 401 || status === 419) {
                        setErrorMessage('Your session has expired. Please refresh and sign in again.');
                    } else if (status === 403) {
                        setErrorMessage('You are not authorized to query practitioner availability for this branch.');
                    } else {
                        setErrorMessage(
                            typeof json.message === 'string' && json.message
                                ? json.message
                                : 'Unable to load practitioner availability. Please try again.'
                        );
                    }
                    return;
                }

                const dataObj = json.data as { slots?: TimeSlot[]; reason?: string | null } | undefined;
                if (json.success && Array.isArray(dataObj?.slots)) {
                    const loadedSlots = dataObj.slots;
                    setSlots(loadedSlots);
                    setSlotUnavailableReason(dataObj?.reason ?? null);

                    const currentReschedSlot = rescheduleAppointment?.scheduled_start_at
                        ? rescheduleAppointment.scheduled_start_at.slice(11, 19)
                        : '';
                    const targetSlot = currentReschedSlot || defaultSlot || '';

                    if (targetSlot) {
                        const normalizedTarget = targetSlot.length === 5 ? `${targetSlot}:00` : targetSlot;
                        const matchingDefault = loadedSlots.find(
                            (s: TimeSlot) =>
                                s.available && (s.time === normalizedTarget || s.time.startsWith(targetSlot))
                        );
                        if (matchingDefault) {
                            setSelectedSlot(matchingDefault.time);
                            return;
                        }
                    }

                    // Fallback: select first available slot
                    const firstAvail = loadedSlots.find((s: TimeSlot) => s.available);
                    if (firstAvail) {
                        setSelectedSlot(firstAvail.time);
                    }
                } else {
                    setSlots([]);
                    setSlotUnavailableReason(null);
                    if (typeof json.message === 'string' && json.message) {
                        setConflictWarning(json.message);
                    }
                }
            })
            .catch(() => {
                if (isMounted) {
                    setIsLoadingSlots(false);
                    setSlots([]);
                    setSlotUnavailableReason(null);
                    setErrorMessage('Unable to load practitioner availability. Please check your network connection.');
                }
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen, dentistId, appointmentDay, schedulingType, defaultSlot, rescheduleAppointment, activeBranchId]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        setErrorMessage(null);
        setConflictWarning(null);

        if (!patientId) {
            setErrorMessage('Please select a patient.');
            return;
        }

        if (schedulingType === 'walk_in') {
            setIsSubmitting(true);
            const csrfToken = getCsrfToken();
            const idempotencyKey =
                typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `wi-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

            try {
                const response = await fetch('/app/walk-ins', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-CSRF-TOKEN': csrfToken,
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    body: JSON.stringify({
                        patient_id: Number(patientId),
                        preferred_dentist_user_id: dentistId ? Number(dentistId) : null,
                        notes: notes || null,
                        idempotency_key: idempotencyKey,
                    }),
                });

                const parsed = await safeJson<Record<string, unknown>>(response);
                const data = parsed.data ?? {};

                if (!parsed.ok) {
                    setIsSubmitting(false);
                    if (parsed.status === 409) {
                        setConflictWarning(
                            typeof data.message === 'string' && data.message
                                ? data.message
                                : 'Patient already recorded as arrived today.'
                        );
                    } else if (parsed.status === 401 || parsed.status === 419) {
                        setErrorMessage('Your session has expired. Please refresh and sign in again.');
                    } else if (parsed.status === 403) {
                        setErrorMessage('You are not authorized to record walk-in intake for this branch.');
                    } else {
                        setErrorMessage(
                            (typeof data.message === 'string' && data.message) ||
                            parsed.errorMessage ||
                            'Failed to record walk-in arrival.'
                        );
                    }
                    return;
                }

                setIsSubmitting(false);
                onClose();
                router.reload();
                return;
            } catch (err: unknown) {
                setIsSubmitting(false);
                setErrorMessage(extractAxiosError(err, 'Network error recording walk-in.'));
                return;
            }
        }

        if (!dentistId) {
            setErrorMessage('Please select an assigned dentist.');
            return;
        }
        if (!appointmentDay) {
            setErrorMessage('Please select an appointment date.');
            return;
        }
        if (schedulingType === 'fixed_one_hour') {
            const matchedSlot = slots.find((s) => s.time === selectedSlot && s.available);
            if (!selectedSlot || !matchedSlot) {
                setErrorMessage(
                    (slotUnavailableReason && UNAVAILABLE_REASON_MESSAGES[slotUnavailableReason]) ||
                    'Please choose an available appointment time slot.'
                );
                return;
            }
        }

        setIsSubmitting(true);

        const csrfToken = getCsrfToken();

        const endpoint =
            isReschedule && rescheduleAppointment
                ? `/app/appointments/${rescheduleAppointment.id}/reschedule`
                : '/app/appointments';
        const method = isReschedule ? 'PATCH' : 'POST';

        const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

        try {
            const response = await fetch(endpoint, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                    ...(isReschedule ? { 'Idempotency-Key': idempotencyKey } : {}),
                },
                body: JSON.stringify({
                    patient_id: Number(patientId),
                    dentist_user_id: Number(dentistId),
                    appointment_day: appointmentDay,
                    scheduling_type: schedulingType,
                    selected_slot: schedulingType === 'fixed_one_hour' ? selectedSlot : null,
                    purpose: purpose.trim() || null,
                    notes: notes || null,
                    requires_confirmation: !isReschedule ? requiresConfirmation : undefined,
                    status: !isReschedule && rescheduleTicketId ? 'needs_reschedule' : undefined,
                    reschedule_ticket_id: !isReschedule && rescheduleTicketId ? rescheduleTicketId : undefined,
                    expected_revision: isReschedule ? (rescheduleAppointment?.revision || 1) : undefined,
                }),
            });

            const parsed = await safeJson<Record<string, unknown>>(response);
            const data = parsed.data ?? {};

            if (!parsed.ok) {
                setIsSubmitting(false);
                if (parsed.status === 409) {
                    setConflictWarning(
                        typeof data.message === 'string' && data.message
                            ? data.message
                            : 'Scheduling conflict: slot is already booked.'
                    );
                } else if (parsed.status === 401 || parsed.status === 419) {
                    setErrorMessage('Your session has expired. Please refresh and sign in again.');
                } else if (parsed.status === 403) {
                    setErrorMessage('You are not authorized to schedule appointments for this branch.');
                } else {
                    const errorsMap = data.errors as Record<string, string[]> | undefined;
                    const firstValidationError = errorsMap
                        ? Object.values(errorsMap).flat()[0]
                        : undefined;
                    setErrorMessage(
                        firstValidationError ||
                        (typeof data.message === 'string' && data.message) ||
                        parsed.errorMessage ||
                        'Failed to schedule appointment.'
                    );
                }
                return;
            }

            setIsSubmitting(false);
            if (onAppointmentCreated) {
                const selectedPatientObj = allKnownPatients.find((p) => p.id === Number(patientId));
                const selectedDentistObj = dentists.find((d) => d.id === Number(dentistId));
                const selectedSlotObj = slots.find((s) => s.time === selectedSlot);
                const serverAppt = (data.appointment as Record<string, unknown>) || {};

                onAppointmentCreated(
                    {
                        ...serverAppt,
                        patient_name:
                            serverAppt.patient_name ||
                            rescheduleAppointment?.patient_name ||
                            selectedPatientObj?.name ||
                            'Patient',
                        dentist_name:
                            serverAppt.dentist_name ||
                            rescheduleAppointment?.dentist_name ||
                            selectedDentistObj?.name ||
                            'Assigned Dentist',
                        purpose:
                            serverAppt.purpose ??
                            (purpose.trim() || null),
                        appointment_day: serverAppt.appointment_day || appointmentDay,
                        time_label:
                            serverAppt.time_label ||
                            (schedulingType === 'open_time'
                                ? 'Open'
                                : (selectedSlotObj ? selectedSlotObj.label.split(' - ')[0] : selectedSlot)),
                    },
                    isReschedule
                );
            }
            onClose();
            if (!disablePageReload) {
                router.reload({ only: ['appointments'] });
            }
        } catch (err: unknown) {
            setIsSubmitting(false);
            setErrorMessage(extractAxiosError(err, 'Network error occurred while scheduling appointment.'));
        }
    };

    const selectedPatientDisplay =
        rescheduleAppointment?.patient_name ||
        allKnownPatients.find((p) => p.id === Number(patientId))?.name ||
        '—';
    const selectedDentistDisplay =
        rescheduleAppointment?.dentist_name ||
        dentists.find((d) => d.id === Number(dentistId))?.name ||
        '—';

    return (
        <div
            className={`fixed inset-0 ${zIndexClass} flex items-end justify-center sm:items-stretch sm:justify-end bg-slate-900/50 backdrop-blur-[2px] transition-opacity`}
            id="staffCreateAppointmentModal"
            data-testid="appointment-editor-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staffCreateAppointmentLabel"
            onClick={onClose}
        >
            {/* Right-Hand Slide-Over / Mobile Bottom Sheet Drawer (Mobile: max-h-[92dvh], Desktop: 760px slide-over) */}
            <div
                className="relative flex w-full max-w-full flex-col overflow-hidden bg-white shadow-[-10px_0_40px_rgba(15,23,42,0.18)] max-h-[92dvh] rounded-t-3xl border-t border-[#e5e5ea] sm:rounded-none sm:border-t-0 sm:border-l sm:h-dvh sm:max-h-none md:w-[760px] md:max-w-[92vw]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Mobile Drag Handle Indicator */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden cursor-grab active:cursor-grabbing bg-white rounded-t-3xl">
                    <div className="h-1.5 w-12 rounded-full bg-slate-300" aria-hidden="true" />
                </div>

                {/* Drawer Header (Legacy V1 ~52px compact clinical header) */}
                <div className="flex shrink-0 items-center justify-between border-b border-[#e5e5ea] bg-white px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <span className="hidden sm:flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#f2f2f7] text-[#122a50]">
                            <i
                                className={`bi ${isReschedule ? 'bi-calendar-range' : 'bi-calendar-event'} text-base`}
                                aria-hidden="true"
                            />
                        </span>
                        <div className="min-w-0">
                            <h3
                                className="truncate text-sm font-bold tracking-[-0.01em] text-[#1c1c1e] sm:text-base"
                                id="staffCreateAppointmentLabel"
                            >
                                {isReschedule ? 'Reschedule Appointment' : 'Create Appointment'}
                            </h3>
                            {branchName && (
                                <p className="truncate text-xs font-medium text-slate-500">{branchName}</p>
                            )}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#f2f2f7] text-[#8e8e93] transition-colors hover:bg-slate-200 hover:text-slate-800"
                        aria-label="Close"
                    >
                        <i className="bi bi-x-lg text-xs" aria-hidden="true" />
                    </button>
                </div>

                {/* Drawer Body (Legacy V1 2-Column Clinical SaaS Editor Layout) */}
                <form
                    id="staffCreateAppointmentForm"
                    onSubmit={handleSubmit}
                    className="min-h-0 flex-1 space-y-3.5 overflow-y-auto bg-white p-4 sm:p-5"
                >
                    {/* Reschedule Context Notice */}
                    {isReschedule && (
                        <div
                            data-testid="reschedule-mode-banner"
                            className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs font-semibold text-amber-900"
                        >
                            <div className="flex items-center gap-2">
                                <i className="bi bi-lock-fill text-amber-600" aria-hidden="true" />
                                <span>
                                    Rescheduling existing visit for <strong>{selectedPatientDisplay}</strong>. Select a new date and available slot.
                                </span>
                            </div>
                            <span className="shrink-0 rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                                Locked during Reschedule
                            </span>
                        </div>
                    )}

                    {/* Error Banner */}
                    {errorMessage && (
                        <div
                            id="staffCreateAppointmentModalError"
                            data-testid="staffCreateAppointmentModalError"
                            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 sm:text-sm"
                            role="alert"
                        >
                            <i className="bi bi-exclamation-triangle-fill mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    {/* Conflict Warning Banner (409) */}
                    {conflictWarning && (
                        <div
                            id="staffCreateAppointmentConflictWarning"
                            data-testid="staffCreateAppointmentConflictWarning"
                            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 sm:text-sm"
                            role="alert"
                        >
                            <i className="bi bi-exclamation-circle-fill mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                <span className="block font-semibold">Scheduling Conflict Detected</span>
                                <span>{conflictWarning}</span>
                            </div>
                        </div>
                    )}

                    {/* Live Same-Day Patient Duplicate Notice */}
                    {!isReschedule && schedulingType !== 'walk_in' && dayCountInfo?.has_patient_same_day && (
                        <div
                            data-testid="sameDayPatientWarning"
                            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-900"
                            role="status"
                        >
                            <i className="bi bi-exclamation-diamond-fill mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                            <span>
                                This patient already has <strong>{dayCountInfo.patient_same_day_count}</strong> active appointment on {appointmentDay} in this branch.
                            </span>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 sm:gap-5">
                        {/* LEFT COLUMN: Patient Details, Visit Info, Clinical Notes */}
                        <div className="flex min-w-0 flex-col gap-3">
                            {/* PATIENT DETAILS */}
                            <div>
                                <div className="mb-1 flex items-center justify-between pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    <span>Patient Details</span>
                                    {isReschedule && (
                                        <span className="text-[10px] font-semibold normal-case text-amber-700">
                                            <i className="bi bi-lock-fill mr-0.5" aria-hidden="true" /> Locked
                                        </span>
                                    )}
                                </div>
                                <div className="rounded-[10px] border border-[#e5e5ea] bg-white p-2.5">
                                    <label
                                        htmlFor="staffCreateAppointmentPatientId"
                                        className="mb-1 block text-xs font-semibold text-[#1c1c1e]"
                                    >
                                        Patient <span className="text-red-600">*</span>
                                    </label>
                                    {!isReschedule && !lockPatient && (
                                        <div className="relative mb-1.5">
                                            <input
                                                type="text"
                                                placeholder="Search Assigned Patient..."
                                                aria-label="Search Assigned Patient"
                                                value={patientSearch}
                                                onFocus={() => setIsSearchFocused(true)}
                                                onBlur={() => setTimeout(() => setIsSearchFocused(false), 250)}
                                                onChange={(e) => {
                                                    setPatientSearch(e.target.value);
                                                    setIsSearchFocused(true);
                                                }}
                                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 pr-14 text-xs text-[#1c1c1e] placeholder-slate-400 focus:border-[#122a50] focus:outline-none"
                                                data-testid="patient-quick-filter-input"
                                            />
                                            {isSearchingPatients && (
                                                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-medium text-slate-400">
                                                    Searching...
                                                </span>
                                            )}
                                            {/* Live Search Autocomplete Popover */}
                                            {isSearchFocused && patientSearch.trim().length > 0 && (
                                                <div
                                                    className="absolute left-0 top-full z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
                                                    onMouseDown={(e) => e.preventDefault()}
                                                >
                                                    {filteredPatients.length === 0 ? (
                                                        <div className="px-3 py-2 text-xs text-slate-500">
                                                            {isSearchingPatients ? 'Searching patients...' : 'No matching patients found.'}
                                                        </div>
                                                    ) : (
                                                        filteredPatients.slice(0, 10).map((p) => (
                                                            <button
                                                                key={p.id}
                                                                type="button"
                                                                onClick={() => {
                                                                    setPatientId(p.id);
                                                                    setPatientSearch('');
                                                                    setIsSearchFocused(false);
                                                                }}
                                                                className={`flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs transition hover:bg-blue-50 ${Number(patientId) === p.id ? 'bg-blue-50/70 font-bold text-blue-900' : 'text-slate-800'
                                                                    }`}
                                                            >
                                                                <span className="truncate font-medium">{p.name}</span>
                                                                <span className="shrink-0 font-mono text-[11px] text-slate-400">
                                                                    {p.chart_number}
                                                                </span>
                                                            </button>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    <CustomSelect
                                        selectRef={patientSelectRef}
                                        id="staffCreateAppointmentPatientId"
                                        name="patient_id"
                                        value={String(patientId)}
                                        onChange={(val) => setPatientId(val)}
                                        disabled={isReschedule || lockPatient}
                                        required
                                        searchable={!lockPatient}
                                        searchPlaceholder="Filter patients by name or chart..."
                                        ariaLabel="Patient"
                                        sheetTitle="Select Patient"
                                        placeholder="Select a registered patient..."
                                        triggerClassName="bg-[#f8fafc] border-slate-200 rounded-lg"
                                        options={[
                                            { value: '', label: 'Select a registered patient...' },
                                            ...filteredPatients.map((p) => ({
                                                value: String(p.id),
                                                label: `${p.name} (${p.chart_number})`,
                                                badge: p.chart_number,
                                                badgeTone: 'slate' as const,
                                            })),
                                        ]}
                                    />
                                    {!isReschedule && !lockPatient && (
                                        <div className="mt-1.5 flex items-center justify-between text-[11px]">
                                            <span className="text-slate-500">Unregistered patient?</span>
                                            <a
                                                href="/app/patients?action=register"
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="flex items-center gap-1 font-semibold text-[#122a50] hover:underline"
                                                data-testid="register-new-patient-link"
                                            >
                                                <span>+ Register New Patient</span>
                                                <i className="bi bi-box-arrow-up-right text-[10px]" aria-hidden="true" />
                                            </a>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* VISIT INFO */}
                            <div>
                                <div className="mb-1 flex items-center justify-between pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    <span>Visit Info</span>
                                    {isReschedule && (
                                        <span className="text-[10px] font-semibold normal-case text-amber-700">
                                            <i className="bi bi-lock-fill mr-0.5" aria-hidden="true" /> Locked
                                        </span>
                                    )}
                                </div>
                                <div className="rounded-[10px] border border-[#e5e5ea] bg-white p-2.5">
                                    <div className="flex items-center justify-between mb-1">
                                        <label
                                            htmlFor="staffCreateAppointmentDoctorId"
                                            className="block text-xs font-semibold text-[#1c1c1e]"
                                        >
                                            {schedulingType === 'walk_in' ? 'Preferred Dentist (Optional)' : 'Assigned Dentist'} {schedulingType !== 'walk_in' && <span className="text-red-600">*</span>}
                                        </label>
                                        {isDoctor && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                                <svg className="w-2.5 h-2.5 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                                                    <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                                                </svg>
                                                Locked to Self
                                            </span>
                                        )}
                                    </div>
                                    <CustomSelect
                                        id="staffCreateAppointmentDoctorId"
                                        name="doctor_id"
                                        value={String(dentistId)}
                                        onChange={(val) => setDentistId(val)}
                                        disabled={isReschedule || isDoctor}
                                        required={schedulingType !== 'walk_in'}
                                        searchable={dentists.length >= 6}
                                        ariaLabel={schedulingType === 'walk_in' ? 'Preferred Dentist' : 'Assigned Dentist'}
                                        sheetTitle={schedulingType === 'walk_in' ? 'Preferred Dentist' : 'Assigned Dentist'}
                                        placeholder={
                                            schedulingType === 'walk_in'
                                                ? 'Any available dentist / Unassigned'
                                                : 'Select a verified dentist...'
                                        }
                                        triggerClassName="bg-[#f8fafc] border-slate-200 rounded-lg"
                                        options={[
                                            {
                                                value: '',
                                                label:
                                                    schedulingType === 'walk_in'
                                                        ? 'Any available dentist / Unassigned'
                                                        : 'Select a verified dentist...',
                                            },
                                            ...dentists.map((d) => ({
                                                value: String(d.id),
                                                label: `${d.name} — ${d.specialization}`,
                                            })),
                                        ]}
                                    />
                                    {isDoctor && (
                                        <p className="mt-1 text-[11px] text-slate-500">
                                            Per clinic manual (p. 28), doctor bookings are assigned to the authenticated dentist.
                                        </p>
                                    )}

                                    {/* Purpose of Visit */}
                                    {schedulingType !== 'walk_in' && (
                                        <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                                            <label
                                                htmlFor="staffCreateAppointmentPurpose"
                                                className="mb-1 block text-xs font-semibold text-[#1c1c1e]"
                                            >
                                                Purpose of Visit
                                            </label>
                                            <input
                                                id="staffCreateAppointmentPurpose"
                                                name="purpose"
                                                type="text"
                                                list="calendarProcedureSuggestions"
                                                data-testid="appointment-purpose-input"
                                                value={purpose}
                                                onChange={(e) => setPurpose(e.target.value)}
                                                maxLength={255}
                                                placeholder="e.g., Consultation, Dental Prophylaxis, Extraction..."
                                                className="min-h-[44px] sm:min-h-9 w-full rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-2 text-base sm:text-sm font-medium text-[#1c1c1e] placeholder-slate-400 focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                            />
                                            <datalist id="calendarProcedureSuggestions">
                                                {procedureSuggestions.map((suggestion) => (
                                                    <option key={suggestion} value={suggestion} />
                                                ))}
                                            </datalist>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* CLINICAL NOTES */}
                            <div className="flex flex-col">
                                <div className="mb-1 pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    Clinical Notes
                                </div>
                                <div className="rounded-[10px] border border-[#e5e5ea] bg-white p-2.5">
                                    <label
                                        htmlFor="staffCreateAppointmentNotes"
                                        className="sr-only"
                                    >
                                        Clinical / Intake Notes (Optional)
                                    </label>
                                    <textarea
                                        id="staffCreateAppointmentNotes"
                                        name="notes"
                                        rows={3}
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Add scheduling notes, treatment reminders, special instructions..."
                                        className="w-full min-h-[84px] md:min-h-[120px] resize-y rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-2 text-base sm:text-sm text-[#1c1c1e] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* RIGHT COLUMN: Schedule + Live Appointment Preview */}
                        <div className="flex min-w-0 flex-col gap-3">
                            {/* APPOINTMENT PREVIEW */}
                            <div className="order-2 md:order-1">
                                <div className="mb-1 pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    Appointment Preview
                                </div>
                                <div
                                    data-testid="appointment-live-preview"
                                    className="divide-y divide-[#edf2f7] rounded-[10px] border border-[#e2e8f0] bg-[#f8fafd] text-[12.5px]"
                                >
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="font-medium text-slate-500">Patient</span>
                                        <span className="truncate text-right font-semibold text-slate-900">
                                            {selectedPatientDisplay}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="font-medium text-slate-500">Doctor</span>
                                        <span className="truncate text-right font-semibold text-slate-900">
                                            {selectedDentistDisplay}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="font-medium text-slate-500">Date</span>
                                        <span className="text-right font-semibold text-slate-900">
                                            {schedulingType === 'walk_in' ? `${today} (Today)` : (appointmentDay || '—')}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="font-medium text-slate-500">Time</span>
                                        <span className="text-right font-semibold text-slate-900">
                                            {schedulingType === 'walk_in'
                                                ? 'Physical Arrival Intake'
                                                : schedulingType === 'open_time'
                                                    ? 'Open Schedule'
                                                    : (slots.find((s) => s.time === selectedSlot)?.label ?? (selectedSlot || '—'))}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="font-medium text-slate-500">Purpose</span>
                                        <span className="truncate text-right font-semibold text-slate-900">
                                            {purpose.trim() || '—'}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="font-medium text-slate-500">Status</span>
                                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${(!isReschedule && schedulingType !== 'walk_in' && !requiresConfirmation)
                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                            : 'border-amber-200 bg-amber-50 text-amber-800'
                                            }`}>
                                            {isReschedule
                                                ? 'Rescheduled'
                                                : schedulingType === 'walk_in'
                                                    ? 'Pending Intake'
                                                    : requiresConfirmation
                                                        ? 'Pending Confirmation'
                                                        : 'Confirmed'}
                                        </span>
                                    </div>
                                    {dayCountInfo && schedulingType !== 'walk_in' && (
                                        <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                                            <span className="font-medium text-slate-500">Day Volume</span>
                                            <span
                                                data-testid="dayBookedCountBadge"
                                                className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#122a50]"
                                            >
                                                {dayCountInfo.dentist_day_count} doctor • {dayCountInfo.total_day_count} branch total
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* SCHEDULE */}
                            <div className="order-1 md:order-2">
                                <div className="mb-1 pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    Schedule
                                </div>
                                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                                    {/* Segmented Control */}
                                    <div className="bg-slate-50/70 p-2">
                                        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/80 p-1">
                                            <label
                                                data-testid="schedulingTypeFixed"
                                                className={[
                                                    'flex min-h-[36px] cursor-pointer items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-all',
                                                    schedulingType === 'fixed_one_hour'
                                                        ? 'bg-white text-[#122a50] shadow-xs'
                                                        : 'text-slate-600 hover:text-slate-900',
                                                ].join(' ')}
                                            >
                                                <input
                                                    type="radio"
                                                    name="staff_scheduling_type"
                                                    id="staffTypeFixed"
                                                    value="fixed_one_hour"
                                                    checked={schedulingType === 'fixed_one_hour'}
                                                    onChange={() => setSchedulingType('fixed_one_hour')}
                                                    className="sr-only"
                                                />
                                                <i className="bi bi-clock text-[11px]" aria-hidden="true" />
                                                <span>Fixed Slot</span>
                                            </label>
                                            <label
                                                data-testid="schedulingTypeOpenTime"
                                                className={[
                                                    'flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 text-xs font-semibold transition-all',
                                                    schedulingType === 'open_time'
                                                        ? 'bg-white text-[#1c1c1e] shadow-2xs'
                                                        : 'text-[#636366]',
                                                ].join(' ')}
                                            >
                                                <input
                                                    type="radio"
                                                    name="staff_scheduling_type"
                                                    id="staffTypeOpen"
                                                    value="open_time"
                                                    checked={schedulingType === 'open_time'}
                                                    onChange={() => setSchedulingType('open_time')}
                                                    className="sr-only"
                                                />
                                                <i className="bi bi-calendar-event text-[11px]" aria-hidden="true" />
                                                <span>Open Time</span>
                                            </label>
                                            {!isReschedule && (
                                                <label
                                                    data-testid="schedulingTypeWalkIn"
                                                    className={[
                                                        'flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 text-xs font-semibold transition-all',
                                                        schedulingType === 'walk_in'
                                                            ? 'bg-white text-[#1c1c1e] shadow-2xs'
                                                            : 'text-[#636366]',
                                                    ].join(' ')}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="staff_scheduling_type"
                                                        id="staffTypeWalkIn"
                                                        value="walk_in"
                                                        checked={schedulingType === 'walk_in'}
                                                        onChange={() => setSchedulingType('walk_in')}
                                                        className="sr-only"
                                                    />
                                                    <i className="bi bi-person-walking text-[11px]" aria-hidden="true" />
                                                    <span>Walk-In</span>
                                                </label>
                                            )}
                                        </div>
                                    </div>

                                    {/* Appointment Date Row */}
                                    <div className="p-2.5">
                                        <label
                                            htmlFor="staffCreateAppointmentDate"
                                            className="mb-1 block text-xs font-semibold text-[#1c1c1e]"
                                        >
                                            {schedulingType === 'walk_in' ? 'Arrival Date' : 'Appointment Date'} <span className="text-red-600">*</span>
                                        </label>
                                        {schedulingType === 'walk_in' ? (
                                            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5 text-sm font-semibold text-[#122a50]">
                                                <span>{today} (Today)</span>
                                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                                                    Live Intake
                                                </span>
                                            </div>
                                        ) : (
                                            <input
                                                ref={dateInputRef}
                                                type="date"
                                                id="staffCreateAppointmentDate"
                                                name="appointment_day"
                                                min={today}
                                                value={appointmentDay}
                                                onChange={(e) => setAppointmentDay(e.target.value)}
                                                required
                                                className="min-h-[44px] sm:min-h-9 w-full rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-2 text-base sm:text-sm font-semibold text-[#122a50] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                            />
                                        )}
                                    </div>

                                    {/* Time Slot Row */}
                                    <div className="p-3" id="staffCreateApptTimeContainer">
                                        {schedulingType === 'walk_in' ? (
                                            <div className="flex items-start gap-2.5 rounded-lg border border-blue-200/80 bg-blue-50/70 p-2.5 text-xs text-blue-950">
                                                <i className="bi bi-box-arrow-in-right mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
                                                <div>
                                                    <span className="block text-[12.5px] font-semibold text-[#122a50]">Front-Desk Walk-In Intake</span>
                                                    <span className="text-slate-600 leading-relaxed">
                                                        Records patient arrival at reception. The patient will appear in the reception intake list with verified arrival timestamp.
                                                    </span>
                                                </div>
                                            </div>
                                        ) : schedulingType === 'open_time' ? (
                                            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200/80 bg-amber-50/70 p-2.5 text-xs text-amber-950">
                                                <i className="bi bi-info-circle-fill mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                                                <div>
                                                    <span className="block text-[12.5px] font-semibold text-amber-950">Open-Time Visit</span>
                                                    <span className="text-slate-600 leading-relaxed">
                                                        Patient expected on this date without a reserved hourly slot. Displayed in the calendar Open-Time lane.
                                                    </span>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <label
                                                    htmlFor="staffCreateAppointmentTime"
                                                    className="mb-1.5 block text-xs font-semibold text-[#1c1c1e]"
                                                >
                                                    Appointment Time Slot <span className="text-red-600">*</span>
                                                    {isLoadingSlots && (
                                                        <span className="ml-2 text-xs font-normal text-slate-500">
                                                            Loading slots...
                                                        </span>
                                                    )}
                                                </label>
                                                <CustomSelect
                                                    id="staffCreateAppointmentTime"
                                                    name="selected_slot"
                                                    value={selectedSlot}
                                                    onChange={(val) => setSelectedSlot(val)}
                                                    disabled={isLoadingSlots || slots.length === 0}
                                                    required={schedulingType === 'fixed_one_hour'}
                                                    searchable={slots.length >= 10}
                                                    ariaLabel="Appointment Time Slot"
                                                    sheetTitle="Select Appointment Time Slot"
                                                    placeholder={
                                                        slots.length === 0
                                                            ? isLoadingSlots
                                                                ? 'Checking availability...'
                                                                : 'No slots available for date/doctor'
                                                            : 'Choose an available time slot...'
                                                    }
                                                    triggerClassName="bg-[#f8fafc] border-slate-200 rounded-lg"
                                                    options={[
                                                        {
                                                            value: '',
                                                            label:
                                                                slots.length === 0
                                                                    ? isLoadingSlots
                                                                        ? 'Checking availability...'
                                                                        : 'No slots available for date/doctor'
                                                                    : 'Choose an available time slot...',
                                                        },
                                                        ...slots.map((s) => ({
                                                            value: s.time,
                                                            label: `${s.label} ${!s.available ? '(Booked / Unavailable)' : ''}`.trim(),
                                                            disabled: !s.available,
                                                            badge: s.available ? 'Available' : 'Booked',
                                                            badgeTone: (s.available ? 'emerald' : 'slate') as 'emerald' | 'slate',
                                                            description: !s.available && s.conflict_reason ? s.conflict_reason : undefined,
                                                        })),
                                                    ]}
                                                />
                                                {!isLoadingSlots && slots.length === 0 && slotUnavailableReason && (
                                                    <p
                                                        data-testid="slotUnavailableReasonMessage"
                                                        className="mt-1.5 text-xs font-medium text-amber-800"
                                                    >
                                                        {UNAVAILABLE_REASON_MESSAGES[slotUnavailableReason] ??
                                                            'No available time slots for this branch and doctor on the selected date.'}
                                                    </p>
                                                )}
                                            </>
                                        )}
                                    </div>

                                    {/* Optional Patient Confirmation Toggle */}
                                    {!isReschedule && schedulingType !== 'walk_in' && (
                                        <div className="bg-[#f8fafc] px-3 py-2">
                                            <label
                                                htmlFor="staffCreateRequiresConfirmation"
                                                className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
                                            >
                                                <input
                                                    id="staffCreateRequiresConfirmation"
                                                    data-testid="requires-confirmation-toggle"
                                                    type="checkbox"
                                                    checked={requiresConfirmation}
                                                    onChange={(e) => setRequiresConfirmation(e.target.checked)}
                                                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#122a50] focus:ring-[#122a50]"
                                                />
                                                <span>Require patient email confirmation link</span>
                                            </label>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </form>

                {/* Drawer Footer (Sticky with safe-area padding and >= 44px buttons on mobile) */}
                <div className="sticky bottom-0 z-10 flex shrink-0 items-center justify-end gap-2 border-t border-[#e5e5ea] bg-white px-4 py-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3 sm:gap-3 sm:px-6 sm:py-3">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={onClose}
                        disabled={isSubmitting}
                        className="min-h-[44px] sm:min-h-9 px-4 text-xs font-bold"
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        id="staffCreateAppointmentSubmitBtn"
                        data-testid="btnSaveAppointment"
                        onClick={handleSubmit}
                        isLoading={isSubmitting}
                        disabled={
                            isSubmitting ||
                            (schedulingType === 'fixed_one_hour' &&
                                !isLoadingSlots &&
                                slots.length === 0 &&
                                Boolean(slotUnavailableReason))
                        }
                        className="min-h-[44px] sm:min-h-9 bg-[#122a50] px-4 text-white hover:bg-[#354a78] sm:px-5 text-xs font-bold"
                    >
                        {isReschedule
                            ? 'Save Appointment'
                            : schedulingType === 'walk_in'
                                ? 'Record Walk-In Arrival'
                                : 'Save Appointment'}
                    </Button>
                </div>
            </div>
        </div>
    );
};
