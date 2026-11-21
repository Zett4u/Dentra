import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { extractAxiosError } from '@/lib/httpErrors';
import type { FoundationBranch, FoundationDentist } from './types';

interface DentistCredentialsModalProps {
    dentist: FoundationDentist | null;
    branches?: FoundationBranch[];
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

export const DentistCredentialsModal: React.FC<DentistCredentialsModalProps> = ({
    dentist,
    branches = [],
    onClose,
    onSuccess,
    onError,
}) => {
    const [licenseNumber, setLicenseNumber] = useState('');
    const [specialization, setSpecialization] = useState('General Dentistry');
    const [primaryBranchId, setPrimaryBranchId] = useState<string>('');
    const [canPrescribe, setCanPrescribe] = useState(true);
    const [canSupervise, setCanSupervise] = useState(false);
    const [canCollectPayments, setCanCollectPayments] = useState(false);
    const [chairAssignment, setChairAssignment] = useState('');
    const [licenseExpiresAt, setLicenseExpiresAt] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!dentist) return;
        setLicenseNumber(dentist.license_number);
        setSpecialization(dentist.specialization);
        setPrimaryBranchId(dentist.primary_branch_id ? String(dentist.primary_branch_id) : '');
        setCanPrescribe(dentist.can_prescribe);
        setCanSupervise(dentist.can_supervise);
        setCanCollectPayments(Boolean(dentist.can_collect_payments));
        setChairAssignment(dentist.chair_assignment ?? '');
        setLicenseExpiresAt(dentist.expires_at ?? '');
    }, [dentist]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!dentist) return;
        setIsSubmitting(true);

        try {
            const payload: Record<string, unknown> = {
                license_number: licenseNumber,
                specialization,
                can_prescribe: canPrescribe,
                can_supervise: canSupervise,
                can_collect_payments: canCollectPayments,
                chair_assignment: chairAssignment || null,
                expires_at: licenseExpiresAt || null,
            };
            if (primaryBranchId !== '') {
                payload.primary_branch_id = Number(primaryBranchId);
            }
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/credentials`, payload);
            if (res.data?.success) {
                onSuccess(res.data.message || 'Dentist credentials updated.');
                onClose();
            }
        } catch (err: unknown) {
            onError(extractAxiosError(err, 'Failed to update dentist credentials.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const standingTone = dentist?.is_verified
        ? 'success'
        : dentist?.verification_status === 'rejected' || dentist?.verification_status === 'revoked'
          ? 'danger'
          : 'warning';
    const standingLabel = dentist?.is_verified
        ? 'Verified (Admin Review)'
        : dentist?.verification_status === 'rejected'
          ? 'Rejected'
          : 'Pending Admin Review';

    return (
        <Modal
            isOpen={Boolean(dentist)}
            onClose={onClose}
            title="Doctor Credentials & PRC Verification"
            subtitle={dentist?.name}
            size="md"
            testId="dentist-credentials-modal"
            closeOnBackdropClick={!isSubmitting}
            closeOnEscape={!isSubmitting}
            panelClassName="max-h-[90vh] overflow-y-auto"
            bodyClassName="space-y-4"
        >
            {dentist && (
                <>
                    <div
                        data-testid="modal-dentist-verification-details"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs space-y-1.5"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Verification Record
                            </span>
                            <StatusBadge tone={standingTone} dot size="sm">
                                {standingLabel}
                            </StatusBadge>
                        </div>
                        {dentist.verified_by_name && (
                            <div className="text-[11px] text-slate-600">
                                Reviewed by <span className="font-semibold text-slate-800">{dentist.verified_by_name}</span>
                                {dentist.verified_at ? ` · ${new Date(dentist.verified_at).toLocaleDateString()}` : ''}
                            </div>
                        )}
                        <div className="text-[11px] text-slate-500">
                            Credential verification records internal Clinic Owner / Administrator review of the practitioner&apos;s submitted PRC license and PTR evidence.
                        </div>
                    </div>

                    {dentist.verification_status === 'rejected' && dentist.rejection_reason && (
                        <div
                            data-testid="modal-dentist-rejection-reason"
                            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-900"
                        >
                            <strong>Prior Rejection Reason:</strong> {dentist.rejection_reason}
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-4">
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

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

                        {branches.length > 0 && (
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Primary Branch Assignment
                                </label>
                                <select
                                    data-testid="select-dentist-primary-branch"
                                    value={primaryBranchId}
                                    onChange={(e) => setPrimaryBranchId(e.target.value)}
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                >
                                    <option value="">Assigned Branch</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={String(b.id)}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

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
                </>
            )}
        </Modal>
    );
};
