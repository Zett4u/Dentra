import { useCallback, useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer, MobileRecordCard } from '@/Components/framework';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { DentistScheduleModal, type SchedulableSubject } from '@/Components/Admin/DentistScheduleModal';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import type {
    AdminBaseProps,
    DentistBranchSchedule,
    FoundationDentist,
    FoundationInvitation,
    FoundationMember,
    ScheduleSummaryData,
    SeatGovernanceProps,
} from '@/Components/Admin/types';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';
import {
    Award,
    CalendarRange,
    CheckCircle,
    Mail,
    Pencil,
    Send,
    ShieldAlert,
    UserCheck,
    Users,
    XCircle,
} from 'lucide-react';

export type WorkforceTab = 'directory' | 'doctors' | 'schedules' | 'invitations' | 'matrix' | 'roles';

type RolePermissionRow = SeatGovernanceProps['role_permission_matrix'][number];

function resolvePermissionTone(value: string): StatusTone {
    const normalized = value.trim().toLowerCase();
    if (!normalized || normalized === '—' || normalized === '-') return 'neutral';
    if (/(none|blocked|denied|isolated|prohibited|\bno\b)/.test(normalized)) return 'danger';
    if (/(view only|read only|read-only|limited|self|unverified|pending)/.test(normalized)) return 'warning';
    if (/(branch|scoped|delegat|assigned)/.test(normalized)) return 'info';
    if (/(full|allow|write|yes|verified|all)/.test(normalized)) return 'success';
    return 'neutral';
}

function renderPermissionBadge(value: string) {
    return (
        <StatusBadge tone={resolvePermissionTone(value)} size="sm">
            {value}
        </StatusBadge>
    );
}

interface AdminWorkforceProps extends AdminBaseProps {
    members?: FoundationMember[];
    dentists?: FoundationDentist[];
    invitations?: FoundationInvitation[];
    scheduleSummary?: ScheduleSummaryData | null;
    initialTab?: WorkforceTab;
}

const DAY_ROWS: Array<{ key: string; label: string }> = [
    { key: 'mon', label: 'Mon' },
    { key: 'tue', label: 'Tue' },
    { key: 'wed', label: 'Wed' },
    { key: 'thu', label: 'Thu' },
    { key: 'fri', label: 'Fri' },
    { key: 'sat', label: 'Sat' },
    { key: 'sun', label: 'Sun' },
];

function resolveMemberStatusTone(status: string): StatusTone {
    if (status === 'active') return 'success';
    if (status === 'suspended') return 'warning';
    return 'danger';
}

function resolveInvitationStatusTone(status: string): StatusTone {
    if (status === 'accepted') return 'success';
    if (status === 'pending') return 'warning';
    if (status === 'revoked' || status === 'expired') return 'danger';
    return 'neutral';
}

