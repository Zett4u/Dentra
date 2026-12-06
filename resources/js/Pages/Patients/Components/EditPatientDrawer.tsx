import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { PatientProfileRecord } from '@/types/inertia';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { ConfirmModal } from '@/Components/ui/Modal';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';

export interface EditPatientDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    patient: PatientProfileRecord;
    onPatientUpdated: (updatedPatient: PatientProfileRecord, successMessage?: string) => void;
}

interface EditFormData {
    first_name: string;
    middle_name: string;
    last_name: string;
    suffix: string;
    email: string;
    phone: string;
    dob: string;
    birth_year: string;
    gender: string;
    occupation: string;
    address: string;
    emergency_contact_name: string;
    emergency_contact_phone: string;
    intake_source: string;
    status: string;
    override_duplicate: boolean;
    duplicate_override_reason: string;
    duplicate_candidate_hash: string;
    expected_updated_at?: string | null;
}

export const EditPatientDrawer: React.FC<EditPatientDrawerProps> = ({
    isOpen,
    onClose,
    patient,
    onPatientUpdated,
}) => {
    const initialFormState: EditFormData = useMemo(
        () => ({
            first_name: patient.first_name || '',
            middle_name: patient.middle_name || '',
            last_name: patient.last_name || '',
            suffix: patient.suffix || '',
            email: patient.email || '',
            phone: patient.phone === '—' ? '' : patient.phone || '',
            dob: patient.date_of_birth === 'N/A' ? '' : patient.date_of_birth || '',
            birth_year: patient.birth_year ? String(patient.birth_year) : '',
            gender: patient.gender || 'male',
            occupation: patient.occupation || '',
            address: patient.address || '',
            emergency_contact_name: patient.emergency_contact_name || '',
            emergency_contact_phone: patient.emergency_contact_phone || '',
            intake_source: patient.intake_source || 'walk_in',
            status: patient.status || 'active',
            override_duplicate: false,
            duplicate_override_reason: '',
            duplicate_candidate_hash: '',
            expected_updated_at: patient.updated_at,
        }),
        [patient]
    );

    const [formData, setFormData] = useState<EditFormData>(initialFormState);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [concurrencyError, setConcurrencyError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

    // Reset when drawer opens or patient changes
    useEffect(() => {
        if (isOpen) {
            setFormData(initialFormState);
            setErrors({});
            setConcurrencyError(null);
            setShowDiscardConfirm(false);
        }
    }, [isOpen, initialFormState]);

    // Check dirty state
    const isDirty = useMemo(() => {
        return (
            formData.first_name !== initialFormState.first_name ||
            formData.middle_name !== initialFormState.middle_name ||
            formData.last_name !== initialFormState.last_name ||
            formData.suffix !== initialFormState.suffix ||
            formData.email !== initialFormState.email ||
            formData.phone !== initialFormState.phone ||
            formData.dob !== initialFormState.dob ||
            formData.birth_year !== initialFormState.birth_year ||
            formData.gender !== initialFormState.gender ||
            formData.occupation !== initialFormState.occupation ||
            formData.address !== initialFormState.address ||
            formData.emergency_contact_name !== initialFormState.emergency_contact_name ||
            formData.emergency_contact_phone !== initialFormState.emergency_contact_phone ||
            formData.intake_source !== initialFormState.intake_source ||
            formData.status !== initialFormState.status
        );
    }, [formData, initialFormState]);

    const handleAttemptClose = useCallback(() => {
        if (isDirty) {
            setShowDiscardConfirm(true);
        } else {
            onClose();
        }
    }, [isDirty, onClose]);

    // Keyboard ESC listener
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && isOpen) {
                if (!showDiscardConfirm) {
                    handleAttemptClose();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, showDiscardConfirm, handleAttemptClose]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setErrors({});
        setConcurrencyError(null);

        const csrfToken = getCsrfToken();
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}),
        };

        try {
            const { status: _omitStatus, ...editablePayload } = formData;
            const res = await fetch(`/app/patients/${patient.id}`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({
                    ...editablePayload,
                    updated_at: patient.updated_at,
                    expected_updated_at: patient.updated_at,
                }),
            });

            const parsed = await safeJson<{
                patient?: PatientProfileRecord;
                message?: string;
                errors?: Record<string, string[] | string>;
                candidate_hash?: string;
            }>(res);

            if (parsed.status === 409) {
                setConcurrencyError(
                    parsed.errorMessage ||
                        'CONCURRENCY_CONFLICT: This patient profile was modified by another staff member while you were editing. Please refresh the page to see the latest information before applying your changes.'
                );
                return;
            }

            if (!parsed.ok) {
                if (parsed.data?.errors) {
                    const formattedErrors: Record<string, string> = {};
                    for (const [key, val] of Object.entries(parsed.data.errors)) {
                        formattedErrors[key] = Array.isArray(val) ? (val[0] ?? '') : String(val);
                    }
                    const resolvedCandidateHash =
                        parsed.data.candidate_hash || formattedErrors.duplicate_candidate_hash || '';
                    if (resolvedCandidateHash) {
                        setFormData((prev) => ({
                            ...prev,
                            duplicate_candidate_hash: resolvedCandidateHash,
                        }));
                    }
                    setErrors(formattedErrors);
                } else {
                    setConcurrencyError(parsed.errorMessage || 'Failed to update patient demographic record.');
                }
                return;
            }

            const updated = parsed.data?.patient;
            const successMsg = parsed.data?.message || 'Patient demographics updated successfully.';
            if (updated) {
                onPatientUpdated(updated, successMsg);
            }
            onClose();
        } catch (err: unknown) {
            setConcurrencyError(err instanceof Error ? err.message : 'Network error updating patient profile.');
        } finally {
            setIsSubmitting(false);
        }
    };

    if (!isOpen) return null;

    const drawerContent = (
        <>
            {/* Backdrop */}
            <div
                className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-xs transition-opacity"
                onClick={handleAttemptClose}
                aria-hidden="true"
            />

            {/* Slide-over Drawer Panel */}
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Edit Patient Profile"
                aria-labelledby="edit-drawer-title"
                data-testid="edit-patient-drawer"
                className="fixed inset-y-0 right-0 z-[1100] h-[100dvh] max-h-[100dvh] w-full max-w-xl bg-white shadow-2xl flex flex-col border-l border-slate-200 transform transition-transform ease-out duration-300"
            >
                {/* Drawer Header */}
                <div className="shrink-0 flex items-center justify-between border-b border-slate-100 px-4 sm:px-6 py-4 bg-slate-50">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#354a78]/10 text-[#354a78]">
                            <i className="bi bi-person-lines-fill text-xl" />
                        </div>
                        <div>
                            <h2 id="edit-drawer-title" className="text-base font-bold text-[#122a50] mb-0">
                                Edit Patient Demographics
                            </h2>
                            <p className="text-xs text-slate-500 mb-0">
                                {patient.full_name_formatted} &middot;{' '}
                                <span className="font-mono">{patient.chart_number}</span>
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleAttemptClose}
                        data-testid="btn-close-edit-drawer"
                        className="rounded-full p-2 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition cursor-pointer"
                        aria-label="Close edit drawer"
                    >
                        <i className="bi bi-x-lg text-sm" />
                    </button>
                </div>

                {/* Drawer Form Body */}
                <form id="edit-patient-form" onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6">
                    {/* Concurrency Error Banner */}
                    {concurrencyError && (
                        <div
                            role="alert"
                            data-testid="concurrency-conflict-banner"
                            className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-950 space-y-2 text-xs"
                        >
                            <div className="flex items-center justify-between">
                                <p className="font-bold flex items-center gap-1.5 text-rose-900">
                                    <i className="bi bi-exclamation-octagon-fill text-rose-600" />
                                    Concurrency Conflict Detected
                                </p>
                                <code className="rounded bg-rose-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-900">
                                    CONCURRENCY_CONFLICT
                                </code>
                            </div>
                            <p className="text-slate-700">{concurrencyError}</p>
                        </div>
                    )}

                    {/* Duplicate Warning Banner */}
                    {errors.duplicate && (
                        <div
                            role="alert"
                            data-testid="edit-duplicate-warning-banner"
                            className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 space-y-2 text-xs"
                        >
                            <div className="flex items-center justify-between">
                                <p className="font-bold text-amber-900 flex items-center gap-1.5">
                                    <i className="bi bi-exclamation-triangle-fill text-amber-600" />
                                    Potential Duplicate Detected
                                </p>
                                <code className="rounded bg-amber-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                                    POTENTIAL_DUPLICATE_PATIENT
                                </code>
                            </div>
                            <p className="text-slate-700">{errors.duplicate}</p>

                            <div className="mt-2 pt-2 border-t border-amber-200/60 space-y-2">
                                <label className="flex items-start gap-2 cursor-pointer font-medium text-amber-950">
                                    <input
                                        type="checkbox"
                                        id="edit-override-duplicate"
                                        checked={formData.override_duplicate}
                                        onChange={(e) =>
                                            setFormData({ ...formData, override_duplicate: e.target.checked })
                                        }
                                        className="mt-0.5 rounded border-amber-400 text-[#354a78] focus:ring-[#354a78]"
                                    />
                                    <span>Override duplicate warning and proceed with update</span>
                                </label>

                                {formData.override_duplicate && (
                                    <InputField
                                        id="edit-duplicate-override-reason"
                                        label="Reason for overriding duplicate check"
                                        value={formData.duplicate_override_reason}
                                        onChange={(e) =>
                                            setFormData({ ...formData, duplicate_override_reason: e.target.value })
                                        }
                                        error={errors.duplicate_override_reason}
                                        placeholder="e.g. Verified with government photo ID (same name, different individual)"
                                        required
                                    />
                                )}
                            </div>
                        </div>
                    )}

                    {/* Section 1: Demographics */}
                    <div className="space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2 border-b border-slate-100 pb-2">
                            <i className="bi bi-person-badge text-[#354a78]" />
                            <span>Personal Demographics</span>
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField
                                id="edit-first-name"
                                data-testid="edit-first-name"
                                label="First Name"
                                value={formData.first_name}
                                onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                                error={errors.first_name}
                                required
                            />
                            <InputField
                                id="edit-middle-name"
                                data-testid="edit-middle-name"
                                label="Middle Name"
                                value={formData.middle_name}
                                onChange={(e) => setFormData({ ...formData, middle_name: e.target.value })}
                                error={errors.middle_name}
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="sm:col-span-2">
                                <InputField
                                    id="edit-last-name"
                                    data-testid="edit-last-name"
                                    label="Last Name"
                                    value={formData.last_name}
                                    onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                                    error={errors.last_name}
                                    required
                                />
                            </div>
                            <div>
                                <InputField
                                    id="edit-suffix"
                                    data-testid="edit-suffix"
                                    label="Suffix"
                                    placeholder="Jr., Sr., III"
                                    value={formData.suffix}
                                    onChange={(e) => setFormData({ ...formData, suffix: e.target.value })}
                                    error={errors.suffix}
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <SelectField
                                id="edit-birth-year"
                                data-testid="edit-birth-year"
                                label="Birth Year"
                                value={formData.birth_year}
                                onChange={(e) => setFormData({ ...formData, birth_year: e.target.value })}
                                error={errors.birth_year}
                                options={[
                                    { value: '', label: 'Select birth year' },
                                    ...Array.from({ length: new Date().getFullYear() - 1899 }, (_, i) => {
                                        const y = String(new Date().getFullYear() - i);
                                        return { value: y, label: y };
                                    }),
                                ]}
                                hint={
                                    /^\d{4}$/.test(formData.birth_year)
                                        ? `Estimated age: ${new Date().getFullYear() - Number(formData.birth_year)} yrs`
                                        : undefined
                                }
                            />

                            <SelectField
                                id="edit-gender"
                                data-testid="edit-gender"
                                label="Sex at Birth / Gender"
                                value={formData.gender}
                                onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                                error={errors.gender}
                                options={[
                                    { value: 'male', label: 'Male' },
                                    { value: 'female', label: 'Female' },
                                    { value: 'other', label: 'Other' },
                                    { value: 'prefer_not_to_say', label: 'Prefer not to say' },
                                ]}
                                required
                            />
                        </div>

                        <InputField
                            id="edit-occupation"
                            data-testid="edit-occupation"
                            label="Work / Occupation"
                            placeholder="Exact job title or work (Optional)"
                            maxLength={150}
                            value={formData.occupation}
                            onChange={(e) => setFormData({ ...formData, occupation: e.target.value })}
                            error={errors.occupation}
                        />
                    </div>

                    {/* Section 2: Contact Information */}
                    <div className="space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2 border-b border-slate-100 pb-2">
                            <i className="bi bi-telephone text-[#354a78]" />
                            <span>Contact Details</span>
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField
                                id="edit-phone"
                                data-testid="edit-phone"
                                label="Mobile Phone (E.164 auto-format)"
                                placeholder="+63 917 123 4567"
                                value={formData.phone}
                                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                error={errors.phone}
                            />

                            <InputField
                                id="edit-email"
                                data-testid="edit-email"
                                label="Email Address"
                                type="email"
                                placeholder="patient@example.com"
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                error={errors.email}
                            />
                        </div>

                        <div>
                            <InputField
                                id="edit-address"
                                data-testid="edit-address"
                                label="Residential Address"
                                placeholder="Street, Unit, Barangay, City, Province"
                                value={formData.address}
                                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                                error={errors.address}
                            />
                        </div>
                    </div>

                    {/* Section 3: Emergency Contact */}
                    <div className="space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2 border-b border-slate-100 pb-2">
                            <i className="bi bi-shield-check text-[#354a78]" />
                            <span>Emergency Contact</span>
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField
                                id="edit-emergency-name"
                                data-testid="edit-emergency-name"
                                label="Emergency Contact Person"
                                placeholder="Full Name (e.g. Maria Dela Cruz)"
                                value={formData.emergency_contact_name}
                                onChange={(e) =>
                                    setFormData({ ...formData, emergency_contact_name: e.target.value })
                                }
                                error={errors.emergency_contact_name}
                            />

                            <InputField
                                id="edit-emergency-phone"
                                data-testid="edit-emergency-phone"
                                label="Emergency Phone"
                                placeholder="+63 918 987 6543"
                                value={formData.emergency_contact_phone}
                                onChange={(e) =>
                                    setFormData({ ...formData, emergency_contact_phone: e.target.value })
                                }
                                error={errors.emergency_contact_phone}
                            />
                        </div>
                    </div>

                    {/* Section 4: Administrative & Status */}
                    <div className="space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2 border-b border-slate-100 pb-2">
                            <i className="bi bi-sliders text-[#354a78]" />
                            <span>Administrative Settings</span>
                        </h3>

                        <div className="grid grid-cols-1 gap-3">
                            <SelectField
                                id="edit-status"
                                data-testid="edit-status"
                                label="Account Status"
                                value={formData.status}
                                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                                error={errors.status}
                                options={[
                                    { value: 'active', label: 'Active' },
                                    { value: 'inactive', label: 'Inactive' },
                                    { value: 'archived', label: 'Archived' },
                                ]}
                            />
                        </div>
                    </div>
                </form>

                {/* Drawer Footer Actions */}
                <div className="shrink-0 border-t border-slate-200 px-4 sm:px-6 py-3.5 sm:py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-4 bg-slate-50 flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={handleAttemptClose}
                        disabled={isSubmitting}
                        className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold text-xs hover:bg-slate-100 transition cursor-pointer"
                    >
                        Cancel
                    </button>

                    <div className="flex items-center gap-2">
                        {isDirty && (
                            <span className="text-[11px] text-amber-600 font-medium hidden sm:inline">
                                Unsaved changes
                            </span>
                        )}
                        <button
                            type="submit"
                            form="edit-patient-form"
                            disabled={isSubmitting}
                            data-testid="submit-edit-patient"
                            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#354a78] hover:bg-[#122a50] text-white font-bold text-xs shadow-xs transition disabled:opacity-50 cursor-pointer"
                        >
                            {isSubmitting && <i className="bi bi-arrow-repeat animate-spin" />}
                            <span>{isSubmitting ? 'Saving Changes...' : 'Save Changes'}</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Unsaved Changes Confirmation Modal */}
            <ConfirmModal
                isOpen={showDiscardConfirm}
                onClose={() => setShowDiscardConfirm(false)}
                onConfirm={() => {
                    setShowDiscardConfirm(false);
                    onClose();
                }}
                title="Discard Unsaved Changes?"
                message="You have unsaved changes in the patient demographics form. If you close now, your edits will be lost."
                confirmLabel="Discard Changes"
                cancelLabel="Keep Editing"
                variant="danger"
            />
        </>
    );

    return typeof document !== 'undefined' ? createPortal(drawerContent, document.body) : drawerContent;
};
