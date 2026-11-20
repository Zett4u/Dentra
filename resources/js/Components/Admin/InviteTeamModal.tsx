import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Modal } from '@/Components/ui/Modal';
import { extractAxiosError } from '@/lib/httpErrors';
import type { FoundationBranch } from './types';

interface InviteTeamModalProps {
    isOpen: boolean;
    branches: FoundationBranch[];
    defaultRole?: 'doctor' | 'staff' | 'admin' | 'branch_admin';
    allowAdminRoles?: boolean;
    onClose: () => void;
    onSuccess: (message: string, acceptUrl?: string | null) => void;
    onError: (message: string) => void;
}

export const InviteTeamModal: React.FC<InviteTeamModalProps> = ({
    isOpen,
    branches,
    defaultRole = 'staff',
    allowAdminRoles = true,
    onClose,
    onSuccess,
    onError,
}) => {
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteFirstName, setInviteFirstName] = useState('');
    const [inviteLastName, setInviteLastName] = useState('');
    const [inviteRole, setInviteRole] = useState<'doctor' | 'staff' | 'admin' | 'branch_admin'>(defaultRole);
    const [inviteStaffCategory, setInviteStaffCategory] = useState(defaultRole === 'doctor' ? 'dentist' : 'receptionist');
    const [inviteBranchIds, setInviteBranchIds] = useState<number[]>(branches[0] ? [branches[0].id] : []);
    const [inviteLicenseNumber, setInviteLicenseNumber] = useState('');
    const [inviteSpecialization, setInviteSpecialization] = useState('General Dentistry');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [modalError, setModalError] = useState<string | null>(null);

    useEffect(() => {
        if (isOpen) {
            setInviteRole(defaultRole);
            setInviteStaffCategory(defaultRole === 'doctor' ? 'dentist' : 'receptionist');
            setModalError(null);
        }
    }, [isOpen, defaultRole]);

    useEffect(() => {
        if (isOpen && inviteBranchIds.length === 0 && branches[0]) {
            setInviteBranchIds([branches[0].id]);
        }
    }, [isOpen, branches, inviteBranchIds.length]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setModalError(null);
        try {
            const res = await axios.post('/app/foundation/invitations', {
                email: inviteEmail,
                first_name: inviteFirstName,
                last_name: inviteLastName,
                role: inviteRole,
                staff_category: inviteRole === 'doctor' ? 'dentist' : inviteStaffCategory,
                branch_ids: inviteBranchIds,
                primary_branch_id: inviteBranchIds[0] ?? null,
                license_number: inviteRole === 'doctor' && inviteLicenseNumber ? inviteLicenseNumber : undefined,
                specialization: inviteRole === 'doctor' ? inviteSpecialization : undefined,
            });

            if (res.data?.success) {
                setInviteEmail('');
                setInviteFirstName('');
                setInviteLastName('');
                setInviteLicenseNumber('');
                setModalError(null);
                onSuccess(res.data.message || 'Workforce invitation sent.', res.data.accept_url ?? null);
                onClose();
            }
        } catch (err: unknown) {
            const errorMsg = extractAxiosError(err, 'Failed to send workforce invitation.');
            setModalError(errorMsg);
            onError(errorMsg);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Invite Clinic Team Member"
            subtitle="Sends a 7-day, single-use workforce invitation bound to central practice identity."
            size="lg"
            testId="invite-team-modal"
            closeOnBackdropClick={!isSubmitting}
            closeOnEscape={!isSubmitting}
            panelClassName="max-h-[90vh] overflow-y-auto"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">First Name *</label>
                            <input
                                type="text"
                                required
                                data-testid="input-invite-first-name"
                                value={inviteFirstName}
                                onChange={(e) => setInviteFirstName(e.target.value)}
                                placeholder="e.g. Camille"
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Last Name *</label>
                            <input
                                type="text"
                                required
                                data-testid="input-invite-last-name"
                                value={inviteLastName}
                                onChange={(e) => setInviteLastName(e.target.value)}
                                placeholder="e.g. Mendoza"
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                            Workforce Email Address *
                        </label>
                        <input
                            type="email"
                            required
                            data-testid="input-invite-email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            placeholder="camille.mendoza@clinic.com"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono"
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Clinic Role *</label>
                            <select
                                data-testid="select-invite-role"
                                value={inviteRole}
                                onChange={(e) => {
                                    const r = e.target.value as 'doctor' | 'staff' | 'admin' | 'branch_admin';
                                    setInviteRole(r);
                                    if (r === 'doctor') setInviteStaffCategory('dentist');
                                    else if (r === 'admin' || r === 'branch_admin') setInviteStaffCategory('clinic_manager');
                                    else setInviteStaffCategory('receptionist');
                                }}
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                            >
                                <option value="staff">Clinic Support Staff</option>
                                <option value="doctor">Doctor / Dentist</option>
                                {allowAdminRoles && (
                                    <>
                                        <option value="branch_admin">Branch Manager</option>
                                        <option value="admin">Clinic Administrator</option>
                                    </>
                                )}
                            </select>
                        </div>

                        {inviteRole === 'staff' && (
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Staff Category *
                                </label>
                                <select
                                    data-testid="select-invite-staff-category"
                                    value={inviteStaffCategory}
                                    onChange={(e) => setInviteStaffCategory(e.target.value)}
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                >
                                    <option value="receptionist">Receptionist / Front Desk</option>
                                    <option value="dental_assistant">Dental Assistant</option>
                                    <option value="administrative_staff">Administrative / Billing Staff</option>
                                </select>
                            </div>
                        )}
                    </div>

                    {inviteRole === 'doctor' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-amber-50/60 border border-amber-200">
                            <div>
                                <label className="block text-[11px] font-bold text-amber-900 uppercase mb-1">
                                    PRC License # (Unverified until Admin Review)
                                </label>
                                <input
                                    type="text"
                                    data-testid="input-invite-license"
                                    value={inviteLicenseNumber}
                                    onChange={(e) => setInviteLicenseNumber(e.target.value)}
                                    placeholder="PRC-DENT-009911"
                                    className="w-full px-3 py-1.5 border border-amber-300 rounded-lg text-xs font-mono bg-white"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-amber-900 uppercase mb-1">
                                    Specialization
                                </label>
                                <input
                                    type="text"
                                    value={inviteSpecialization}
                                    onChange={(e) => setInviteSpecialization(e.target.value)}
                                    className="w-full px-3 py-1.5 border border-amber-300 rounded-lg text-xs bg-white"
                                />
                            </div>
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5">
                            Authorized Clinic Branches *
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {branches.map((b) => {
                                const checked = inviteBranchIds.includes(b.id);
                                return (
                                    <label
                                        key={b.id}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                                            checked
                                                ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                                : 'bg-white border-slate-200 text-slate-600'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setInviteBranchIds([...inviteBranchIds, b.id]);
                                                } else {
                                                    setInviteBranchIds(inviteBranchIds.filter((id) => id !== b.id));
                                                }
                                            }}
                                            className="rounded text-emerald-600"
                                        />
                                        <span>{b.name}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    {modalError && (
                        <div
                            data-testid="invite-modal-error"
                            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex items-center gap-2"
                        >
                            <i className="bi bi-exclamation-triangle-fill text-rose-600 shrink-0" aria-hidden="true" />
                            <span>{modalError}</span>
                        </div>
                    )}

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
                            data-testid="btn-submit-invitation"
                            disabled={isSubmitting || inviteBranchIds.length === 0}
                            className="px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
                        >
                            {isSubmitting ? 'Sending Invitation...' : 'Send Workforce Invitation'}
                        </button>
                    </div>
                </form>
        </Modal>
    );
};

