import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Button } from '@/Components/ui/Button';
import { Drawer } from '@/Components/ui/Drawer';
import type { FoundationBranch, FoundationMember, SeatGovernanceProps } from './types';

interface MemberDetailDrawerProps {
    member: FoundationMember | null;
    currentUserId?: number | null;
    branches: FoundationBranch[];
    seatGovernance?: SeatGovernanceProps | null;
    isReadOnly?: boolean;
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

export const MemberDetailDrawer: React.FC<MemberDetailDrawerProps> = ({
    member,
    currentUserId,
    branches,
    seatGovernance,
    isReadOnly = false,
    onClose,
    onSuccess,
    onError,
}) => {
    const [editFirstName, setEditFirstName] = useState('');
    const [editLastName, setEditLastName] = useState('');
    const [editEmail, setEditEmail] = useState('');
    const [editPhone, setEditPhone] = useState('');
    const [editWorkforceCode, setEditWorkforceCode] = useState('');
    const [editRole, setEditRole] = useState('staff');
    const [editStaffCategory, setEditStaffCategory] = useState('receptionist');
    const [editOperationalPreset, setEditOperationalPreset] = useState('doctor_only');
    const [editBranchIds, setEditBranchIds] = useState<number[]>([]);
    const [editPrimaryBranchId, setEditPrimaryBranchId] = useState<number | null>(null);
    const [editCapabilityOverrides, setEditCapabilityOverrides] = useState<Record<string, boolean>>({});
    const [suspensionReason, setSuspensionReason] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isResettingPassword, setIsResettingPassword] = useState(false);
    const [passwordResetMessage, setPasswordResetMessage] = useState<string | null>(null);
    const [passwordResetError, setPasswordResetError] = useState<string | null>(null);

    useEffect(() => {
        if (!member) return;
        setEditFirstName(member.first_name ?? member.name.split(' ')[0] ?? '');
        setEditLastName(member.last_name ?? member.name.split(' ').slice(1).join(' ') ?? '');
        setEditEmail(member.email ?? '');
        setEditPhone(member.phone ?? '');
        setEditWorkforceCode(member.workforce_code ?? '');
        setEditRole(member.tenant_role);
        setEditStaffCategory(member.staff_category ?? 'receptionist');
        setEditOperationalPreset(member.operational_preset || (member.tenant_role === 'doctor' ? 'doctor_only' : 'team_based'));
        setEditBranchIds(member.assigned_branch_ids ?? []);
        setEditPrimaryBranchId(member.primary_branch_id ?? member.assigned_branch_ids?.[0] ?? null);
        setEditCapabilityOverrides(member.capability_overrides ?? {});
        setSuspensionReason(member.suspension_reason ?? '');
        setPasswordResetMessage(null);
        setPasswordResetError(null);
        setIsResettingPassword(false);
    }, [member]);

