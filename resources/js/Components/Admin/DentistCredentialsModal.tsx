import React, { useEffect, useState } from 'react';
import axios from 'axios';
import type { FoundationDentist } from './types';

interface DentistCredentialsModalProps {
    dentist: FoundationDentist | null;
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

export const DentistCredentialsModal: React.FC<DentistCredentialsModalProps> = ({
    dentist,
    onClose,
    onSuccess,
    onError,
}) => {
    const [licenseNumber, setLicenseNumber] = useState('');
    const [specialization, setSpecialization] = useState('General Dentistry');
    const [canPrescribe, setCanPrescribe] = useState(true);
    const [canSupervise, setCanSupervise] = useState(false);
    const [canCollectPayments, setCanCollectPayments] = useState(false);
    const [chairAssignment, setChairAssignment] = useState('');
    const [licenseExpiresAt, setLicenseExpiresAt] = useState('');
    const [leaveDatesInput, setLeaveDatesInput] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!dentist) return;
        setLicenseNumber(dentist.license_number);
        setSpecialization(dentist.specialization);
        setCanPrescribe(dentist.can_prescribe);
        setCanSupervise(dentist.can_supervise);
        setCanCollectPayments(Boolean(dentist.can_collect_payments));
        setChairAssignment(dentist.chair_assignment ?? '');
        setLicenseExpiresAt(dentist.expires_at ?? '');
        setLeaveDatesInput((dentist.leave_dates ?? []).join(', '));
    }, [dentist]);

    if (!dentist) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        const parsedLeaveDates = leaveDatesInput
            .split(',')
            .map((d) => d.trim())
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/credentials`, {
                license_number: licenseNumber,
                specialization,
                can_prescribe: canPrescribe,
                can_supervise: canSupervise,
                can_collect_payments: canCollectPayments,
                chair_assignment: chairAssignment || null,
                expires_at: licenseExpiresAt || null,
                leave_dates: parsedLeaveDates,
            });
            if (res.data?.success) {
                onSuccess(res.data.message || 'Dentist credentials updated.');
                onClose();
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            onError(msg || 'Failed to update dentist credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div
            data-testid="dentist-credentials-modal"
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dentist-credentials-title"
        >
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div>
                        <h3 id="dentist-credentials-title" className="text-base font-bold text-slate-900">
                            Doctor Credentials (PRC) &amp; Leave
                        </h3>
                        <p className="text-xs text-slate-500">{dentist.name}</p>
                    </div>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close modal">
                        <i className="bi bi-x-lg" />
                    </button>
                </div>

                <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-950 flex items-start gap-2">
                    <i className="bi bi-shield-check text-indigo-600 mt-0.5 shrink-0" />
                    <span>
                        Credential verification records internal Clinic Owner / Administrator review of the practitioner&apos;s submitted PRC license and PTR evidence (not a live external PRC registry query).
                    </span>
                </div>

                {dentist.verification_status === 'rejected' && dentist.rejection_reason && (
                    <div
                        data-testid="modal-dentist-rejection-reason"
                        className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900"
                    >
                        <strong>Prior Rejection Reason:</strong> {dentist.rejection_reason}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4 mt-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                PRC License Number *
                            </label>
                            <input
                                type="text"
                                required
                                data-testid="input-dentist-prc"
                                value={licenseNumber}
                                onChange={(e) => setLicenseNumber(e.target.value)}
                                placeholder="e.g. PRC-0089421"
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                License Expiration
                            </label>
                            <input
                                type="date"
                                value={licenseExpiresAt}
                                onChange={(e) => setLicenseExpiresAt(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Specialization</label>
                            <select
                                value={specialization}
                                onChange={(e) => setSpecialization(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                            >
                                <option value="General Dentistry">General Dentistry</option>
                                <option value="Orthodontics">Orthodontics</option>
                                <option value="Endodontics">Endodontics</option>
                                <option value="Periodontics">Periodontics</option>
                                <option value="Oral & Maxillofacial Surgery">Oral &amp; Maxillofacial Surgery</option>
                                <option value="Prosthodontics">Prosthodontics</option>
                                <option value="Pediatric Dentistry">Pediatric Dentistry</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Chair / Operatory</label>
                            <input
                                type="text"
                                data-testid="input-dentist-chair"
                                value={chairAssignment}
                                onChange={(e) => setChairAssignment(e.target.value)}
                                placeholder="e.g. Operatory Chair 2"
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                            Leave / Unavailable Dates (YYYY-MM-DD, comma-separated)
                        </label>
                        <input
                            type="text"
                            data-testid="input-dentist-leave-dates"
                            value={leaveDatesInput}
                            onChange={(e) => setLeaveDatesInput(e.target.value)}
                            placeholder="e.g. 2026-11-15, 2026-11-16"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono"
                        />
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-100">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={canPrescribe}
                                onChange={(e) => setCanPrescribe(e.target.checked)}
                                className="rounded text-emerald-600"
                            />
                            <span className="text-xs font-semibold text-slate-800">
                                Prescribing Authority (Requires Verified PRC Standing)
                            </span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={canSupervise}
                                onChange={(e) => setCanSupervise(e.target.checked)}
                                className="rounded text-emerald-600"
                            />
                            <span className="text-xs font-semibold text-slate-800">
                                Supervising Dentist Standing
                            </span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                data-testid="checkbox-dentist-collect-payments"
                                checked={canCollectPayments}
                                onChange={(e) => setCanCollectPayments(e.target.checked)}
                                className="rounded text-emerald-600"
                            />
                            <span className="text-xs font-semibold text-slate-800">
                                Allow Doctor to Collect Payments &amp; Issue Receipts Directly
                            </span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            data-testid="btn-submit-dentist-credentials"
                            disabled={isSubmitting || !licenseNumber.trim()}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
                        >
                            {isSubmitting ? 'Saving...' : 'Save Credentials'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

