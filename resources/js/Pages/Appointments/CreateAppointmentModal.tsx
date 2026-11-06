import React, { useEffect, useRef, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import { Button } from '@/Components/ui/Button';
import { CalendarEventProps } from '@/Pages/Appointments/Components/AppointmentEvent';
import type { SharedInertiaProps } from '@/types/inertia';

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
    defaultDentistId?: number;
    defaultDate?: string;
    defaultSlot?: string;
    branchName?: string;
    rescheduleAppointment?: CalendarEventProps | null;
    onAppointmentCreated?: (appointment: Record<string, unknown>, isReschedule?: boolean) => void;
}

export const CreateAppointmentModal: React.FC<CreateAppointmentModalProps> = ({
    isOpen,
    onClose,
    dentists,
    patients,
    defaultDentistId,
    defaultDate,
    defaultSlot,
    branchName,
    rescheduleAppointment,
    onAppointmentCreated,
}) => {
    const today = new Date().toISOString().split('T')[0] ?? '';
    const isReschedule = Boolean(rescheduleAppointment && rescheduleAppointment.id > 0);

    const page = usePage<SharedInertiaProps>();
    const currentUser = page.props.auth?.user;
    const isDoctor = currentUser?.role === 'doctor';

    const resolvedInitialDentistId = isDoctor && currentUser?.id
        ? currentUser.id
        : (defaultDentistId ?? (dentists[0]?.id ?? ''));

    const [patientId, setPatientId] = useState<number | string>(() => {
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
    const [selectedSlot, setSelectedSlot] = useState<string>('');
    const [notes, setNotes] = useState<string>('');

    const [slots, setSlots] = useState<TimeSlot[]>([]);
    const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [conflictWarning, setConflictWarning] = useState<string | null>(null);

    const filteredPatients = React.useMemo(() => {
        if (!patientSearch.trim()) return patients;
        const q = patientSearch.toLowerCase();
        return patients.filter(
            (p) =>
                p.name.toLowerCase().includes(q) ||
                p.chart_number.toLowerCase().includes(q)
        );
    }, [patients, patientSearch]);

    const previousFocusRef = useRef<HTMLElement | null>(null);
    const patientSelectRef = useRef<HTMLSelectElement | null>(null);
    const dateInputRef = useRef<HTMLInputElement | null>(null);

    // Sync defaults when drawer opens & manage keyboard Escape / focus return
    const lastInitializedApptRef = useRef<string | null>(null);

    useEffect(() => {
        if (!isOpen) {
            lastInitializedApptRef.current = null;
            return;
        }

        const apptKey = rescheduleAppointment ? `resched-${rescheduleAppointment.id}` : 'create';
        if (lastInitializedApptRef.current === apptKey) {
            return; // Already initialized for this modal session
        }
        lastInitializedApptRef.current = apptKey;

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        setErrorMessage(null);
        setConflictWarning(null);

        if (rescheduleAppointment) {
            setPatientId(rescheduleAppointment.patient_id);
            setDentistId(rescheduleAppointment.dentist_user_id);
            const apptDate =
                rescheduleAppointment.appointment_day ||
                (rescheduleAppointment.scheduled_start_at
                    ? rescheduleAppointment.scheduled_start_at.substring(0, 10)
                    : defaultDate || today);
            setAppointmentDay(apptDate);
            setNotes(rescheduleAppointment.notes || '');
        } else {
            if (isDoctor && currentUser?.id) {
                setDentistId(currentUser.id);
            } else if (defaultDentistId) {
                setDentistId(defaultDentistId);
            }
            if (defaultDate) setAppointmentDay(defaultDate);
            if (patients.length > 0 && !patientId && patients[0]) setPatientId(patients[0].id);
            setNotes('');
        }

        const focusTimer = window.setTimeout(() => {
            if (rescheduleAppointment) {
                dateInputRef.current?.focus();
            } else {
                patientSelectRef.current?.focus();
            }
        }, 10);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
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
    }, [isOpen, defaultDentistId, defaultDate, patients, patientId, rescheduleAppointment, today, onClose]);

    // Fetch available slots whenever dentist or date changes
    useEffect(() => {
        if (!isOpen || !dentistId || !appointmentDay || schedulingType !== 'fixed_one_hour') {
            return;
        }

        let isMounted = true;
        setIsLoadingSlots(true);
        setSelectedSlot('');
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
                const status = res.status ?? 200;
                const isOk = res.ok ?? true;
                let json: Record<string, unknown> = {};
                try {
                    json = (await res.json()) as Record<string, unknown>;
                } catch {
                    json = {};
                }
                return { status, isOk, json };
            })
            .then(({ status, isOk, json }) => {
                if (!isMounted) return;
                setIsLoadingSlots(false);

                if (!isOk) {
                    setSlots([]);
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

                const dataObj = json.data as { slots?: TimeSlot[] } | undefined;
                if (json.success && Array.isArray(dataObj?.slots)) {
                    const loadedSlots = dataObj.slots;
                    setSlots(loadedSlots);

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
                    if (typeof json.message === 'string' && json.message) {
                        setConflictWarning(json.message);
                    }
                }
            })
            .catch(() => {
                if (isMounted) {
                    setIsLoadingSlots(false);
                    setSlots([]);
                    setErrorMessage('Unable to load practitioner availability. Please check your network connection.');
                }
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen, dentistId, appointmentDay, schedulingType, defaultSlot, rescheduleAppointment]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMessage(null);
        setConflictWarning(null);

        if (!patientId) {
            setErrorMessage('Please select a patient.');
            return;
        }

        if (schedulingType === 'walk_in') {
            setIsSubmitting(true);
            const csrfToken =
                (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement)?.content || '';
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

                let data: Record<string, unknown> = {};
                try {
                    data = (await response.json()) as Record<string, unknown>;
                } catch {
                    data = {};
                }

                if (!response.ok) {
                    setIsSubmitting(false);
                    if (response.status === 409) {
                        setConflictWarning(
                            typeof data.message === 'string' && data.message
                                ? data.message
                                : 'Patient already recorded as arrived today.'
                        );
                    } else if (response.status === 401 || response.status === 419) {
                        setErrorMessage('Your session has expired. Please refresh and sign in again.');
                    } else if (response.status === 403) {
                        setErrorMessage('You are not authorized to record walk-in intake for this branch.');
                    } else {
                        setErrorMessage(
                            (typeof data.message === 'string' && data.message) ||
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
                setErrorMessage(err instanceof Error ? err.message : 'Network error recording walk-in.');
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
        if (schedulingType === 'fixed_one_hour' && !selectedSlot) {
            setErrorMessage('Please choose an available appointment time slot.');
            return;
        }

        setIsSubmitting(true);

        const csrfToken =
            (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement)?.content || '';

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
                    notes: notes || null,
                    expected_revision: isReschedule ? (rescheduleAppointment?.revision || 1) : undefined,
                }),
            });

            let data: Record<string, unknown> = {};
            try {
                data = (await response.json()) as Record<string, unknown>;
            } catch {
                data = {};
            }

            if (!response.ok) {
                setIsSubmitting(false);
                if (response.status === 409) {
                    setConflictWarning(
                        typeof data.message === 'string' && data.message
                            ? data.message
                            : 'Scheduling conflict: slot is already booked.'
                    );
                } else if (response.status === 401 || response.status === 419) {
                    setErrorMessage('Your session has expired. Please refresh and sign in again.');
                } else if (response.status === 403) {
                    setErrorMessage('You are not authorized to schedule appointments for this branch.');
                } else {
                    const errorsMap = data.errors as Record<string, string[]> | undefined;
                    const firstValidationError = errorsMap
                        ? Object.values(errorsMap).flat()[0]
                        : undefined;
                    setErrorMessage(
                        firstValidationError ||
                            (typeof data.message === 'string' && data.message) ||
                            'Failed to schedule appointment.'
                    );
                }
                return;
            }

            setIsSubmitting(false);
            if (onAppointmentCreated) {
                const selectedPatientObj = patients.find((p) => p.id === Number(patientId));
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
                        appointment_day: serverAppt.appointment_day || appointmentDay,
                        time_label:
                            serverAppt.time_label ||
                            (selectedSlotObj ? selectedSlotObj.label.split(' - ')[0] : selectedSlot),
                    },
                    isReschedule
                );
            }
            onClose();
            router.reload({ only: ['appointments'] });
        } catch (err: unknown) {
            setIsSubmitting(false);
            const msg =
                err instanceof Error
                    ? err.message
                    : 'Network error occurred while scheduling appointment.';
            setErrorMessage(msg);
        }
    };

    const selectedPatientDisplay =
        rescheduleAppointment?.patient_name ||
        patients.find((p) => p.id === Number(patientId))?.name ||
        '—';
    const selectedDentistDisplay =
        rescheduleAppointment?.dentist_name ||
        dentists.find((d) => d.id === Number(dentistId))?.name ||
        '—';

    return (
        <div
            className="fixed inset-0 z-[1050] flex justify-end bg-slate-900/50 backdrop-blur-[2px] transition-opacity"
            id="staffCreateAppointmentModal"
            data-testid="appointment-editor-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staffCreateAppointmentLabel"
            onClick={onClose}
        >
            {/* Right-Hand Slide-Over Drawer (Legacy V1 #editorDrawer: 760px on desktop, 100vw on mobile) */}
            <div
                className="relative flex h-dvh w-full max-w-full flex-col overflow-hidden border-l border-[#e5e5ea] bg-white shadow-[-10px_0_40px_rgba(15,23,42,0.18)] md:w-[760px] md:max-w-[92vw]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Drawer Header (Legacy V1 ~52px compact clinical header) */}
                <div className="flex shrink-0 items-center justify-between border-b border-[#e5e5ea] bg-white px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#f2f2f7] text-[#122a50]">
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
                                    {!isReschedule && (
                                        <input
                                            type="text"
                                            placeholder="Quick search patient by name or chart #..."
                                            value={patientSearch}
                                            onChange={(e) => setPatientSearch(e.target.value)}
                                            className="mb-1.5 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-[#1c1c1e] placeholder-slate-400 focus:border-[#122a50] focus:outline-none"
                                            data-testid="patient-quick-filter-input"
                                        />
                                    )}
                                    <select
                                        ref={patientSelectRef}
                                        id="staffCreateAppointmentPatientId"
                                        name="patient_id"
                                        value={patientId}
                                        onChange={(e) => setPatientId(e.target.value)}
                                        disabled={isReschedule}
                                        required
                                        className="min-h-9 w-full rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5 text-sm font-medium text-[#1c1c1e] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600"
                                    >
                                        <option value="">Select a registered patient...</option>
                                        {filteredPatients.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name} ({p.chart_number})
                                            </option>
                                        ))}
                                    </select>
                                    {!isReschedule && (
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
                                    <select
                                        id="staffCreateAppointmentDoctorId"
                                        name="doctor_id"
                                        value={dentistId}
                                        onChange={(e) => setDentistId(e.target.value)}
                                        disabled={isReschedule || isDoctor}
                                        required={schedulingType !== 'walk_in'}
                                        className="min-h-9 w-full rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5 text-sm font-medium text-[#122a50] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600"
                                    >
                                        <option value="">{schedulingType === 'walk_in' ? 'Any available dentist / Unassigned' : 'Select a verified dentist...'}</option>
                                        {dentists.map((d) => (
                                            <option key={d.id} value={d.id}>
                                                {d.name} — {d.specialization}
                                            </option>
                                        ))}
                                    </select>
                                    {isDoctor && (
                                        <p className="mt-1 text-[11px] text-slate-500">
                                            Per clinic manual (p. 28), doctor bookings are assigned to the authenticated dentist.
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* CLINICAL NOTES */}
                            <div className="flex flex-1 flex-col">
                                <div className="mb-1 pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    Clinical Notes
                                </div>
                                <div className="flex flex-1 flex-col rounded-[10px] border border-[#e5e5ea] bg-white p-2.5">
                                    <label
                                        htmlFor="staffCreateAppointmentNotes"
                                        className="sr-only"
                                    >
                                        Clinical / Intake Notes (Optional)
                                    </label>
                                    <textarea
                                        id="staffCreateAppointmentNotes"
                                        name="notes"
                                        rows={4}
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Add scheduling notes, treatment reminders, special instructions..."
                                        className="w-full flex-1 resize-none rounded-lg border border-slate-200 bg-[#f8fafc] px-2.5 py-2 text-sm text-[#1c1c1e] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* RIGHT COLUMN: Live Appointment Preview + Schedule */}
                        <div className="flex min-w-0 flex-col gap-3">
                            {/* APPOINTMENT PREVIEW */}
                            <div>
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
                                        <span className="font-medium text-slate-500">Status</span>
                                        <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                            {isReschedule
                                                ? 'Rescheduled'
                                                : schedulingType === 'walk_in'
                                                ? 'Pending Intake'
                                                : 'Confirmed'}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* SCHEDULE */}
                            <div>
                                <div className="mb-1 pl-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#8e8e93]">
                                    Schedule
                                </div>
                                <div className="divide-y divide-[#f2f2f7] overflow-hidden rounded-[10px] border border-[#e5e5ea] bg-white">
                                    {/* Segmented Control */}
                                    <div className="bg-[#f8fafc] p-1.5">
                                        <div className="flex gap-0.5 rounded-[7px] bg-[#e3e3e8] p-0.5">
                                            <label
                                                data-testid="schedulingTypeFixed"
                                                className={[
                                                    'flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 text-xs font-semibold transition-all',
                                                    schedulingType === 'fixed_one_hour'
                                                        ? 'bg-white text-[#1c1c1e] shadow-2xs'
                                                        : 'text-[#636366]',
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
                                                className="min-h-9 w-full rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5 text-sm font-semibold text-[#122a50] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                            />
                                        )}
                                    </div>

                                    {/* Time Slot Row */}
                                    <div className="p-2.5" id="staffCreateApptTimeContainer">
                                        {schedulingType === 'walk_in' ? (
                                            <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-950">
                                                <i className="bi bi-box-arrow-in-right mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
                                                <div>
                                                    <span className="block text-[12.5px] font-semibold text-[#122a50]">Front-Desk Walk-In Intake</span>
                                                    <span className="text-slate-600">
                                                        Records patient arrival at reception. The patient will appear in the reception intake list with verified arrival timestamp.
                                                    </span>
                                                </div>
                                            </div>
                                        ) : schedulingType === 'open_time' ? (
                                            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
                                                <i className="bi bi-info-circle-fill mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                                                <div>
                                                    <span className="block text-[12.5px] font-semibold text-amber-950">Open-Time Visit</span>
                                                    <span className="text-slate-600">
                                                        Patient expected on this date without a reserved hourly slot. Displayed in the calendar Open-Time lane.
                                                    </span>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <label
                                                    htmlFor="staffCreateAppointmentTime"
                                                    className="mb-1 block text-xs font-semibold text-[#1c1c1e]"
                                                >
                                                    Appointment Time Slot <span className="text-red-600">*</span>
                                                    {isLoadingSlots && (
                                                        <span className="ml-2 text-xs font-normal text-slate-500">
                                                            Loading slots...
                                                        </span>
                                                    )}
                                                </label>
                                                <select
                                                    id="staffCreateAppointmentTime"
                                                    name="selected_slot"
                                                    value={selectedSlot}
                                                    onChange={(e) => setSelectedSlot(e.target.value)}
                                                    disabled={isLoadingSlots || slots.length === 0}
                                                    required={schedulingType === 'fixed_one_hour'}
                                                    className="min-h-9 w-full rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5 text-sm font-medium text-[#1c1c1e] focus:border-[#122a50] focus:outline-none focus:ring-2 focus:ring-[#122a50] disabled:bg-slate-100 disabled:text-slate-500"
                                                >
                                                    <option value="">
                                                        {slots.length === 0
                                                            ? isLoadingSlots
                                                                ? 'Checking availability...'
                                                                : 'No slots available for date/doctor'
                                                            : 'Choose an available time slot...'}
                                                    </option>
                                                    {slots.map((s) => (
                                                        <option
                                                            key={s.time}
                                                            value={s.time}
                                                            disabled={!s.available}
                                                        >
                                                            {s.label} {!s.available ? '(Booked / Unavailable)' : '— Available'}
                                                        </option>
                                                    ))}
                                                </select>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </form>

                {/* Drawer Footer */}
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#e5e5ea] bg-white px-4 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={onClose}
                        disabled={isSubmitting}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        id="staffCreateAppointmentSubmitBtn"
                        onClick={handleSubmit}
                        isLoading={isSubmitting}
                        className="bg-[#122a50] px-3.5 text-white hover:bg-[#354a78] sm:px-5"
                    >
                        {isReschedule
                            ? 'Confirm Reschedule'
                            : schedulingType === 'walk_in'
                            ? 'Record Walk-In Arrival'
                            : schedulingType === 'open_time'
                            ? 'Create Open-Time Visit'
                            : 'Create Appointment'}
                    </Button>
                </div>
            </div>
        </div>
    );
};