    const handleResetPassword = async () => {
        if (!member) return;
        setIsResettingPassword(true);
        setPasswordResetMessage(null);
        setPasswordResetError(null);
        try {
            const res = await axios.post(`/app/foundation/members/${member.user_id}/reset-password`);
            if (res.data?.success) {
                setPasswordResetMessage(res.data.message || 'Password reset link sent successfully.');
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            setPasswordResetError(msg || 'Failed to initiate password reset.');
        } finally {
            setIsResettingPassword(false);
        }
    };

    const handleSaveMember = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!member) return;
        setIsSubmitting(true);
        try {
            const payload: Record<string, unknown> = {
                first_name: editFirstName,
                last_name: editLastName,
                email: editEmail.trim(),
                phone: editPhone || null,
                workforce_code: editWorkforceCode || null,
                staff_category: editStaffCategory,
                primary_branch_id: editPrimaryBranchId,
                branch_ids: editBranchIds,
                operational_preset: editOperationalPreset,
            };

            if (member.user_id !== currentUserId) {
                payload.role = editRole;
                payload.capability_overrides = editCapabilityOverrides;
            }

            const res = await axios.patch(`/app/foundation/members/${member.user_id}`, payload);
            if (res.data?.success) {
                onClose();
                onSuccess(res.data.message || 'Team member updated.');
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            onError(msg || 'Failed to update team member.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleLifecycleAction = async (action: 'suspend' | 'restore' | 'revoke') => {
        if (!member) return;
        setIsSubmitting(true);
        try {
            const res =
                action === 'suspend'
                    ? await axios.post(`/app/foundation/members/${member.user_id}/suspend`, {
                          reason: suspensionReason || 'Suspended by Clinic Administration',
                      })
                    : await axios.post(`/app/foundation/members/${member.user_id}/${action}`);
            if (res.data?.success) {
                onClose();
                onSuccess(res.data.message || `Member ${action} completed.`);
            }
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            onError(msg || `Failed to ${action} member.`);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Drawer
            isOpen={Boolean(member)}
            onClose={onClose}
            title={member ? member.name : 'Team Member'}
            subtitle={member?.email ?? ''}
            footer={
                member ? (
                    <div className="flex items-center justify-between w-full gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                            {!isReadOnly && member.user_id !== currentUserId && (
                                <>
                                    {member.status === 'active' ? (
                                        <button
                                            type="button"
                                            data-testid={`btn-suspend-member-${member.user_id}`}
                                            disabled={isSubmitting}
                                            onClick={() => handleLifecycleAction('suspend')}
                                            className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold cursor-pointer"
                                        >
                                            Suspend Access
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            data-testid={`btn-restore-member-${member.user_id}`}
                                            disabled={isSubmitting}
                                            onClick={() => handleLifecycleAction('restore')}
                                            className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold cursor-pointer"
                                        >
                                            Restore Access
                                        </button>
                                    )}
                                    {member.status !== 'inactive' && (
                                        <button
                                            type="button"
                                            data-testid={`btn-revoke-member-${member.user_id}`}
                                            disabled={isSubmitting}
                                            onClick={() => handleLifecycleAction('revoke')}
                                            className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                                        >
                                            Revoke Membership
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button variant="outline" onClick={onClose}>
                                Cancel
                            </Button>
                            {!isReadOnly && (
                                <button
                                    type="button"
                                    data-testid="btn-save-member-drawer"
                                    disabled={isSubmitting}
                                    onClick={() => handleSaveMember()}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save Changes'}
                                </button>
                            )}
                        </div>
                    </div>
                ) : undefined
            }
        >
            {member && (
                <form onSubmit={handleSaveMember} className="space-y-5 text-xs" data-testid="member-detail-drawer">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">First Name</label>
                            <input
                                type="text"
                                data-testid="input-member-first-name"
                                disabled={isReadOnly}
                                value={editFirstName}
                                onChange={(e) => setEditFirstName(e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Last Name</label>
                            <input
                                type="text"
                                data-testid="input-member-last-name"
                                disabled={isReadOnly}
                                value={editLastName}
                                onChange={(e) => setEditLastName(e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Email Address</label>
                            <input
                                type="email"
                                data-testid="input-member-email"
                                disabled={isReadOnly}
                                value={editEmail}
                                onChange={(e) => setEditEmail(e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Phone</label>
                            <input
                                type="text"
                                data-testid="input-member-phone"
                                disabled={isReadOnly}
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                        <div className="col-span-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Workforce Code</label>
                            <input
                                type="text"
                                data-testid="input-member-workforce-code"
                                disabled={isReadOnly}
                                value={editWorkforceCode}
                                onChange={(e) => setEditWorkforceCode(e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Administrative / Clinical Role
                            </label>
                            <select
                                data-testid="select-member-role"
                                disabled={isReadOnly || member.user_id === currentUserId}
                                value={editRole}
                                onChange={(e) => {
                                    const nextRole = e.target.value;
                                    setEditRole(nextRole);
                                    if (nextRole === 'staff') setEditStaffCategory('receptionist');
                                    else if (nextRole === 'doctor') setEditStaffCategory('dentist');
                                    else if (nextRole === 'admin' || nextRole === 'branch_admin') setEditStaffCategory('clinic_manager');
                                    else if (nextRole === 'org_owner') setEditStaffCategory('clinic_owner');
                                }}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs disabled:bg-slate-100"
                            >
                                <option value="staff">Receptionist</option>
                                <option value="doctor">Doctor / Dentist</option>
                                <option value="branch_admin">Branch Manager</option>
                                <option value="admin">Clinic Administrator</option>
                                <option value="org_owner">Clinic Owner</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Staff Category
                            </label>
                            <select
                                data-testid="select-member-staff-category"
                                disabled={isReadOnly}
                                value={editStaffCategory}
                                onChange={(e) => setEditStaffCategory(e.target.value)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                            >
                                <option value="receptionist">Receptionist</option>
                                <option value="dentist">Dentist</option>
                                <option value="clinic_manager">Clinic / Branch Manager</option>
                                <option value="clinic_owner">Clinic Owner</option>
                            </select>
                        </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Operational Role Preset
                        </label>
                        <select
                            data-testid="select-operational-preset"
                            disabled={isReadOnly}
                            value={editOperationalPreset}
                            onChange={(e) => {
                                const nextPreset = e.target.value;
                                setEditOperationalPreset(nextPreset);
                                if (nextPreset === 'all_in_one' && editRole === 'doctor') {
                                    setEditCapabilityOverrides({
                                        ...editCapabilityOverrides,
                                        'queue.view': true,
                                        'queue.manage': true,
                                        'patients.create': true,
                                        'patients.edit': true,
                                        'appointments.create': true,
                                        'appointments.reschedule': true,
                                        'appointments.cancel': true,
                                        'billing.view': true,
                                        'billing.write': true,
                                        'billing.process_payment': true,
                                        'reminders.manage': true,
                                        'reminders.email': true,
                                    });
                                } else if (nextPreset === 'doctor_only' && editRole === 'doctor') {
                                    setEditCapabilityOverrides({
                                        ...editCapabilityOverrides,
                                        'queue.manage': false,
                                        'billing.write': false,
                                        'billing.process_payment': false,
                                    });
                                }
                            }}
                            className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-white font-medium"
                        >
                            {editRole === 'doctor' ? (
                                <>
                                    <option value="all_in_one">Solo Practice / All-in-One (Reception + Queue + Clinical + POS Billing)</option>
                                    <option value="doctor_only">Doctor Only (Strictly Clinical Practice)</option>
                                    <option value="custom">Custom Delegated Capabilities</option>
                                </>
                            ) : (
                                <>
                                    <option value="team_based">Team-Based Practice (Front Desk &amp; Clinic Support)</option>
                                    <option value="reception_only">Reception &amp; POS Cashier Only</option>
                                    <option value="custom">Custom Delegated Capabilities</option>
                                </>
                            )}
                        </select>
                        <div className="mt-1.5 p-2 rounded-lg bg-teal-50 border border-teal-100 text-[11px] text-teal-900">
                            {editOperationalPreset === 'all_in_one' ? (
                                <span>
                                    <strong>All-in-One Doctor:</strong> Enables patient walk-in admittance, live queue Calling Next, calendar booking &amp; rescheduling, follow-up recalls, and routine billing collections through one account.
                                </span>
                            ) : editOperationalPreset === 'doctor_only' ? (
                                <span>
                                    <strong>Doctor Only:</strong> Focuses strictly on clinical encounters, SOAP notes, and odontogram. Reception and billing writes are restricted.
                                </span>
                            ) : (
                                <span>
                                    <strong>Custom Mode:</strong> Operational capabilities are fine-tuned individually per employee and operational branch.
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600">
                            Permitted Operational Branches &amp; Primary Branch
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {branches.map((b) => {
                                const checked = editBranchIds.includes(b.id);
                                return (
                                    <label
                                        key={b.id}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                                            checked
                                                ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                                                : 'bg-white border-slate-200 text-slate-600'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            disabled={isReadOnly}
                                            checked={checked}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setEditBranchIds([...editBranchIds, b.id]);
                                                } else {
                                                    setEditBranchIds(editBranchIds.filter((id) => id !== b.id));
                                                }
                                            }}
                                        />
                                        <span>{b.name}</span>
                                    </label>
                                );
                            })}
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mt-2 mb-1">
                                Primary Default Branch
                            </label>
                            <select
                                disabled={isReadOnly}
                                value={editPrimaryBranchId ?? ''}
                                onChange={(e) => setEditPrimaryBranchId(e.target.value ? Number(e.target.value) : null)}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                            >
                                {branches
                                    .filter((b) => editBranchIds.includes(b.id))
                                    .map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                            </select>
                        </div>
                    </div>

                    {seatGovernance?.delegable_capabilities && member.user_id !== currentUserId && (
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-600">
                                Individual Delegable Capability Overrides (Non-Clinical)
                            </label>
                            <p className="text-[11px] text-slate-500">
                                Grant or restrict specific reception, billing, or reporting permissions for this team member. Clinical signing is never delegable to non-dentists.
                            </p>
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                                {seatGovernance.delegable_capabilities.map((cap) => {
                                    const currentVal = editCapabilityOverrides[cap.key];
                                    const isEffective = member.effective_capabilities?.includes(cap.key) ?? false;
                                    const checked = currentVal !== undefined ? currentVal : isEffective;
                                    return (
                                        <label
                                            key={cap.key}
                                            className="flex items-center justify-between p-2 rounded-lg border border-slate-100 hover:bg-slate-50 cursor-pointer"
                                        >
                                            <div>
                                                <div className="font-semibold text-slate-800">{cap.label}</div>
                                                <div className="text-[10px] font-mono text-slate-400">{cap.key}</div>
                                            </div>
                                            <input
                                                type="checkbox"
                                                disabled={isReadOnly}
                                                data-testid={`cap-toggle-${cap.key}`}
                                                checked={checked}
                                                onChange={(e) =>
                                                    setEditCapabilityOverrides({
                                                        ...editCapabilityOverrides,
                                                        [cap.key]: e.target.checked,
                                                    })
                                                }
                                                className="rounded text-emerald-600"
                                            />
                                        </label>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="pt-3 border-t border-slate-100 space-y-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600">
                            Authentication &amp; Password Management
                        </label>
                        {member.is_oidc_only ? (
                            <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-900 space-y-1" data-testid="oidc-member-notice">
                                <div className="flex items-center gap-1.5 font-bold text-sky-950">
                                    <span className="inline-block w-2 h-2 rounded-full bg-sky-500" />
                                    External Identity Provider Account (Xoftware X)
                                </div>
                                <p className="text-sky-800 leading-relaxed">
                                    This team member authenticates exclusively using Xoftware X Single Sign-On. They do not have a local DENTRA password, and credentials cannot be reset from this clinic panel. Instruct the employee to recover or update their credentials directly at Xoftware X.
                                </p>
                            </div>
                        ) : (
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2" data-testid="local-member-password-management">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div>
                                        <div className="font-semibold text-slate-800">Local DENTRA Password</div>
                                        <div className="text-[11px] text-slate-500">
                                            Send a secure password reset link to <span className="font-mono text-slate-700">{member.email}</span> (valid for 60 minutes).
                                        </div>
                                    </div>
                                    {!isReadOnly && (
                                        <button
                                            type="button"
                                            data-testid={`btn-reset-password-${member.user_id}`}
                                            disabled={isResettingPassword || isSubmitting}
                                            onClick={handleResetPassword}
                                            className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold disabled:opacity-50"
                                        >
                                            {isResettingPassword ? 'Sending...' : 'Send Password Reset'}
                                        </button>
                                    )}
                                </div>
                                {passwordResetMessage && (
                                    <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium" data-testid="password-reset-success">
                                        {passwordResetMessage}
                                    </div>
                                )}
                                {passwordResetError && (
                                    <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium" data-testid="password-reset-error">
                                        {passwordResetError}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {member.recent_activity && member.recent_activity.length > 0 && (
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-600">
                                Recent Audit Activity
                            </label>
                            <div className="space-y-1">
                                {member.recent_activity.map((act) => (
                                    <div key={act.id} className="flex items-center justify-between text-[11px] py-1 border-b border-slate-50">
                                        <span className="font-mono font-semibold text-slate-700">{act.action}</span>
                                        <span className="text-slate-400">
                                            {act.created_at ? new Date(act.created_at).toLocaleString() : ''}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </form>
            )}
        </Drawer>
    );
};

