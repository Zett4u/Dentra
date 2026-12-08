import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { extractAxiosError } from '@/lib/httpErrors';
import { CheckCircle } from 'lucide-react';
import type { FoundationBranch, FoundationDentist } from './types';

interface DentistCredentialsModalProps {
    dentist: FoundationDentist | null;
    branches?: FoundationBranch[];
    canVerify?: boolean;
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
    onRefresh?: () => void;
}

export const DentistCredentialsModal: React.FC<DentistCredentialsModalProps> = ({
    dentist,
    branches = [],
    canVerify = false,
    onClose,
    onSuccess,
    onError,
    onRefresh,
}) => {
    const [licenseNumber, setLicenseNumber] = useState('');
    const [specialization, setSpecialization] = useState('General Dentistry');
    const [primaryBranchId, setPrimaryBranchId] = useState<string>('');
    const [canPrescribe, setCanPrescribe] = useState(false);
    const [canSupervise, setCanSupervise] = useState(false);
    const [canCollectPayments, setCanCollectPayments] = useState(false);
    const [chairAssignment, setChairAssignment] = useState('');
    const [licenseExpiresAt, setLicenseExpiresAt] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [credentialsSavedClean, setCredentialsSavedClean] = useState(false);
    const [partialFailureNotice, setPartialFailureNotice] = useState<string | null>(null);
    const [localStandingStatus, setLocalStandingStatus] = useState<FoundationDentist['verification_status'] | null>(null);
    const [localIsVerified, setLocalIsVerified] = useState<boolean | null>(null);

    useEffect(() => {
        if (!dentist) return;
        setLicenseNumber(dentist.license_number ?? '');
        setSpecialization(dentist.specialization ?? 'General Dentistry');
        setPrimaryBranchId(dentist.primary_branch_id ? String(dentist.primary_branch_id) : '');
        setCanPrescribe(dentist.can_prescribe);
        setCanSupervise(dentist.can_supervise);
        setCanCollectPayments(Boolean(dentist.can_collect_payments));
        setChairAssignment(dentist.chair_assignment ?? '');
        setLicenseExpiresAt(dentist.expires_at ?? '');
        setCredentialsSavedClean(false);
        setPartialFailureNotice(null);
        setLocalStandingStatus(dentist.verification_status);
        setLocalIsVerified(dentist.is_verified);
    }, [dentist]);

    const markFormEdited = () => {
        if (credentialsSavedClean) {
            setCredentialsSavedClean(false);
        }
    };

    const buildCredentialsPayload = (): Record<string, unknown> => {
        const payload: Record<string, unknown> = {
            license_number: (licenseNumber ?? '').trim(),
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
        return payload;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!dentist || isSubmitting) return;
        setIsSubmitting(true);
        setPartialFailureNotice(null);

        try {
            const payload = buildCredentialsPayload();
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/credentials`, payload);
            if (res.data?.success) {
                onSuccess(res.data.message || 'Dentist credentials updated.');
                onClose();
            } else {
                onError(res.data?.message || 'Failed to update dentist credentials.');
            }
        } catch (err: unknown) {
            onError(extractAxiosError(err, 'Failed to update dentist credentials.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveAndVerify = async (e: React.MouseEvent) => {
        e.preventDefault();
        if (!dentist || isSubmitting) return;
        setIsSubmitting(true);
        setPartialFailureNotice(null);

        try {
            // Step 1: Save credentials unless already saved cleanly without edits
            if (!credentialsSavedClean) {
                let credRes;
                try {
                    credRes = await axios.post(
                        `/app/foundation/dentists/${dentist.user_id}/credentials`,
                        buildCredentialsPayload()
                    );
                } catch (saveErr: unknown) {
                    onError(extractAxiosError(saveErr, 'Failed to save dentist credentials.'));
                    return;
                }

                if (!credRes.data?.success) {
                    onError(credRes.data?.message || 'Failed to save dentist credentials.');
                    return;
                }

                // Credentials saved cleanly; synchronize parent table/list and local modal standing immediately
                setCredentialsSavedClean(true);
                const updatedProfile = credRes.data?.profile as Partial<FoundationDentist> | undefined;
                if (updatedProfile?.verification_status) {
                    setLocalStandingStatus(updatedProfile.verification_status);
                    setLocalIsVerified(updatedProfile.verification_status === 'verified');
                } else if ((dentist.license_number ?? '').trim() !== (licenseNumber ?? '').trim()) {
                    setLocalStandingStatus('unverified');
                    setLocalIsVerified(false);
                }
                onRefresh?.();
            }

            // Step 2: Verify doctor standing
            try {
                const verifyRes = await axios.post(`/app/foundation/dentists/${dentist.user_id}/verify`, {
                    can_prescribe: canPrescribe,
                });
                if (verifyRes.data?.success) {
                    onSuccess(verifyRes.data.message || `Doctor ${dentist.name} credentials verified successfully.`);
                    onClose();
                } else {
                    const verifyFailReason = verifyRes.data?.message || 'Verification request was rejected by the server.';
                    const partialMsg = `Credentials were saved, but doctor verification failed: ${verifyFailReason}`;
                    setPartialFailureNotice(partialMsg);
                    onError(partialMsg);
                }
            } catch (verifyErr: unknown) {
                const verifyReason = extractAxiosError(verifyErr, 'Verification could not be completed.');
                const partialMsg = `Credentials were saved, but doctor verification failed: ${verifyReason}`;
                setPartialFailureNotice(partialMsg);
                onError(partialMsg);
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const effectiveIsVerified = localIsVerified ?? Boolean(dentist?.is_verified);
    const effectiveStandingStatus = localStandingStatus ?? dentist?.verification_status;

    const standingTone = effectiveIsVerified
        ? 'success'
        : effectiveStandingStatus === 'rejected' || effectiveStandingStatus === 'revoked'
          ? 'danger'
          : 'warning';
    const standingLabel = effectiveIsVerified
        ? 'Verified (Admin Review)'
        : effectiveStandingStatus === 'rejected'
          ? 'Rejected'
          : effectiveStandingStatus === 'revoked'
            ? 'Revoked'
            : 'Pending Admin Review';

    return (
        <Modal
            isOpen={Boolean(dentist)}
            onClose={() => {
                if (!isSubmitting) onClose();
            }}
            title="Doctor Credentials"
            subtitle={dentist?.name}
            size="md"
            testId="dentist-credentials-modal"
            closeOnBackdropClick={!isSubmitting}
            closeOnEscape={!isSubmitting}
            showCloseButton={!isSubmitting}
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

                    {partialFailureNotice && (
                        <div
                            role="alert"
                            data-testid="modal-partial-save-notice"
                            className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950"
                        >
                            <strong>Partial Completion:</strong> {partialFailureNotice}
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
                                    onChange={(e) => {
                                        setLicenseNumber(e.target.value);
                                        markFormEdited();
                                    }}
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
                                    onChange={(e) => {
                                        setLicenseExpiresAt(e.target.value);
                                        markFormEdited();
                                    }}
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Specialization</label>
                                <select
                                    value={specialization}
                                    onChange={(e) => {
                                        setSpecialization(e.target.value);
                                        markFormEdited();
                                    }}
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
                                    onChange={(e) => {
                                        setChairAssignment(e.target.value);
                                        markFormEdited();
                                    }}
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
                                    onChange={(e) => {
                                        setPrimaryBranchId(e.target.value);
                                        markFormEdited();
                                    }}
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
                                    onChange={(e) => {
                                        setCanPrescribe(e.target.checked);
                                        markFormEdited();
                                    }}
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
                                    onChange={(e) => {
                                        setCanSupervise(e.target.checked);
                                        markFormEdited();
                                    }}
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
                                    onChange={(e) => {
                                        setCanCollectPayments(e.target.checked);
                                        markFormEdited();
                                    }}
                                    className="rounded text-emerald-600"
                                />
                                <span className="text-xs font-semibold text-slate-800">
                                    Allow Doctor to Collect Payments &amp; Issue Receipts Directly
                                </span>
                            </label>
                        </div>

                        <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap items-stretch sm:items-center sm:justify-end gap-2 pt-3 border-t border-slate-100">
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={onClose}
                                className="min-h-[42px] sm:min-h-[38px] px-4 py-2 border border-slate-200 bg-white text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                data-testid="btn-submit-dentist-credentials"
                                disabled={isSubmitting || !(licenseNumber ?? '').trim()}
                                className={`min-h-[42px] sm:min-h-[38px] px-4 py-2 text-xs font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer ${
                                    canVerify && !effectiveIsVerified
                                        ? 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                                        : 'bg-[#122a50] hover:bg-[#1a3a6c] text-white'
                                }`}
                            >
                                {isSubmitting && !credentialsSavedClean
                                    ? 'Saving...'
                                    : canVerify && !effectiveIsVerified
                                      ? 'Save Info Only'
                                      : 'Save Credentials'}
                            </button>
                            {canVerify && !effectiveIsVerified && (
                                <button
                                    type="button"
                                    data-testid="btn-verify-dentist-credentials"
                                    disabled={isSubmitting || !(licenseNumber ?? '').trim()}
                                    onClick={handleSaveAndVerify}
                                    className="min-h-[42px] sm:min-h-[38px] px-4 py-2 bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                    <CheckCircle className="h-3.5 w-3.5" />
                                    <span>
                                        {isSubmitting
                                            ? 'Verifying...'
                                            : credentialsSavedClean
                                              ? 'Retry Verification'
                                              : 'Save & Verify Doctor'}
                                    </span>
                                </button>
                            )}
                        </div>
                    </form>
                </>
            )}
        </Modal>
    );
};