export default function AdminWorkforce({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    members = [],
    dentists = [],
    invitations = [],
    branches = [],
    scheduleSummary = null,
    seatGovernance = null,
    initialTab = 'directory',
}: AdminWorkforceProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canInviteStaff = Boolean((adminPermissions?.can_invite_staff ?? true) && !isReadOnly);
    const canManageTeam = Boolean((adminPermissions?.can_manage_team ?? true) && !isReadOnly);
    const canVerifyDoctors = Boolean((adminPermissions?.can_verify_doctors ?? false) && !isReadOnly);
    const canManageSchedules = Boolean((adminPermissions?.can_manage_schedules ?? true) && !isReadOnly);

    const [activeTab, setActiveTab] = useState<WorkforceTab>(initialTab);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    // Modal & Drawer State
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [selectedMember, setSelectedMember] = useState<FoundationMember | null>(null);
    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [schedulingSubject, setSchedulingSubject] = useState<SchedulableSubject | null>(null);
    const [rejectingDentist, setRejectingDentist] = useState<FoundationDentist | null>(null);
    const [confirmRevokeDentist, setConfirmRevokeDentist] = useState<FoundationDentist | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [confirmRevokeInv, setConfirmRevokeInv] = useState<FoundationInvitation | null>(null);
    const [busyInvId, setBusyInvId] = useState<number | null>(null);
    const [busyMatrixKey, setBusyMatrixKey] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Tab 1: Staff Directory Search & Filters
    const [directorySearch, setDirectorySearch] = useState('');
    const [directoryRoleFilter, setDirectoryRoleFilter] = useState('all');
    const [directoryStatusFilter, setDirectoryStatusFilter] = useState('all');
    const [directoryBranchFilter, setDirectoryBranchFilter] = useState('all');
    const [directoryPage, setDirectoryPage] = useState(1);
    const [directoryPageSize, setDirectoryPageSize] = useState(10);

    // Tab 2: Doctors & Verification Search & Filters
    const [doctorSearch, setDoctorSearch] = useState('');
    const [doctorStandingFilter, setDoctorStandingFilter] = useState('all');

    // Tab 3: Workforce Schedules Search & Filters
    const [scheduleSearch, setScheduleSearch] = useState('');
    const [scheduleRoleFilter, setScheduleRoleFilter] = useState('all');
    const [scheduleBranchFilter, setScheduleBranchFilter] = useState('all');

    // Tab 4: Invitations Search & Filters
    const [invitationSearch, setInvitationSearch] = useState('');
    const [invitationStatusFilter, setInvitationStatusFilter] = useState('all');

    // Tab 6: Roles & Permissions Matrix Search
    const [roleSearchQuery, setRoleSearchQuery] = useState('');

    const branchNameById = useMemo(() => {
        const map = new Map<number, string>();
        branches.forEach((b) => map.set(b.id, b.name));
        return map;
    }, [branches]);

    const reloadData = () => {
        router.reload({ only: ['members', 'dentists', 'invitations', 'branches', 'scheduleSummary', 'seatGovernance'] });
    };

    // TAB 1: Filtered Members
    const filteredMembers = useMemo(() => {
        const needle = directorySearch.trim().toLowerCase();
        return members.filter((m) => {
            if (directoryRoleFilter !== 'all' && m.tenant_role !== directoryRoleFilter) return false;
            if (directoryStatusFilter !== 'all' && m.status !== directoryStatusFilter) return false;
            if (directoryBranchFilter !== 'all' && !m.assigned_branch_ids.includes(Number(directoryBranchFilter))) return false;
            if (!needle) return true;
            return (
                m.name.toLowerCase().includes(needle) ||
                m.email.toLowerCase().includes(needle) ||
                (m.workforce_code ?? '').toLowerCase().includes(needle)
            );
        });
    }, [members, directorySearch, directoryRoleFilter, directoryStatusFilter, directoryBranchFilter]);

    const paginatedMembers = useMemo(() => {
        const start = (directoryPage - 1) * directoryPageSize;
        return filteredMembers.slice(start, start + directoryPageSize);
    }, [filteredMembers, directoryPage, directoryPageSize]);

    // TAB 2: Filtered Doctors
    const filteredDentists = useMemo(() => {
        const needle = doctorSearch.trim().toLowerCase();
        return dentists.filter((d) => {
            if (doctorStandingFilter === 'verified' && !d.is_verified) return false;
            if (
                doctorStandingFilter === 'pending' &&
                (d.is_verified || d.verification_status === 'invited' || d.verification_status === 'rejected')
            ) {
                return false;
            }
            if (doctorStandingFilter === 'invited' && d.verification_status !== 'invited') return false;
            if (doctorStandingFilter === 'rejected' && d.verification_status !== 'rejected') return false;
            if (!needle) return true;
            return (
                d.name.toLowerCase().includes(needle) ||
                d.email.toLowerCase().includes(needle) ||
                (d.license_number ?? '').toLowerCase().includes(needle) ||
                d.specialization.toLowerCase().includes(needle)
            );
        });
    }, [dentists, doctorSearch, doctorStandingFilter]);

    // TAB 3: Filtered Schedules (All Workforce: Doctors + Receptionists + Other Staff)
    const filteredScheduleSubjects = useMemo(() => {
        const needle = scheduleSearch.trim().toLowerCase();
        return members.filter((m) => {
            if (scheduleRoleFilter === 'doctor' && m.tenant_role !== 'doctor') return false;
            if (scheduleRoleFilter === 'receptionist' && m.staff_category !== 'receptionist') return false;
            if (scheduleRoleFilter === 'staff' && m.tenant_role !== 'staff') return false;
            if (scheduleBranchFilter !== 'all') {
                const branchNum = Number(scheduleBranchFilter);
                const hasBranchAssignment = m.assigned_branch_ids.includes(branchNum);
                const hasBranchSchedule = m.schedules?.some((s) => s.branch_id === branchNum);
                if (!hasBranchAssignment && !hasBranchSchedule) return false;
            }
            if (!needle) return true;
            return (
                m.name.toLowerCase().includes(needle) ||
                (m.staff_category ?? '').toLowerCase().includes(needle) ||
                m.tenant_role.toLowerCase().includes(needle)
            );
        });
    }, [members, scheduleSearch, scheduleRoleFilter, scheduleBranchFilter]);

    // TAB 4: Filtered Invitations
    const filteredInvitations = useMemo(() => {
        const needle = invitationSearch.trim().toLowerCase();
        return invitations.filter((inv) => {
            if (invitationStatusFilter !== 'all' && inv.status !== invitationStatusFilter) return false;
            if (!needle) return true;
            return (
                inv.email.toLowerCase().includes(needle) ||
                `${inv.first_name ?? ''} ${inv.last_name ?? ''}`.toLowerCase().includes(needle)
            );
        });
    }, [invitations, invitationSearch, invitationStatusFilter]);

    // Doctor Actions
    const handleVerifyDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/verify`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} verified successfully.`);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to verify doctor.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRejectDentist = async () => {
        if (!rejectingDentist) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${rejectingDentist.user_id}/reject`, {
                reason: rejectReason.trim(),
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${rejectingDentist.name} credentials rejected.`);
                setRejectingDentist(null);
                setRejectReason('');
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to reject doctor credentials.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeDentist = async () => {
        if (!confirmRevokeDentist) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${confirmRevokeDentist.user_id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${confirmRevokeDentist.name} verification revoked.`);
                setConfirmRevokeDentist(null);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke doctor verification.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    // Staff Member Actions
    const handleSuspendMember = async (member: FoundationMember) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/members/${member.user_id}/suspend`, {
                reason: 'Administrative suspension via Workforce Management',
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || `${member.name} has been suspended.`);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to suspend staff member.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRestoreMember = async (member: FoundationMember) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/members/${member.user_id}/restore`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `${member.name} has been restored.`);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to restore staff member.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    // Invitation Actions
    const handleResendInvitation = async (invitationId: number) => {
        setBusyInvId(invitationId);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${invitationId}/resend`);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Invitation resent successfully.');
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to resend invitation.'));
        } finally {
            setBusyInvId(null);
        }
    };

    const handleRevokeInvitation = async () => {
        if (!confirmRevokeInv) return;
        setBusyInvId(confirmRevokeInv.id);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${confirmRevokeInv.id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Invitation revoked.');
                setConfirmRevokeInv(null);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke invitation.'));
        } finally {
            setBusyInvId(null);
        }
    };

    // Matrix Branch Toggle
    const handleToggleBranchAssignment = async (member: FoundationMember, branchId: number, currentlyAssigned: boolean) => {
        const key = `${member.user_id}-${branchId}`;
        setBusyMatrixKey(key);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/staff/assign-branch', {
                user_id: member.user_id,
                branch_id: branchId,
                assigned: !currentlyAssigned,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch assignment updated.');
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update branch assignment.'));
        } finally {
            setBusyMatrixKey(null);
        }
    };

    // Render Working Shift Badges for Schedules Tab
    const renderWorkingSummary = useCallback((sched: DentistBranchSchedule) => {
        const activeDays = DAY_ROWS.filter((day) => Boolean(sched[`${day.key}_working` as keyof DentistBranchSchedule]));
        if (activeDays.length === 0) {
            return <span className="italic text-slate-400">No active shifts configured</span>;
        }
        return (
            <div className="flex flex-wrap gap-1.5">
                {activeDays.map((day) => {
                    const start = String(sched[`${day.key}_start` as keyof DentistBranchSchedule] ?? '').slice(0, 5);
                    const end = String(sched[`${day.key}_end` as keyof DentistBranchSchedule] ?? '').slice(0, 5);
                    return (
                        <span
                            key={day.key}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-700"
                        >
                            <span className="font-bold text-slate-900">{day.label}:</span>
                            <span>{start}–{end}</span>
                        </span>
                    );
                })}
            </div>
        );
    }, []);

    // Directory Columns
    const memberColumns = useMemo<DataTableColumn<FoundationMember>[]>(
        () => [
            {
                key: 'name',
                header: 'Employee Name & Email',
                kind: 'text',
                sortValue: (m) => m.name,
                render: (m) => (
                    <div>
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{m.name}</span>
                            {m.tenant_role === 'org_owner' && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                    Owner
                                </span>
                            )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{m.email}</div>
                    </div>
                ),
            },
            {
                key: 'workforce_code',
                header: 'Employee ID',
                kind: 'text',
                sortValue: (m) => m.workforce_code ?? '',
                render: (m) => (
                    <span className="font-mono text-xs text-slate-600">
                        {m.workforce_code ? `#${m.workforce_code}` : '—'}
                    </span>
                ),
            },
            {
                key: 'role',
                header: 'Role & Category',
                kind: 'text',
                sortValue: (m) => m.tenant_role,
                render: (m) => (
                    <div>
                        <span className="font-semibold text-slate-800 text-xs">
                            {formatRoleLabel(m.tenant_role)}
                        </span>
                        {m.staff_category &&
                            m.staff_category !== m.tenant_role &&
                            m.staff_category !== 'receptionist' &&
                            m.staff_category !== 'dentist' && (
                                <span className="block text-[11px] text-slate-500 capitalize">
                                    {m.staff_category.replace('_', ' ')}
                                </span>
                            )}
                    </div>
                ),
            },
            {
                key: 'branches',
                header: 'Assigned Branches',
                kind: 'text',
                render: (m) => {
                    const branchIds = m.assigned_branch_ids ?? [];
                    const assignedNames = branchIds.map((id) => branchNameById.get(id)).filter(Boolean);
                    if (assignedNames.length === 0) {
                        return <span className="text-xs text-slate-400 italic">All Branches (Global)</span>;
                    }
                    return (
                        <div className="flex flex-wrap gap-1">
                            {assignedNames.map((name, i) => (
                                <span key={i} className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                                    {name}
                                </span>
                            ))}
                        </div>
                    );
                },
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (m) => m.status,
                render: (m) => (
                    <StatusBadge
                        tone={resolveMemberStatusTone(m.status)}
                        dot
                        size="sm"
                    >
                        {m.status.charAt(0).toUpperCase() + m.status.slice(1)}
                    </StatusBadge>
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                align: 'right',
                render: (m) => {
                    const actions: RowAction[] = [
                        {
                            key: 'edit-profile',
                            label: 'Edit Profile & Roles',
                            icon: <Pencil className="h-3.5 w-3.5 text-slate-500" />,
                            onSelect: () => setSelectedMember(m),
                            disabled: !canManageTeam,
                        },
                        {
                            key: 'schedule',
                            label: 'Configure Shifts / Schedule',
                            icon: <CalendarRange className="h-3.5 w-3.5 text-slate-500" />,
                            onSelect: () => setSchedulingSubject(m),
                            disabled: !canManageSchedules,
                        },
                    ];
                    if (m.tenant_role === 'doctor') {
                        const docRecord = dentists.find((d) => d.user_id === m.user_id);
                        if (docRecord) {
                            actions.push({
                                key: 'doctor-credentials',
                                label: 'Doctor Credentials & Verification',
                                icon: <Award className="h-3.5 w-3.5 text-teal-600" />,
                                onSelect: () => setEditingDentist(docRecord),
                                disabled: isReadOnly,
                            });
                        }
                    }
                    if (m.status === 'active' && m.tenant_role !== 'org_owner') {
                        actions.push({
                            key: 'suspend-account',
                            label: 'Suspend Account',
                            icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
                            destructive: true,
                            onSelect: () => handleSuspendMember(m),
                            disabled: !canManageTeam,
                        });
                    } else if (m.status === 'suspended') {
                        actions.push({
                            key: 'restore-account',
                            label: 'Restore Account',
                            icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
                            onSelect: () => handleRestoreMember(m),
                            disabled: !canManageTeam,
                        });
                    }
                    return <RowActionMenu actions={actions} label={`Actions for ${m.name}`} />;
                },
            },
        ],
        [branchNameById, canManageSchedules, canManageTeam, dentists, isReadOnly]
    );

    // Doctors Columns
    const doctorColumns = useMemo<DataTableColumn<FoundationDentist>[]>(
        () => [
            {
                key: 'name',
                header: 'Doctor Name & Contact',
                kind: 'text',
                sortValue: (d) => d.name,
                render: (d) => (
                    <div>
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{d.name}</span>
                            {d.is_verified && (
                                <i className="bi bi-patch-check-fill text-teal-600" title="Verified Licensed Dentist" />
                            )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{d.email}</div>
                    </div>
                ),
            },
            {
                key: 'license_number',
                header: 'PRC License Number',
                kind: 'text',
                sortValue: (d) => d.license_number,
                render: (d) => (
                    <span className="font-mono text-xs font-semibold text-slate-800">
                        {d.license_number || <span className="text-slate-400 italic">Pending PRC Submission</span>}
                    </span>
                ),
            },
            {
                key: 'specialization',
                header: 'Specialization & Chair',
                kind: 'text',
                sortValue: (d) => d.specialization,
                render: (d) => (
                    <div>
                        <span className="text-xs font-medium text-slate-800">{d.specialization}</span>
                        {d.chair_assignment && (
                            <span className="block text-[11px] text-slate-500">
                                Chair: {d.chair_assignment}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                key: 'primary_branch',
                header: 'Primary Branch',
                kind: 'text',
                render: (d) => (
                    <span className="text-xs text-slate-700">
                        {d.primary_branch_id ? branchNameById.get(d.primary_branch_id) ?? '—' : '—'}
                    </span>
                ),
            },
            {
                key: 'standing',
                header: 'Verification Standing',
                kind: 'status',
                sortValue: (d) => d.verification_status,
                render: (d) => {
                    const status = d.verification_status;
                    if (status === 'verified') {
                        return <StatusBadge tone="success" dot size="sm">Verified PRC</StatusBadge>;
                    }
                    if (status === 'rejected') {
                        return <StatusBadge tone="danger" dot size="sm">Rejected</StatusBadge>;
                    }
                    if (status === 'revoked') {
                        return <StatusBadge tone="neutral" dot size="sm">Revoked</StatusBadge>;
                    }
                    return <StatusBadge tone="warning" dot size="sm">Pending Review</StatusBadge>;
                },
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                align: 'right',
                render: (d) => {
                    const actions: RowAction[] = [
                        {
                            key: 'edit-credentials',
                            label: 'Edit Credentials',
                            icon: <Pencil className="h-3.5 w-3.5 text-slate-500" />,
                            onSelect: () => setEditingDentist(d),
                            disabled: isReadOnly,
                        },
                        {
                            key: 'working-hours',
                            label: 'Configure Working Hours',
                            icon: <CalendarRange className="h-3.5 w-3.5 text-slate-500" />,
                            onSelect: () => setSchedulingSubject(d),
                            disabled: !canManageSchedules,
                        },
                    ];
                    if (canVerifyDoctors) {
                        if (!d.is_verified) {
                            actions.push({
                                key: 'verify',
                                label: 'Verify Credentials',
                                icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
                                onSelect: () => handleVerifyDentist(d),
                                disabled: isReadOnly,
                            });
                            actions.push({
                                key: 'reject',
                                label: 'Reject Credentials',
                                icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
                                destructive: true,
                                onSelect: () => {
                                    setRejectingDentist(d);
                                    setRejectReason('');
                                },
                                disabled: isReadOnly,
                            });
                        } else {
                            actions.push({
                                key: 'revoke',
                                label: 'Revoke Standing',
                                icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />,
                                destructive: true,
                                onSelect: () => setConfirmRevokeDentist(d),
                                disabled: isReadOnly,
                            });
                        }
                    }
                    return <RowActionMenu actions={actions} label={`Actions for ${d.name}`} />;
                },
            },
        ],
        [branchNameById, canManageSchedules, canVerifyDoctors, isReadOnly]
    );

    // Schedules Columns (All Workforce)
    const scheduleColumns = useMemo<DataTableColumn<FoundationMember>[]>(
        () => [
            {
                key: 'name',
                header: 'Employee & Role',
                kind: 'text',
                sortValue: (m) => m.name,
                render: (m) => (
                    <div>
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{m.name}</span>
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                                {m.tenant_role === 'doctor' ? 'Doctor' : m.tenant_role === 'staff' ? 'Receptionist' : formatRoleLabel(m.tenant_role)}
                            </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{m.email}</div>
                    </div>
                ),
            },
            {
                key: 'primary_branch',
                header: 'Primary Branch',
                kind: 'text',
                render: (m) => (
                    <span className="text-xs text-slate-700">
                        {m.primary_branch_id ? branchNameById.get(m.primary_branch_id) ?? '—' : 'All Branches'}
                    </span>
                ),
            },
            {
                key: 'shifts',
                header: 'Configured Shift Hours (Mon–Sun)',
                kind: 'text',
                render: (m) => {
                    const sched = m.schedules?.[0];
                    if (!sched) {
                        return <span className="text-xs text-slate-400 italic">No shifts configured yet</span>;
                    }
                    return renderWorkingSummary(sched);
                },
            },
            {
                key: 'break',
                header: 'Break / Lunch',
                kind: 'text',
                render: (m) => {
                    const sched = m.schedules?.[0];
                    if (!sched || !sched.lunch_start || !sched.lunch_end) {
                        return <span className="text-xs text-slate-400 italic">None</span>;
                    }
                    return (
                        <span className="font-mono text-xs text-slate-700">
                            {sched.lunch_start.slice(0, 5)}–{sched.lunch_end.slice(0, 5)}
                        </span>
                    );
                },
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                align: 'right',
                render: (m) => (
                    <button
                        type="button"
                        onClick={() => setSchedulingSubject(m)}
                        disabled={!canManageSchedules}
                        data-testid={`btn-schedule-${m.user_id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition disabled:opacity-50 cursor-pointer shadow-2xs"
                    >
                        <CalendarRange className="h-3.5 w-3.5 text-slate-500" />
                        <span>Configure Shift</span>
                    </button>
                ),
            },
        ],
        [branchNameById, canManageSchedules, renderWorkingSummary]
    );

    // TAB 6: Roles & Permissions Matrix
    const matrixRows = useMemo(() => seatGovernance?.role_permission_matrix ?? [], [seatGovernance]);

    const filteredRoleRows = useMemo(() => {
        const needle = roleSearchQuery.trim().toLowerCase();
        if (!needle) return matrixRows;
        return matrixRows.filter(
            (row) =>
                row.category.toLowerCase().includes(needle) ||
                row.org_owner.toLowerCase().includes(needle) ||
                row.admin.toLowerCase().includes(needle) ||
                row.branch_admin.toLowerCase().includes(needle) ||
                row.doctor_verified.toLowerCase().includes(needle) ||
                row.doctor_unverified.toLowerCase().includes(needle) ||
                row.receptionist.toLowerCase().includes(needle)
        );
    }, [matrixRows, roleSearchQuery]);

    const roleColumns = useMemo<DataTableColumn<RolePermissionRow>[]>(
        () => [
            {
                key: 'category',
                header: 'Operational / Clinical Capability',
                kind: 'text',
                sortValue: (row) => row.category,
                render: (row) => <span className="font-semibold text-slate-900">{row.category}</span>,
            },
            {
                key: 'org_owner',
                header: 'Clinic Owner',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.org_owner),
            },
            {
                key: 'admin',
                header: 'Clinic Admin',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.admin),
            },
            {
                key: 'branch_admin',
                header: 'Branch Manager',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.branch_admin),
            },
            {
                key: 'doctor_verified',
                header: 'Doctor (Verified)',
                kind: 'status',
                headerClassName: 'text-emerald-800',
                render: (row) => renderPermissionBadge(row.doctor_verified),
            },
            {
                key: 'doctor_unverified',
                header: 'Doctor (Unverified)',
                kind: 'status',
                headerClassName: 'text-amber-800',
                render: (row) => renderPermissionBadge(row.doctor_unverified),
            },
            {
                key: 'receptionist',
                header: 'Receptionist',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.receptionist),
            },
        ],
        []
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-workforce"
            title="Workforce Management"
        >
            <Head title="Workforce Management · Clinic Administration" />

            <PageContainer testId="workforce-root" className="space-y-5 min-w-0 max-w-full">
                {/* Header Banner */}
                <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
                    <nav
                        aria-label="Clinic Administration Breadcrumb"
                        data-testid="admin-breadcrumb"
                        className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 text-xs"
                    >
                        <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                            <Link
                                href="/app/admin"
                                data-testid="breadcrumb-admin-home"
                                className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] hover:underline no-underline shrink-0"
                            >
                                <i className="bi bi-grid" aria-hidden="true" />
                                <span>Admin Overview</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="font-bold text-slate-800 truncate">Workforce Management</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {seatGovernance && (
                                <span
                                    data-testid="admin-nav-plan-summary"
                                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 tabular-nums"
                                >
                                    <span>Plan: {seatGovernance.plan_code.replace('dentra_', '').replace('clinic-', '').toUpperCase()}</span>
                                    <span>•</span>
                                    <span>Seats: {seatGovernance.reserved_seats}/{seatGovernance.max_users}</span>
                                </span>
                            )}
                            <Link
                                href="/app/admin"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition no-underline"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Back to Overview</span>
                            </Link>
                        </div>
                    </nav>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-2">
                        {/* Consolidated Touch-Scrollable Tabs */}
                        <div className="w-full sm:w-auto overflow-x-auto no-scrollbar scroll-smooth -mx-1 px-1 sm:mx-0 sm:px-0">
                            <div className="flex items-center gap-1.5 p-1 bg-slate-100/90 border border-slate-200/80 rounded-xl w-max sm:w-auto">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('directory')}
                                    data-testid="tab-staff-directory"
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'directory'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <Users className="h-3.5 w-3.5" />
                                    <span>Staff</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('doctors')}
                                    data-testid="tab-doctor-profiles"
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'doctors'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <Award className="h-3.5 w-3.5" />
                                    <span>Verification</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('schedules')}
                                    data-testid="tab-workforce-schedules"
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'schedules'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <CalendarRange className="h-3.5 w-3.5" />
                                    <span>Schedule</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('invitations')}
                                    data-testid="tab-invitations-queue"
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'invitations'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <Mail className="h-3.5 w-3.5" />
                                    <span>Invitations</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('matrix')}
                                    data-testid="tab-branch-matrix"
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'matrix'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <UserCheck className="h-3.5 w-3.5" />
                                    <span>Branch Matrix</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('roles')}
                                    data-testid="tab-roles-matrix"
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'roles'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <ShieldAlert className="h-3.5 w-3.5" />
                                    <span>Roles</span>
                                </button>
                            </div>
                        </div>

                        {canInviteStaff && (
                            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                                <button
                                    type="button"
                                    onClick={() => setShowInviteModal(true)}
                                    data-testid="btn-hero-invite-staff"
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                                >
                                    <Send className="h-3.5 w-3.5" />
                                    <span>Invite Staff</span>
                                </button>
                            </div>
                        )}
                    </div>
                </header>

                {/* Feedback Alerts */}
                {actionMessage && (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
                        <span>{actionMessage}</span>
                        <button type="button" onClick={() => setActionMessage(null)} className="text-emerald-600 hover:text-emerald-800 font-bold">
                            ✕
                        </button>
                    </div>
                )}
                {actionError && (
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between">
                        <span>{actionError}</span>
                        <button type="button" onClick={() => setActionError(null)} className="text-rose-600 hover:text-rose-800 font-bold">
                            ✕
                        </button>
                    </div>
                )}

                {/* TAB 1: STAFF DIRECTORY */}
                {activeTab === 'directory' && (
                    <div className="space-y-4" data-testid="section-staff-directory">
                        <TableToolbar
                            search={{
                                value: directorySearch,
                                onChange: setDirectorySearch,
                                placeholder: 'Search employees by name, email, or workforce code...',
                            }}
                            filters={[
                                {
                                    key: 'role',
                                    label: 'Role',
                                    value: directoryRoleFilter,
                                    options: [
                                        { value: 'all', label: 'All Roles' },
                                        { value: 'doctor', label: 'Doctor / Dentist' },
                                        { value: 'staff', label: 'Receptionist' },
                                        { value: 'admin', label: 'Clinic Administrator' },
                                        { value: 'branch_admin', label: 'Branch Manager' },
                                        { value: 'org_owner', label: 'Clinic Owner' },
                                    ],
                                    onChange: setDirectoryRoleFilter,
                                },
                                {
                                    key: 'status',
                                    label: 'Status',
                                    value: directoryStatusFilter,
                                    options: [
                                        { value: 'all', label: 'All Statuses' },
                                        { value: 'active', label: 'Active' },
                                        { value: 'suspended', label: 'Suspended' },
                                    ],
                                    onChange: setDirectoryStatusFilter,
                                },
                                ...(branches.length > 1
                                    ? [
                                        {
                                            key: 'branch',
                                            label: 'Branch',
                                            value: directoryBranchFilter,
                                            options: [
                                                { value: 'all', label: 'All Branches' },
                                                ...branches.map((b) => ({ value: String(b.id), label: b.name })),
                                            ],
                                            onChange: setDirectoryBranchFilter,
                                        },
                                    ]
                                    : []),
                            ]}
                            onResetFilters={() => {
                                setDirectorySearch('');
                                setDirectoryRoleFilter('all');
                                setDirectoryStatusFilter('all');
                                setDirectoryBranchFilter('all');
                            }}
                        />

                        <DataTable
                            caption="Staff Directory"
                            testId="staff-directory-table"
                            columns={memberColumns}
                            data={paginatedMembers}
                            getRowKey={(m) => String(m.user_id)}
                            mobileCard={(m) => {
                                const branchIds = m.assigned_branch_ids ?? [];
                                const assignedNames = branchIds.map((id) => branchNameById.get(id)).filter(Boolean);
                                const branchLabel = assignedNames.length > 0 ? assignedNames.join(', ') : 'All Branches (Global)';

                                return (
                                    <MobileRecordCard
                                        testId={`workforce-mobile-card-${m.user_id}`}
                                        title={
                                            <div className="flex items-center gap-1.5">
                                                <span>{m.name}</span>
                                                {m.tenant_role === 'org_owner' && (
                                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                        Owner
                                                    </span>
                                                )}
                                            </div>
                                        }
                                        subtitle={
                                            <div className="font-mono text-slate-500">
                                                {m.workforce_code ? `#${m.workforce_code} • ` : ''}{m.email}
                                            </div>
                                        }
                                        badge={
                                            <StatusBadge
                                                size="sm"
                                                tone={m.status === 'active' ? 'success' : m.status === 'invited' ? 'info' : 'neutral'}
                                            >
                                                {m.status.toUpperCase()}
                                            </StatusBadge>
                                        }
                                        fields={[
                                            { label: 'Role', value: formatRoleLabel(m.tenant_role) },
                                            { label: 'Category', value: m.staff_category ? m.staff_category.replace('_', ' ') : 'Staff' },
                                            { label: 'Branches', value: branchLabel, className: 'col-span-2' },
                                        ]}
                                        actions={
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    data-testid={`btn-view-member-${m.user_id}`}
                                                    onClick={() => setSelectedMember(m)}
                                                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[38px] cursor-pointer"
                                                >
                                                    View Profile
                                                </button>
                                                {!isReadOnly && (
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-edit-member-${m.user_id}`}
                                                        onClick={() => setSelectedMember(m)}
                                                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#122a50] hover:bg-[#1a3a6c] text-white min-h-[38px] cursor-pointer"
                                                    >
                                                        Edit
                                                    </button>
                                                )}
                                            </div>
                                        }
                                    />
                                );
                            }}
                            emptyState={{
                                title: 'No workforce members found',
                                description: 'Try adjusting your search or filter criteria.',
                                icon: 'bi-people',
                            }}
                        />

                        {filteredMembers.length > directoryPageSize && (
                            <TablePagination
                                currentPage={directoryPage}
                                pageSize={directoryPageSize}
                                totalItems={filteredMembers.length}
                                onPageChange={setDirectoryPage}
                                onPageSizeChange={(newSize) => {
                                    setDirectoryPageSize(newSize);
                                    setDirectoryPage(1);
                                }}
                            />
                        )}
                    </div>
                )}

                {/* TAB 2: DOCTOR PROFILES & VERIFICATION */}
                {activeTab === 'doctors' && (
                    <div className="space-y-4" data-testid="section-doctor-verification">
                        <TableToolbar
                            search={{
                                value: doctorSearch,
                                onChange: setDoctorSearch,
                                placeholder: 'Search doctors by name, license number, or specialization...',
                            }}
                            filters={[
                                {
                                    key: 'standing',
                                    label: 'Verification Standing',
                                    value: doctorStandingFilter,
                                    options: [
                                        { value: 'all', label: 'All Standings' },
                                        { value: 'verified', label: 'Verified PRC' },
                                        { value: 'pending', label: 'Pending Review' },
                                        { value: 'rejected', label: 'Rejected' },
                                        { value: 'invited', label: 'Invited' },
                                    ],
                                    onChange: setDoctorStandingFilter,
                                },
                            ]}
                            onResetFilters={() => {
                                setDoctorSearch('');
                                setDoctorStandingFilter('all');
                            }}
                        />

                        <DataTable
                            caption="Doctor Professional Profiles & PRC Verification"
                            testId="doctors-verification-table"
                            columns={doctorColumns}
                            data={filteredDentists}
                            getRowKey={(d) => String(d.id)}
                            mobileCard={(d) => (
                                <MobileRecordCard
                                    testId={`doctor-mobile-card-${d.id}`}
                                    title={`Dr. ${d.name}`}
                                    subtitle={`PRC License: ${d.license_number ?? 'Pending'}`}
                                    badge={
                                        <StatusBadge
                                            size="sm"
                                            tone={
                                                d.verification_status === 'verified'
                                                    ? 'success'
                                                    : d.verification_status === 'unverified' || d.verification_status === 'invited'
                                                      ? 'warning'
                                                      : 'danger'
                                            }
                                        >
                                            {d.verification_status.toUpperCase()}
                                        </StatusBadge>
                                    }
                                    fields={[
                                        { label: 'Specialization', value: d.specialization ?? 'General Dentistry' },
                                        { label: 'Chair', value: d.chair_assignment ?? 'General' },
                                        { label: 'Status', value: d.is_verified ? 'PRC Verified' : 'Unverified' },
                                    ]}
                                    actions={
                                        !isReadOnly ? (
                                            <button
                                                type="button"
                                                onClick={() => setEditingDentist(d)}
                                                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#122a50] text-white min-h-[38px] cursor-pointer"
                                            >
                                                Review Standing
                                            </button>
                                        ) : undefined
                                    }
                                />
                            )}
                            emptyState={{
                                title: 'No doctors found',
                                description: 'Try adjusting your search or filter criteria.',
                                icon: 'bi-patch-check',
                            }}
                        />
                    </div>
                )}

                {/* TAB 3: WORKFORCE SCHEDULES (Doctors AND Receptionists/Staff) */}
                {activeTab === 'schedules' && (
                    <div className="space-y-4" data-testid="section-workforce-schedules">
                        {scheduleSummary && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs text-xs">
                                <div>
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Total Workforce</span>
                                    <span className="text-lg font-bold text-slate-800">{members.length} Employees</span>
                                </div>
                                <div>
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Doctors</span>
                                    <span className="text-lg font-bold text-teal-700">{dentists.length} Clinicians</span>
                                </div>
                                <div>
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Reception &amp; Staff</span>
                                    <span className="text-lg font-bold text-blue-700">{members.length - dentists.length} Staff</span>
                                </div>
                                <div>
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Active Branches</span>
                                    <span className="text-lg font-bold text-slate-800">{branches.length} Locations</span>
                                </div>
                            </div>
                        )}

                        <TableToolbar
                            search={{
                                value: scheduleSearch,
                                onChange: setScheduleSearch,
                                placeholder: 'Search workforce schedule by employee name or role...',
                            }}
                            filters={[
                                {
                                    key: 'role',
                                    label: 'Workforce Role',
                                    value: scheduleRoleFilter,
                                    options: [
                                        { value: 'all', label: 'All Workforce (Doctors & Receptionists)' },
                                        { value: 'doctor', label: 'Doctors Only' },
                                        { value: 'receptionist', label: 'Receptionists Only' },
                                    ],
                                    onChange: setScheduleRoleFilter,
                                },
                                ...(branches.length > 1
                                    ? [
                                        {
                                            key: 'branch',
                                            label: 'Branch Location',
                                            value: scheduleBranchFilter,
                                            options: [
                                                { value: 'all', label: 'All Branch Locations' },
                                                ...branches.map((b) => ({ value: String(b.id), label: b.name })),
                                            ],
                                            onChange: setScheduleBranchFilter,
                                        },
                                    ]
                                    : []),
                            ]}
                            onResetFilters={() => {
                                setScheduleSearch('');
                                setScheduleRoleFilter('all');
                                setScheduleBranchFilter('all');
                            }}
                        />

                        <DataTable
                            caption="Unified Workforce Shift & Working Schedules"
                            testId="workforce-schedules-table"
                            columns={scheduleColumns}
                            data={filteredScheduleSubjects}
                            getRowKey={(m) => String(m.user_id)}
                            mobileCard={(m) => (
                                <MobileRecordCard
                                    testId={`schedule-mobile-card-${m.user_id}`}
                                    title={m.name}
                                    subtitle={`${formatRoleLabel(m.tenant_role)} • ${m.email}`}
                                    badge={
                                        <StatusBadge size="sm" tone={m.status === 'active' ? 'success' : 'neutral'}>
                                            {m.status.toUpperCase()}
                                        </StatusBadge>
                                    }
                                    fields={[
                                        { label: 'Category', value: m.staff_category ? m.staff_category.replace('_', ' ') : 'Staff' },
                                        { label: 'Assigned Branches', value: `${(m.assigned_branch_ids ?? []).length} facilities` },
                                    ]}
                                    actions={
                                        !isReadOnly ? (
                                            <button
                                                type="button"
                                                onClick={() => setSchedulingSubject(m)}
                                                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#122a50] text-white min-h-[38px] cursor-pointer"
                                            >
                                                Manage Schedule
                                            </button>
                                        ) : undefined
                                    }
                                />
                            )}
                            emptyState={{
                                title: 'No employee schedules found',
                                description: 'Try adjusting your search or filter criteria.',
                                icon: 'bi-calendar-week',
                            }}
                        />
                    </div>
                )}

                {/* TAB 4: INVITATIONS QUEUE */}
                {activeTab === 'invitations' && (
                    <div className="space-y-4" data-testid="section-invitations-queue">
                        <TableToolbar
                            search={{
                                value: invitationSearch,
                                onChange: setInvitationSearch,
                                placeholder: 'Search pending invitations by email or name...',
                            }}
                            filters={[
                                {
                                    key: 'status',
                                    label: 'Invitation Status',
                                    value: invitationStatusFilter,
                                    options: [
                                        { value: 'all', label: 'All Statuses' },
                                        { value: 'pending', label: 'Pending' },
                                        { value: 'accepted', label: 'Accepted' },
                                        { value: 'revoked', label: 'Revoked' },
                                        { value: 'expired', label: 'Expired' },
                                    ],
                                    onChange: setInvitationStatusFilter,
                                },
                            ]}
                            onResetFilters={() => {
                                setInvitationSearch('');
                                setInvitationStatusFilter('all');
                            }}
                        />

                        <DataTable
                            caption="Workforce Invitations Queue"
                            testId="invitations-table"
                            columns={[
                                {
                                    key: 'email',
                                    header: 'Invited Recipient',
                                    kind: 'text',
                                    render: (inv) => (
                                        <div>
                                            <div className="font-bold text-slate-900">
                                                {inv.first_name || inv.last_name ? `${inv.first_name ?? ''} ${inv.last_name ?? ''}`.trim() : inv.email}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono">{inv.email}</div>
                                        </div>
                                    ),
                                },
                                {
                                    key: 'role',
                                    header: 'Designated Role',
                                    kind: 'text',
                                    render: (inv) => (
                                        <div>
                                            <span className="font-semibold text-slate-800 text-xs">{formatRoleLabel(inv.role)}</span>
                                            {inv.staff_category && (
                                                <span className="block text-[11px] text-slate-500 capitalize">{inv.staff_category}</span>
                                            )}
                                        </div>
                                    ),
                                },
                                {
                                    key: 'branches',
                                    header: 'Branch Assignment',
                                    kind: 'text',
                                    render: (inv) => (
                                        <div className="flex flex-wrap gap-1">
                                            {inv.branch_ids.map((id) => (
                                                <span key={id} className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700">
                                                    {branchNameById.get(id) ?? `#${id}`}
                                                </span>
                                            ))}
                                        </div>
                                    ),
                                },
                                {
                                    key: 'status',
                                    header: 'Status',
                                    kind: 'status',
                                    render: (inv) => (
                                        <StatusBadge tone={resolveInvitationStatusTone(inv.status)} dot size="sm">
                                            {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                                        </StatusBadge>
                                    ),
                                },
                                {
                                    key: 'actions',
                                    header: 'Actions',
                                    kind: 'actions',
                                    align: 'right',
                                    render: (inv) => (
                                        <div className="flex items-center justify-end gap-1.5">
                                            {inv.status === 'pending' && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleResendInvitation(inv.id)}
                                                        disabled={busyInvId === inv.id || isReadOnly}
                                                        className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition"
                                                    >
                                                        Resend
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setConfirmRevokeInv(inv)}
                                                        disabled={busyInvId === inv.id || isReadOnly}
                                                        className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition"
                                                    >
                                                        Revoke
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    ),
                                },
                            ]}
                            data={filteredInvitations}
                            getRowKey={(inv) => String(inv.id)}
                            mobileCard={(inv) => (
                                <MobileRecordCard
                                    testId={`invitation-mobile-card-${inv.id}`}
                                    title={inv.first_name || inv.last_name ? `${inv.first_name ?? ''} ${inv.last_name ?? ''}`.trim() : inv.email}
                                    subtitle={inv.email}
                                    badge={
                                        <StatusBadge tone={resolveInvitationStatusTone(inv.status)} size="sm">
                                            {inv.status.toUpperCase()}
                                        </StatusBadge>
                                    }
                                    fields={[
                                        { label: 'Role', value: formatRoleLabel(inv.role) },
                                        { label: 'Expires', value: inv.expires_at ?? '7 days' },
                                    ]}
                                    actions={
                                        inv.status === 'pending' && !isReadOnly ? (
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => handleResendInvitation(inv.id)}
                                                    disabled={busyInvId === inv.id}
                                                    className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 min-h-[38px]"
                                                >
                                                    Resend
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmRevokeInv(inv)}
                                                    disabled={busyInvId === inv.id}
                                                    className="px-3 py-1.5 text-xs font-bold rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 min-h-[38px]"
                                                >
                                                    Revoke
                                                </button>
                                            </div>
                                        ) : undefined
                                    }
                                />
                            )}
                            emptyState={{
                                title: 'No invitations found',
                                description: 'Try adjusting your search or filter criteria.',
                                icon: 'bi-envelope',
                            }}
                        />
                    </div>
                )}

                {/* TAB 5: BRANCH ASSIGNMENT MATRIX */}
                {activeTab === 'matrix' && (
                    <div className="space-y-4" data-testid="section-branch-matrix">
                        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs overflow-x-auto">
                            <table className="w-full text-xs text-left text-slate-600">
                                <thead className="bg-slate-50 text-slate-700 uppercase font-bold text-[10px] border-b border-slate-200">
                                    <tr>
                                        <th className="px-4 py-3">Employee Name</th>
                                        <th className="px-4 py-3">Role</th>
                                        {branches.map((b) => (
                                            <th key={b.id} className="px-4 py-3 text-center">
                                                {b.name}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-medium">
                                    {members.map((m) => (
                                        <tr key={m.user_id} className="hover:bg-slate-50/50">
                                            <td className="px-4 py-3 font-bold text-slate-900">
                                                {m.name}
                                            </td>
                                            <td className="px-4 py-3">
                                                {formatRoleLabel(m.tenant_role)}
                                            </td>
                                            {branches.map((b) => {
                                                const isAssigned = m.assigned_branch_ids.includes(b.id);
                                                const isBusy = busyMatrixKey === `${m.user_id}-${b.id}`;
                                                return (
                                                    <td key={b.id} className="px-4 py-3 text-center">
                                                        <button
                                                            type="button"
                                                            disabled={isBusy || isReadOnly}
                                                            onClick={() => handleToggleBranchAssignment(m, b.id, isAssigned)}
                                                            className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${isAssigned
                                                                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                                                : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                                                                }`}
                                                        >
                                                            {isBusy ? '...' : isAssigned ? '✓ Assigned' : '+ Add'}
                                                        </button>
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB 6: ROLES & PERMISSIONS MATRIX */}
                {activeTab === 'roles' && (
                    <div className="space-y-4" data-testid="section-roles-matrix">
                        {seatGovernance ? (
                            <DataTable
                                caption="Roles and permissions governance matrix"
                                testId="roles-permissions-matrix"
                                columns={roleColumns}
                                data={filteredRoleRows}
                                getRowKey={(row) => row.category}
                                density="compact"
                                clientPagination={{
                                    initialPageSize: 25,
                                    pageSizeOptions: [10, 25, 50, 100],
                                    itemLabel: 'capabilities',
                                }}
                                toolbar={
                                    <TableToolbar
                                        embedded
                                        search={{
                                            value: roleSearchQuery,
                                            onChange: setRoleSearchQuery,
                                            placeholder: 'Search capabilities or access levels...',
                                            label: 'Search roles and permissions matrix',
                                        }}
                                        hasActiveFilters={roleSearchQuery.trim().length > 0}
                                        onResetFilters={() => setRoleSearchQuery('')}
                                        testId="roles-toolbar"
                                    />
                                }
                                emptyState={{
                                    title: 'No matching capabilities',
                                    description: 'No permission rows match your search filter.',
                                    icon: 'bi-shield-lock',
                                    secondaryActionLabel: roleSearchQuery.trim().length > 0 ? 'Clear search' : undefined,
                                    onSecondaryAction: roleSearchQuery.trim().length > 0 ? () => setRoleSearchQuery('') : undefined,
                                }}
                            />
                        ) : (
                            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                                Roles &amp; permissions matrix data is not available.
                            </div>
                        )}
                    </div>
                )}
            </PageContainer>

            {/* MODALS & DRAWERS */}
            <InviteTeamModal
                isOpen={showInviteModal}
                branches={branches}
                allowAdminRoles={canVerifyDoctors}
                onClose={() => setShowInviteModal(false)}
                onSuccess={(msg) => {
                    setActionMessage(msg);
                    setShowInviteModal(false);
                    reloadData();
                }}
                onError={setActionError}
            />

            <MemberDetailDrawer
                member={selectedMember}
                currentUserId={auth?.user?.id}
                branches={branches}
                seatGovernance={seatGovernance}
                isReadOnly={isReadOnly}
                onClose={() => setSelectedMember(null)}
                onSuccess={(msg) => {
                    setActionMessage(msg);
                    setSelectedMember(null);
                    reloadData();
                }}
                onError={setActionError}
            />

            <DentistCredentialsModal
                dentist={editingDentist}
                branches={branches}
                onClose={() => setEditingDentist(null)}
                onSuccess={(msg) => {
                    setActionMessage(msg);
                    setEditingDentist(null);
                    reloadData();
                }}
                onError={setActionError}
            />

            <DentistScheduleModal
                dentist={schedulingSubject}
                branches={branches}
                onClose={() => setSchedulingSubject(null)}
                onSuccess={(msg) => {
                    setActionMessage(msg);
                    setSchedulingSubject(null);
                    reloadData();
                }}
                onError={setActionError}
            />

            {/* Reject Doctor Credentials Modal */}
            <Modal
                isOpen={Boolean(rejectingDentist)}
                onClose={() => setRejectingDentist(null)}
                title={rejectingDentist ? `Reject Credentials · ${rejectingDentist.name}` : 'Reject Doctor Credentials'}
                subtitle="Provide an audit-logged reason for rejecting these medical credentials."
                size="md"
            >
                <div className="space-y-4 text-xs">
                    <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                            Rejection Rationale *
                        </label>
                        <textarea
                            rows={3}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="e.g. License expired on PRC registry, or PRC ID image unreadable..."
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                        />
                    </div>
                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setRejectingDentist(null)}
                            className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={isSubmitting || !rejectReason.trim()}
                            onClick={handleRejectDentist}
                            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
                        >
                            {isSubmitting ? 'Rejecting...' : 'Confirm Rejection'}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* Revoke Doctor Verification Dialog */}
            <ConfirmDialog
                open={Boolean(confirmRevokeDentist)}
                onOpenChange={(open) => {
                    if (!open) {
                        setConfirmRevokeDentist(null);
                    }
                }}
                title={`Revoke Verified Standing · ${confirmRevokeDentist?.name ?? ''}`}
                description="Revoking verification locks this doctor's clinical prescription and chart signing permissions immediately until re-verified."
                confirmLabel="Revoke Verification"
                tone="destructive"
                onConfirm={handleRevokeDentist}
            />

            {/* Revoke Invitation Dialog */}
            <ConfirmDialog
                open={Boolean(confirmRevokeInv)}
                onOpenChange={(open) => {
                    if (!open) {
                        setConfirmRevokeInv(null);
                    }
                }}
                title="Revoke Invitation"
                description={`Revoke the pending invitation for ${confirmRevokeInv?.email ?? ''}? They will no longer be able to use the invitation link.`}
                confirmLabel="Revoke Invitation"
                tone="destructive"
                onConfirm={handleRevokeInvitation}
            />
        </AppShellLayout>
    );
}
