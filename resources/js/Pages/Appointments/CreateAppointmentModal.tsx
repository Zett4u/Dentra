import React, { useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import { Button } from '@/Components/ui/Button';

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
    onAppointmentCreated?: (appointment: Record<string, unknown>) => void;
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
    onAppointmentCreated,
}) => {
    const today = new Date().toISOString().split('T')[0] ?? '';

    const [patientId, setPatientId] = useState<number | string>(patients[0]?.id ?? '');
    const [dentistId, setDentistId] = useState<number | string>(
        defaultDentistId ?? (dentists[0]?.id ?? '')
    );
    const [appointmentDay, setAppointmentDay] = useState<string>(defaultDate ?? today);
    const [schedulingType, setSchedulingType] = useState<'fixed_one_hour' | 'open_time'>('fixed_one_hour');
    const [selectedSlot, setSelectedSlot] = useState<string>('');
    const [notes, setNotes] = useState<string>('');

    const [slots, setSlots] = useState<TimeSlot[]>([]);
    const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [conflictWarning, setConflictWarning] = useState<string | null>(null);

    const previousFocusRef = useRef<HTMLElement | null>(null);
    const patientSelectRef = useRef<HTMLSelectElement | null>(null);

    // Sync defaults when modal opens & manage keyboard Escape / focus return
    useEffect(() => {
        if (!isOpen) return;

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        setErrorMessage(null);
        setConflictWarning(null);
        if (defaultDentistId) setDentistId(defaultDentistId);
        if (defaultDate) setAppointmentDay(defaultDate);
        if (patients.length > 0 && !patientId && patients[0]) setPatientId(patients[0].id);

        const focusTimer = window.setTimeout(() => {
            patientSelectRef.current?.focus();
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
    }, [isOpen, defaultDentistId, defaultDate, patients, patientId, onClose]);

    // Fetch available slots whenever dentist or date changes
    useEffect(() => {
        if (!isOpen || !dentistId || !appointmentDay || schedulingType !== 'fixed_one_hour') {
            return;
        }

        let isMounted = true;
        setIsLoadingSlots(true);
        setSelectedSlot('');
        setErrorMessage(null);

        fetch(`/app/calendar/slots?dentist_user_id=${dentistId}&appointment_day=${appointmentDay}`, {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
        })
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

                    if (defaultSlot) {
                        const normalizedTarget = defaultSlot.length === 5 ? `${defaultSlot}:00` : defaultSlot;
                        const matchingDefault = loadedSlots.find(
                            (s: TimeSlot) => s.available && (s.time === normalizedTarget || s.time.startsWith(defaultSlot))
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
    }, [isOpen, dentistId, appointmentDay, schedulingType, defaultSlot]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMessage(null);
        setConflictWarning(null);

        if (!patientId) {
            setErrorMessage('Please select a patient.');
            return;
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

        try {
            const response = await fetch('/app/appointments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    patient_id: Number(patientId),
                    dentist_user_id: Number(dentistId),
                    appointment_day: appointmentDay,
                    scheduling_type: schedulingType,
                    selected_slot: schedulingType === 'fixed_one_hour' ? selectedSlot : null,
                    notes: notes || null,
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

                onAppointmentCreated({
                    ...serverAppt,
                    patient_name: serverAppt.patient_name || selectedPatientObj?.name || 'Patient',
                    dentist_name: serverAppt.dentist_name || selectedDentistObj?.name || 'Assigned Dentist',
                    appointment_day: serverAppt.appointment_day || appointmentDay,
                    time_label:
                        serverAppt.time_label ||
                        (selectedSlotObj ? selectedSlotObj.label.split(' - ')[0] : selectedSlot),
                });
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

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-xs transition-opacity overflow-y-auto"
            id="staffCreateAppointmentModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staffCreateAppointmentLabel"
            onClick={onClose}
        >
            <div
                className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[calc(100dvh-1.25rem)] sm:max-h-[90vh]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Modal Header */}
                <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 bg-[#f8fafc] border-b border-slate-200 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-[#122a50]/10 text-[#122a50] shrink-0">
                            <i className="bi bi-calendar-plus text-base" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <h3
                                className="text-sm sm:text-base font-bold text-[#122a50] truncate"
                                id="staffCreateAppointmentLabel"
                            >
                                Create Appointment
                            </h3>
                            {branchName && (
                                <p className="text-xs text-slate-600 font-medium truncate">{branchName}</p>
                            )}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                        aria-label="Close"
                    >
                        <i className="bi bi-x-lg text-base" aria-hidden="true" />
                    </button>
                </div>

                {/* Modal Body */}
                <form
                    id="staffCreateAppointmentForm"
                    onSubmit={handleSubmit}
                    className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4"
                >
                    {/* Error Banner */}
                    {errorMessage && (
                        <div
                            id="staffCreateAppointmentModalError"
                            data-testid="staffCreateAppointmentModalError"
                            className="p-3 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2"
                            role="alert"
                        >
                            <i className="bi bi-exclamation-triangle-fill text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    {/* Conflict Warning Banner (409) */}
                    {conflictWarning && (
                        <div
                            id="staffCreateAppointmentConflictWarning"
                            data-testid="staffCreateAppointmentConflictWarning"
                            className="p-3 text-xs sm:text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2"
                            role="alert"
                        >
                            <i className="bi bi-exclamation-circle-fill text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
                            <div className="flex-1 min-w-0">
                                <span className="font-semibold block">Scheduling Conflict Detected</span>
                                <span>{conflictWarning}</span>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                        {/* Patient Selector */}
                        <div className="col-span-1 min-w-0">
                            <label
                                htmlFor="staffCreateAppointmentPatientId"
                                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1"
                            >
                                Patient <span className="text-red-600">*</span>
                            </label>
                            <select
                                ref={patientSelectRef}
                                id="staffCreateAppointmentPatientId"
                                name="patient_id"
                                value={patientId}
                                onChange={(e) => setPatientId(e.target.value)}
                                required
                                className="w-full min-h-9 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-[#122a50]"
                            >
                                <option value="">Select a registered patient...</option>
                                {patients.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.chart_number})
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Dentist Selector */}
                        <div className="col-span-1 min-w-0">
                            <label
                                htmlFor="staffCreateAppointmentDoctorId"
                                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1"
                            >
                                Assigned Dentist <span className="text-red-600">*</span>
                            </label>
                            <select
                                id="staffCreateAppointmentDoctorId"
                                name="doctor_id"
                                value={dentistId}
                                onChange={(e) => setDentistId(e.target.value)}
                                required
                                className="w-full min-h-9 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-[#122a50]"
                            >
                                <option value="">Select a verified dentist...</option>
                                {dentists.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.name} — {d.specialization}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Scheduling Type Radio */}
                        <div className="col-span-1 md:col-span-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                            <span className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                                Scheduling Type <span className="text-red-600">*</span>
                            </span>
                            <div className="flex flex-wrap gap-4 sm:gap-6">
                                <label className="inline-flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="staff_scheduling_type"
                                        id="staffTypeFixed"
                                        value="fixed_one_hour"
                                        checked={schedulingType === 'fixed_one_hour'}
                                        onChange={() => setSchedulingType('fixed_one_hour')}
                                        className="w-4 h-4 text-[#122a50] focus:ring-[#122a50] border-slate-300"
                                    />
                                    <span className="text-xs sm:text-sm font-medium text-slate-800">
                                        Fixed-Time (1-Hour Slot)
                                    </span>
                                </label>
                                <label className="inline-flex items-center gap-2 cursor-not-allowed">
                                    <input
                                        type="radio"
                                        name="staff_scheduling_type"
                                        id="staffTypeOpen"
                                        value="open_time"
                                        disabled
                                        checked={schedulingType === 'open_time'}
                                        onChange={() => setSchedulingType('open_time')}
                                        className="w-4 h-4 text-[#122a50] focus:ring-[#122a50] border-slate-300"
                                    />
                                    <span className="text-xs sm:text-sm font-medium text-slate-600">
                                        Open-Time (Queue / Walk-in){' '}
                                        <span className="text-[10px] font-semibold bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded ml-1">
                                            Next Sprint
                                        </span>
                                    </span>
                                </label>
                            </div>
                        </div>

                        {/* Appointment Date */}
                        <div className="col-span-1 min-w-0">
                            <label
                                htmlFor="staffCreateAppointmentDate"
                                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1"
                            >
                                Appointment Date <span className="text-red-600">*</span>
                            </label>
                            <input
                                type="date"
                                id="staffCreateAppointmentDate"
                                name="appointment_day"
                                min={today}
                                value={appointmentDay}
                                onChange={(e) => setAppointmentDay(e.target.value)}
                                required
                                className="w-full min-h-9 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-[#122a50]"
                            />
                        </div>

                        {/* Time Slot Select */}
                        <div className="col-span-1 min-w-0" id="staffCreateApptTimeContainer">
                            <label
                                htmlFor="staffCreateAppointmentTime"
                                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1"
                            >
                                Appointment Time Slot <span className="text-red-600">*</span>
                                {isLoadingSlots && (
                                    <span className="ml-2 text-xs font-normal text-slate-600">Loading slots...</span>
                                )}
                            </label>
                            <select
                                id="staffCreateAppointmentTime"
                                name="selected_slot"
                                value={selectedSlot}
                                onChange={(e) => setSelectedSlot(e.target.value)}
                                disabled={isLoadingSlots || slots.length === 0}
                                required={schedulingType === 'fixed_one_hour'}
                                className="w-full min-h-9 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-[#122a50] disabled:bg-slate-100 disabled:text-slate-600"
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
                        </div>

                        {/* Notes */}
                        <div className="col-span-1 md:col-span-2 min-w-0">
                            <label
                                htmlFor="staffCreateAppointmentNotes"
                                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1"
                            >
                                Clinical / Intake Notes <span className="text-slate-600 font-normal">(Optional)</span>
                            </label>
                            <textarea
                                id="staffCreateAppointmentNotes"
                                name="notes"
                                rows={2}
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="State reason for visit, medical alerts, or scheduling remarks..."
                                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#122a50] focus:border-[#122a50]"
                            />
                        </div>
                    </div>
                </form>

                {/* Modal Footer */}
                <div className="flex items-center justify-end gap-2 sm:gap-3 px-3.5 sm:px-6 py-2.5 sm:py-3 bg-slate-50 border-t border-slate-200 shrink-0">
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
                        className="bg-[#122a50] hover:bg-[#354a78] text-white px-3.5 sm:px-5"
                    >
                        Create Appointment
                    </Button>
                </div>
            </div>
        </div>
    );
};
