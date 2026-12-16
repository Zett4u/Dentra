import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Button } from '@/Components/ui/Button';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { Drawer } from '@/Components/ui/Drawer';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { CLINIC_ROLE_CHOICES, parseClinicRoleValue, resolveClinicRoleValue } from '@/lib/roleLabels';
import { resolveDentistStandingBadge, type CustomRoleSummary, type FoundationBranch, type FoundationDentist, type FoundationMember, type SeatGovernanceProps } from './types';

interface MemberDetailDrawerProps {
    member: FoundationMember | null;
    dentist?: FoundationDentist | null;
    currentUserId?: number | null;
    branches: FoundationBranch[];
    seatGovernance?: SeatGovernanceProps | null;
    customRoles?: CustomRoleSummary[];
    isReadOnly?: boolean;
    canManageTeam?: boolean;
    canManageLifecycle?: boolean;
    canManageRoles?: boolean;
    isCurrentUserOwner?: boolean;
    canVerifyDoctors?: boolean;
    canManageSchedules?: boolean;
    onEditCredentials?: (d: FoundationDentist) => void;
    onVerifyDoctor?: (d: FoundationDentist) => void;
    onRejectDoctor?: (d: FoundationDentist) => void;
    onRevokeDoctor?: (d: FoundationDentist) => void;
    onConfigureSchedule?: (subject: FoundationDentist | FoundationMember) => void;
    onClose: () => void;
    onSuccess: (message: string) => void;
    onError: (message: string) => void;
}

export const MemberDetailDrawer: React.FC<MemberDetailDrawerProps> = ({
    member,
    dentist = null,
    currentUserId,
    branches,
    seatGovernance,
    customRoles = [],
    isReadOnly = false,
    canManageTeam = true,
    canManageLifecycle = true,
    canManageRoles = true,
    isCurrentUserOwner = true,
    canVerifyDoctors = false,
    canManageSchedules = false,
    onEditCredentials,
    onVerifyDoctor,
    onRejectDoctor,
    onRevokeDoctor,
    onConfigureSchedule,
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
    const [editCustomRoleId, setEditCustomRoleId] = useState<number | null>(null);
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
        const initialChoice = parseClinicRoleValue(
            resolveClinicRoleValue(member.tenant_role, member.staff_category)
        );
        setEditRole(initialChoice.role);
        setEditStaffCategory(initialChoice.staffCategory);
        setEditCustomRoleId(member.custom_role_id ?? null);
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

    const isSelf = Boolean(member && currentUserId != null && member.user_id === currentUserId);
    const canEditAdminFields = !isReadOnly && !isSelf && canManageTeam && (member?.tenant_role !== 'org_owner' || isCurrentUserOwner);
    const canSaveProfile = !isReadOnly && (isSelf || canEditAdminFields);
    const canRunLifecycleActions =
        !isReadOnly &&
        !isSelf &&
        canManageLifecycle &&
        (member?.tenant_role !== 'org_owner' || isCurrentUserOwner);

    const handleSaveMember = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!member || !canSaveProfile) return;
        setIsSubmitting(true);
        try {
            // Keep self-service profile updates isolated from role/preset/branch/override governance fields to avoid 403 self-escalation.
            const payload: Record<string, unknown> = {
                first_name: editFirstName,
                last_name: editLastName,
                email: editEmail.trim(),
                phone: editPhone || null,
                workforce_code: editWorkforceCode || null,
            };

            if (canEditAdminFields) {
                payload.role = editRole;
                payload.staff_category = editStaffCategory;
                payload.custom_role_id = editCustomRoleId;
                payload.primary_branch_id = editPrimaryBranchId;
                payload.branch_ids = editBranchIds;
                payload.operational_preset = editOperationalPreset;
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
                    <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between w-full gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                            {canRunLifecycleActions && (
                                <>
                                    {member.status === 'active' ? (
                                        <button
                                            type="button"
                                            data-testid={`btn-suspend-member-${member.user_id}`}
                                            disabled={isSubmitting}
                                            onClick={() => handleLifecycleAction('suspend')}
                                            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold cursor-pointer whitespace-nowrap"
                                        >
                                            Suspend Access
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            data-testid={`btn-restore-member-${member.user_id}`}
                                            disabled={isSubmitting}
                                            onClick={() => handleLifecycleAction('restore')}
                                            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold cursor-pointer whitespace-nowrap"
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
                                            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer whitespace-nowrap"
                                        >
                                            Revoke Membership
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                            <Button variant="outline" onClick={onClose}>
                                Cancel
                            </Button>
                            {canSaveProfile && (
                                <button
                                    type="button"
                                    data-testid="btn-save-member-drawer"
                                    disabled={isSubmitting}
                                    onClick={() => handleSaveMember()}
                                    className="min-h-[40px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] text-white text-xs font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
                <form onSubmit={handleSaveMember} className="space-y-6 text-xs" data-testid="member-detail-drawer">
                    {/* 1. Personal Information */}
                    <section aria-labelledby="drawer-sec-personal" className="space-y-3">
                        <h3 id="drawer-sec-personal" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                            Personal Information
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">First Name</label>
                                <input
                                    type="text"
                                    data-testid="input-member-first-name"
                                    disabled={isReadOnly}
                                    value={editFirstName}
                                    onChange={(e) => setEditFirstName(e.target.value)}
                                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Last Name</label>
                                <input
                                    type="text"
                                    data-testid="input-member-last-name"
                                    disabled={isReadOnly}
                                    value={editLastName}
                                    onChange={(e) => setEditLastName(e.target.value)}
                                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email Address</label>
                                <input
                                    type="email"
                                    data-testid="input-member-email"
                                    disabled={isReadOnly}
                                    value={editEmail}
                                    onChange={(e) => setEditEmail(e.target.value)}
                                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Phone</label>
                                <input
                                    type="text"
                                    data-testid="input-member-phone"
                                    disabled={isReadOnly}
                                    value={editPhone}
                                    onChange={(e) => setEditPhone(e.target.value)}
                                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                />
                            </div>
                            <div className="sm:col-span-2">
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Workforce Code</label>
                                <input
                                    type="text"
                                    data-testid="input-member-workforce-code"
                                    disabled={isReadOnly}
                                    value={editWorkforceCode}
                                    onChange={(e) => setEditWorkforceCode(e.target.value)}
                                    className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                                />
                            </div>
                        </div>
                    </section>

                    {/* 2. Employment & Account Status */}
                    <section aria-labelledby="drawer-sec-employment" className="pt-4 border-t border-slate-200/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <h3 id="drawer-sec-employment" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                                Employment &amp; Account Status
                            </h3>
                            <StatusBadge
                                tone={member.status === 'active' ? 'success' : member.status === 'suspended' ? 'warning' : 'danger'}
                                dot
                                size="sm"
                            >
                                {member.status.charAt(0).toUpperCase() + member.status.slice(1)}
                            </StatusBadge>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                            <div>
                                <span className="block text-[10px] font-semibold uppercase text-slate-400">Account Sign-In Method</span>
                                <span className="font-semibold text-slate-800">
                                    {member.is_oidc_only ? 'Xoftware X Single Sign-On' : 'Local Clinic Password'}
                                </span>
                            </div>
                            <div>
                                <span className="block text-[10px] font-semibold uppercase text-slate-400">Membership Joined</span>
                                <span className="font-semibold text-slate-800">
                                    {member.joined_at ? new Date(member.joined_at).toLocaleDateString() : 'Active directory member'}
                                </span>
                            </div>
                            {member.status === 'suspended' && member.suspension_reason && (
                                <div className="sm:col-span-2 pt-1.5 border-t border-slate-200/70 text-amber-800">
                                    <span className="font-semibold">Suspension Note:</span> {member.suspension_reason}
                                </div>
                            )}
                        </div>
                    </section>

                    {/* 3. Operational Role & Branch Assignment */}
                    <section aria-labelledby="drawer-sec-role" className="pt-4 border-t border-slate-200/80 space-y-4">
                        <h3 id="drawer-sec-role" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                            Operational Role &amp; Branch Assignment
                        </h3>

                        <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Clinic Role
                            </label>
                            <CustomSelect
                                dataTestId="select-member-role"
                                disabled={!canEditAdminFields}
                                value={resolveClinicRoleValue(editRole, editStaffCategory)}
                                onChange={(val) => {
                                    const choice = parseClinicRoleValue(val);
                                    setEditRole(choice.role);
                                    setEditStaffCategory(choice.staffCategory);
                                }}
                                ariaLabel="Clinic Role"
                                sheetTitle="Select Clinic Role"
                                triggerClassName="rounded-lg min-h-[38px]"
                                options={CLINIC_ROLE_CHOICES.filter(
                                    (choice) =>
                                        choice.value === resolveClinicRoleValue(editRole, editStaffCategory) ||
                                        ((!choice.isOwnerOnly || isCurrentUserOwner) && (!choice.isAdminOnly || canManageRoles))
                                ).map((choice) => ({
                                    value: choice.value,
                                    label: choice.label,
                                }))}
                            />
                        </div>

                        {(customRoles.length > 0 || editCustomRoleId !== null) && (
                            <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                    Custom Checklist Role (Optional Composition)
                                </label>
                                <CustomSelect
                                    dataTestId="select-custom-role"
                                    disabled={!canEditAdminFields}
                                    value={editCustomRoleId !== null ? String(editCustomRoleId) : ''}
                                    onChange={(val) => setEditCustomRoleId(val ? Number(val) : null)}
                                    ariaLabel="Custom Checklist Role"
                                    sheetTitle="Select Custom Checklist Role"
                                    triggerClassName="rounded-lg min-h-[38px]"
                                    options={[
                                        { value: '', label: 'None (Base role & individual overrides only)' },
                                        ...customRoles
                                            .filter((r) => r.status === 'active' || r.id === editCustomRoleId)
                                            .map((r) => ({
                                                value: String(r.id),
                                                label:
                                                    r.status === 'archived'
                                                        ? `${r.name} (Archived — not enforced)`
                                                        : `${r.name} (${r.permissions.length} perms)`,
                                            })),
                                    ]}
                                />
                                <p className="text-[10.5px] text-slate-500 mt-1">
                                    Composes additional non-governance permissions on top of the Base Role. Individual restrictions below still win.
                                </p>
                            </div>
                        )}

                        <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Operational Role Preset
                            </label>
                            <CustomSelect
                                dataTestId="select-operational-preset"
                                disabled={!canEditAdminFields}
                                value={editOperationalPreset}
                                onChange={(nextPreset) => {
                                    setEditOperationalPreset(nextPreset);
                                    if (nextPreset === 'all_in_one') {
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
                                ariaLabel="Operational Role Preset"
                                sheetTitle="Operational Role Preset"
                                triggerClassName="rounded-lg min-h-[38px]"
                                options={
                                    editRole === 'doctor'
                                        ? [
                                              { value: 'all_in_one', label: 'All-in-One Dentist (Reception + Queue + Clinical Workflow + POS Billing)' },
                                              { value: 'doctor_only', label: 'Doctor Only (Strictly Clinical Practice)' },
                                              { value: 'custom', label: 'Custom Delegated Capabilities' },
                                          ]
                                        : ['org_owner', 'admin', 'branch_admin'].includes(editRole)
                                          ? [
                                                { value: 'all_in_one', label: 'All-in-One Access (Admin + Reception + Clinical Preparation + Billing)' },
                                                { value: 'team_based', label: 'Team-Based Practice (Administration Only)' },
                                                { value: 'reception_only', label: 'Reception & POS Cashier Only' },
                                                { value: 'custom', label: 'Custom Delegated Capabilities' },
                                            ]
                                          : [
                                                { value: 'team_based', label: 'Team-Based Practice (Front Desk & Clinic Support)' },
                                                { value: 'reception_only', label: 'Reception & POS Cashier Only' },
                                                { value: 'custom', label: 'Custom Delegated Capabilities' },
                                            ]
                                }
                            />
                            <div className="mt-1.5 p-2.5 rounded-lg bg-teal-50/80 border border-teal-200/70 text-[11px] text-teal-900 leading-relaxed">
                                {editOperationalPreset === 'all_in_one' ? (
                                    <span>
                                        <strong>All-in-One Workflow:</strong> Enables clinical workflow preparation, queue calling, calendar booking, recalls, and routine billing on one account. Clinical signing &amp; prescribing still require verified PRC credentials.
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

                        <div className="space-y-2">
                            <label className="block text-[11px] font-semibold text-slate-600">
                                Permitted Operational Branches
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {branches.map((b) => {
                                    const checked = editBranchIds.includes(b.id);
                                    return (
                                        <label
                                            key={b.id}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                                                checked
                                                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                disabled={!canEditAdminFields}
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
                                <label className="block text-[11px] font-semibold text-slate-600 mt-2 mb-1">
                                    Primary Default Branch
                                </label>
                                <CustomSelect
                                    disabled={!canEditAdminFields}
                                    value={editPrimaryBranchId !== null ? String(editPrimaryBranchId) : ''}
                                    onChange={(val) => setEditPrimaryBranchId(val ? Number(val) : null)}
                                    ariaLabel="Primary Default Branch"
                                    sheetTitle="Primary Default Branch"
                                    triggerClassName="rounded-lg min-h-[38px]"
                                    options={branches
                                        .filter((b) => editBranchIds.includes(b.id))
                                        .map((b) => ({
                                            value: String(b.id),
                                            label: b.name,
                                        }))}
                                />
                            </div>
                        </div>

                        {seatGovernance?.delegable_capabilities && canEditAdminFields && (() => {
                            const selectedCustomRole = customRoles.find((r) => r.id === editCustomRoleId && r.status === 'active') ?? null;
                            const overrideEntries = Object.entries(editCapabilityOverrides);
                            const additionsCount = overrideEntries.filter(([, v]) => v === true).length;
                            const restrictionsCount = overrideEntries.filter(([, v]) => v === false).length;
                            const clinicalPrepGroup = seatGovernance.capability_groups?.find((g) => g.clinical_workflow) ?? null;

                            return (
                            <div className="space-y-2.5 pt-2 border-t border-slate-100">
                                <label className="block text-[11px] font-semibold text-slate-600">
                                    Individual Permission Additions &amp; Restrictions
                                </label>
                                <div
                                    data-testid="member-effective-permissions-summary"
                                    className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[10.5px] text-slate-600"
                                >
                                    <span>
                                        Custom Role:{' '}
                                        <strong className="text-slate-900">
                                            {selectedCustomRole ? `${selectedCustomRole.name} (${selectedCustomRole.permissions.length})` : 'None'}
                                        </strong>
                                    </span>
                                    <span className="text-slate-300">|</span>
                                    <span className="text-emerald-700 font-semibold">+{additionsCount} added</span>
                                    <span className="text-rose-700 font-semibold">−{restrictionsCount} restricted</span>
                                </div>
                                <p className="text-[11px] text-slate-500">
                                    Restrictions (&minus;) override both Base Role and Custom Role permissions and persist across role changes. Clinical signing is never delegable.
                                </p>
                                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                                    {seatGovernance.delegable_capabilities.map((cap) => {
                                        const currentVal = editCapabilityOverrides[cap.key];
                                        const isFromCustomRole = selectedCustomRole?.permissions.includes(cap.key) ?? false;
                                        const isEffective = member.effective_capabilities?.includes(cap.key) ?? false;
                                        const checked = currentVal !== undefined ? currentVal : (isFromCustomRole || isEffective);
                                        return (
                                            <div
                                                key={cap.key}
                                                className="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200/70 hover:bg-slate-50"
                                            >
                                                <label className="min-w-0 flex-1 cursor-pointer">
                                                    <div className="font-semibold text-slate-800 truncate flex items-center gap-1.5">
                                                        <span>{cap.label}</span>
                                                        {currentVal === true && (
                                                            <span className="text-[9.5px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">+ Added</span>
                                                        )}
                                                        {currentVal === false && (
                                                            <span className="text-[9.5px] px-1 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">− Restricted</span>
                                                        )}
                                                        {currentVal === undefined && isFromCustomRole && (
                                                            <span className="text-[9.5px] px-1 py-0.5 rounded bg-teal-100 text-teal-800 font-bold">Custom Role</span>
                                                        )}
                                                        {currentVal === undefined && !isFromCustomRole && member.capability_sources?.[cap.key] && (() => {
                                                            const src = member.capability_sources[cap.key]?.source;
                                                            if (src === 'role_preset') {
                                                                return <span data-testid={`cap-source-${cap.key}`} className="text-[9.5px] px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">Preset</span>;
                                                            }
                                                            if (src === 'verified_dentist') {
                                                                return <span data-testid={`cap-source-${cap.key}`} className="text-[9.5px] px-1 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold">Verified Dentist</span>;
                                                            }
                                                            if (src === 'branch_override_allow') {
                                                                return <span data-testid={`cap-source-${cap.key}`} className="text-[9.5px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">Branch Allow</span>;
                                                            }
                                                            if (src === 'branch_override_deny' || src === 'tenant_override_deny') {
                                                                return <span data-testid={`cap-source-${cap.key}`} className="text-[9.5px] px-1 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">Explicit Deny</span>;
                                                            }
                                                            return <span data-testid={`cap-source-${cap.key}`} className="text-[9.5px] px-1 py-0.5 rounded bg-slate-100 text-slate-500 font-medium">Not Granted</span>;
                                                        })()}
                                                    </div>
                                                    <div className="text-[10px] font-mono text-slate-400">{cap.key}</div>
                                                </label>
                                                <div className="flex items-center gap-2 shrink-0">
                                                    {currentVal !== undefined && (
                                                        <button
                                                            type="button"
                                                            data-testid={`cap-reset-${cap.key}`}
                                                            onClick={() => {
                                                                const next = { ...editCapabilityOverrides };
                                                                delete next[cap.key];
                                                                setEditCapabilityOverrides(next);
                                                            }}
                                                            className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                                                        >
                                                            Inherit
                                                        </button>
                                                    )}
                                                    <input
                                                        type="checkbox"
                                                        disabled={!canEditAdminFields}
                                                        data-testid={`cap-toggle-${cap.key}`}
                                                        checked={checked}
                                                        onChange={(e) =>
                                                            setEditCapabilityOverrides({
                                                                ...editCapabilityOverrides,
                                                                [cap.key]: e.target.checked,
                                                            })
                                                        }
                                                        className="rounded text-[#122a50] focus:ring-[#122a50] shrink-0"
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {clinicalPrepGroup && (
                                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                                        <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600">
                                            Clinical Workflow Restrictions (Per-User Revoke Only)
                                        </div>
                                        <div className="grid grid-cols-1 gap-1 max-h-32 overflow-y-auto pr-1">
                                            {clinicalPrepGroup.capabilities.map((cap) => {
                                                const isRestricted = editCapabilityOverrides[cap.key] === false;
                                                return (
                                                    <div
                                                        key={cap.key}
                                                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border border-slate-200/70 bg-slate-50/50"
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="text-[11px] font-semibold text-slate-700 truncate">{cap.label}</div>
                                                            <div className="text-[10px] font-mono text-slate-400">{cap.key}</div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            data-testid={`cap-restrict-${cap.key}`}
                                                            onClick={() => {
                                                                const next = { ...editCapabilityOverrides };
                                                                if (isRestricted) {
                                                                    delete next[cap.key];
                                                                } else {
                                                                    next[cap.key] = false;
                                                                }
                                                                setEditCapabilityOverrides(next);
                                                            }}
                                                            className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer border ${
                                                                isRestricted
                                                                    ? 'bg-rose-100 border-rose-300 text-rose-800'
                                                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                                            }`}
                                                        >
                                                            {isRestricted ? 'Restricted (Clear)' : 'Restrict'}
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                            );
                        })()}
                    </section>

                    {/* 4 & 5. Professional Credentials + Working Hours (Doctors Only) */}
                    {member.tenant_role === 'doctor' && dentist && (() => {
                        const standing = resolveDentistStandingBadge(dentist.verification_status);
                        const primaryBranchName = dentist.primary_branch_id
                            ? branches.find((b) => b.id === dentist.primary_branch_id)?.name ?? '—'
                            : 'Not set';
                        const activeDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
                            .filter((day) => Boolean(dentist.schedules?.[0]?.[`${day}_working` as keyof typeof dentist.schedules[0]]))
                            .map((day) => day.toUpperCase());

                        return (
                            <div
                                className="pt-4 border-t border-slate-200/80 space-y-5"
                                data-testid="drawer-doctor-credentials-section"
                            >
                                {/* 4. Professional Credentials */}
                                <section aria-labelledby="drawer-sec-credentials" className="space-y-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 id="drawer-sec-credentials" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                                            Professional Credentials
                                        </h3>
                                        <StatusBadge tone={standing.tone} dot size="sm">
                                            {standing.label}
                                        </StatusBadge>
                                    </div>
                                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 text-[11px]">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            <div>
                                                <span className="block text-[10px] font-semibold uppercase text-slate-400">PRC License</span>
                                                <span className="font-mono font-semibold text-slate-900">
                                                    {dentist.license_number || 'Pending PRC Submission'}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] font-semibold uppercase text-slate-400">Specialization</span>
                                                <span className="font-semibold text-slate-900">{dentist.specialization || 'General Dentistry'}</span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] font-semibold uppercase text-slate-400">Primary Clinical Branch</span>
                                                <span className="font-semibold text-slate-900">{primaryBranchName}</span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] font-semibold uppercase text-slate-400">Operatory / Chair</span>
                                                <span className="font-semibold text-slate-900">{dentist.chair_assignment || 'Not assigned'}</span>
                                            </div>
                                        </div>
                                        <p className="text-[10.5px] text-slate-500 leading-relaxed border-t border-slate-200/70 pt-2">
                                            PRC standing controls clinical prescribing and chart sign-off independently from employment status and operational permissions.
                                        </p>
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                            {onEditCredentials && (
                                                <button
                                                    type="button"
                                                    data-testid={`drawer-edit-credentials-${member.user_id}`}
                                                    disabled={isReadOnly}
                                                    onClick={() => onEditCredentials(dentist)}
                                                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 font-semibold text-[11px] disabled:opacity-50 cursor-pointer"
                                                >
                                                    Edit Credentials
                                                </button>
                                            )}
                                            {canVerifyDoctors && !isReadOnly && !dentist.is_verified && onVerifyDoctor && (
                                                <button
                                                    type="button"
                                                    data-testid={`drawer-verify-credentials-${member.user_id}`}
                                                    onClick={() => onVerifyDoctor(dentist)}
                                                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold text-[11px] cursor-pointer"
                                                >
                                                    Verify Credentials
                                                </button>
                                            )}
                                            {canVerifyDoctors && !isReadOnly && !dentist.is_verified && onRejectDoctor && (
                                                <button
                                                    type="button"
                                                    data-testid={`drawer-reject-credentials-${member.user_id}`}
                                                    onClick={() => onRejectDoctor(dentist)}
                                                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] cursor-pointer"
                                                >
                                                    Reject Credentials
                                                </button>
                                            )}
                                            {canVerifyDoctors && !isReadOnly && dentist.is_verified && onRevokeDoctor && (
                                                <button
                                                    type="button"
                                                    data-testid={`drawer-revoke-standing-${member.user_id}`}
                                                    onClick={() => onRevokeDoctor(dentist)}
                                                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px] cursor-pointer"
                                                >
                                                    Revoke Standing
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </section>

                                {/* 5. Working Hours */}
                                <section aria-labelledby="drawer-sec-hours" className="pt-4 border-t border-slate-200/80 space-y-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 id="drawer-sec-hours" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                                            Working Hours
                                        </h3>
                                        {onConfigureSchedule && canManageSchedules && (
                                            <button
                                                type="button"
                                                data-testid={`drawer-configure-schedule-${member.user_id}`}
                                                disabled={isReadOnly}
                                                onClick={() => onConfigureSchedule(dentist)}
                                                className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#122a50] font-semibold text-[11px] disabled:opacity-50 cursor-pointer"
                                            >
                                                Configure Working Hours
                                            </button>
                                        )}
                                    </div>
                                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-[11px] text-slate-700">
                                        {activeDays.length > 0 ? (
                                            <span>
                                                <strong className="text-slate-900">Active Schedule Days:</strong> {activeDays.join(', ')}
                                            </span>
                                        ) : (
                                            <span className="text-slate-500 italic">No weekly shift schedule configured yet.</span>
                                        )}
                                    </div>
                                </section>
                            </div>
                        );
                    })()}

                    {/* 6. Account & Administrative Actions */}
                    <section aria-labelledby="drawer-sec-account" className="pt-4 border-t border-slate-200/80 space-y-2.5">
                        <h3 id="drawer-sec-account" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                            Account &amp; Administrative Actions
                        </h3>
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
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-[11px]" data-testid="local-member-password-management">
                                <div>
                                    <div className="font-semibold text-slate-900 text-xs">Local DENTRA Password</div>
                                    <div className="text-[11px] text-slate-600 mt-0.5">
                                        Send a secure password reset link to <span className="font-mono text-slate-800">{member.email}</span> (valid for 60 minutes).
                                    </div>
                                </div>
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        data-testid={`btn-reset-password-${member.user_id}`}
                                        disabled={isResettingPassword || isSubmitting}
                                        onClick={handleResetPassword}
                                        className="w-full sm:w-auto min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#122a50] text-xs font-bold transition disabled:opacity-50 cursor-pointer shadow-2xs"
                                    >
                                        {isResettingPassword ? 'Sending...' : 'Send Password Reset'}
                                    </button>
                                )}
                                {passwordResetMessage && (
                                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium" data-testid="password-reset-success">
                                        {passwordResetMessage}
                                    </div>
                                )}
                                {passwordResetError && (
                                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium" data-testid="password-reset-error">
                                        {passwordResetError}
                                    </div>
                                )}
                            </div>
                        )}
                    </section>

                    {member.recent_activity && member.recent_activity.length > 0 && (
                        <section aria-labelledby="drawer-sec-audit" className="pt-4 border-t border-slate-200/80 space-y-2">
                            <h3 id="drawer-sec-audit" className="text-[11px] font-bold uppercase tracking-wider text-[#122a50]">
                                Recent Audit Activity
                            </h3>
                            <div className="space-y-1">
                                {member.recent_activity.map((act) => (
                                    <div key={act.id} className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 last:border-b-0">
                                        <span className="font-mono font-semibold text-slate-700 truncate">{act.action}</span>
                                        <span className="text-slate-400 shrink-0">
                                            {act.created_at ? new Date(act.created_at).toLocaleString() : ''}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}
                </form>
            )}
        </Drawer>
    );
};

