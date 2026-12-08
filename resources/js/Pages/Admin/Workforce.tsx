import { useCallback, useMemo, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import {
    PageContainer,
    MobileFilterSheet,
} from '@/Components/framework';
import { useIsMobile } from '@/hooks/useIsMobile';
import {
    WorkforceStaffCard,
    MobileShiftScheduleCard,
    WorkforceInvitationCard,
    WorkforceMatrixInspectorCard,
    WorkforceRoleCapabilityCard,
    CustomRoleBuilderModal,
} from '@/Components/Workforce';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { BottomSheet } from '@/Components/mobile/BottomSheet';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { DentistScheduleModal, type SchedulableSubject } from '@/Components/Admin/DentistScheduleModal';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import {
    resolveDentistStandingBadge,
    type AdminBaseProps,
    type CustomRoleSummary,
    type DentistBranchSchedule,
    type FoundationDentist,
    type FoundationInvitation,
    type FoundationMember,
    type ScheduleSummaryData,
    type SeatGovernanceProps,
} from '@/Components/Admin/types';
import { extractAxiosError } from '@/lib/httpErrors';
import { CLINIC_ROLE_CHOICES, formatRoleLabel, parseClinicRoleValue, resolveClinicRoleValue } from '@/lib/roleLabels';
import {
    Award,
    CalendarRange,
    CheckCircle,
    FileDown,
    Mail,
    Pencil,
    Send,
    ShieldAlert,
    UserCheck,
    Users,
    XCircle,
} from 'lucide-react';

const ROLES_PDF_PRINT_CSS = `
@page {
    size: landscape;
    margin: 6mm 8mm;
}
* { box-sizing: border-box; }
html, body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #0f172a;
    background: #ffffff;
    margin: 0;
    padding: 0;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    height: 100%;
}
.header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1.5px solid #122a50;
    padding-bottom: 4px;
    margin-bottom: 6px;
}
.title-group h1 {
    font-size: 13.5px;
    font-weight: 800;
    color: #122a50;
    margin: 0;
    letter-spacing: -0.2px;
    line-height: 1.2;
}
.title-group p {
    font-size: 9px;
    color: #64748b;
    margin: 1px 0 0 0;
}
.meta-group {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 8.5px;
    color: #475569;
}
.meta-badge {
    display: inline-block;
    background: #f1f5f9;
    border: 1px solid #cbd5e1;
    padding: 1.5px 6px;
    border-radius: 4px;
    font-weight: 700;
    color: #1e293b;
}
table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 6px;
    page-break-inside: avoid;
}
th {
    background: #122a50;
    color: #ffffff;
    font-weight: 700;
    font-size: 8.5px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    padding: 4px 6px;
    text-align: left;
    border: 1px solid #0f2342;
    line-height: 1.15;
}
th.center, td.center {
    text-align: center;
}
td {
    padding: 3px 6px;
    border: 1px solid #e2e8f0;
    font-size: 8.5px;
    line-height: 1.15;
}
td.category-cell {
    font-weight: 700;
    color: #0f172a;
    white-space: nowrap;
}
tr:nth-child(even) td {
    background: #f8fafc;
}
.badge {
    display: inline-block;
    padding: 1.5px 5px;
    border-radius: 3px;
    font-size: 7.5px;
    font-weight: 700;
    letter-spacing: 0.1px;
    border: 1px solid transparent;
    line-height: 1.1;
    white-space: nowrap;
}
.badge-success { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
.badge-info { background: #eff6ff; color: #1e40af; border-color: #bfdbfe; }
.badge-warning { background: #fffbeb; color: #92400e; border-color: #fde68a; }
.badge-danger { background: #fff1f2; color: #9f1239; border-color: #fecdd3; }
.badge-neutral { background: #f1f5f9; color: #475569; border-color: #cbd5e1; }
.footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-top: 1px solid #e2e8f0;
    padding-top: 4px;
    font-size: 8px;
    color: #64748b;
    page-break-inside: avoid;
}
.legend {
    display: flex;
    gap: 8px;
    align-items: center;
}
.legend-item {
    display: flex;
    align-items: center;
    gap: 3px;
}
`;

export type WorkforceTab = 'directory' | 'schedules' | 'invitations' | 'matrix' | 'roles';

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
    customRoles?: CustomRoleSummary[];
    scheduleSummary?: ScheduleSummaryData | null;
    initialTab?: WorkforceTab | 'doctors';
    initialRoleFilter?: string;
    initialStandingFilter?: string;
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
    customRoles = [],
    scheduleSummary = null,
    seatGovernance = null,
    initialTab = 'directory',
    initialRoleFilter = 'all',
    initialStandingFilter = 'all',
}: AdminWorkforceProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const currentUserId = auth?.user?.id ?? null;
    const currentMember = useMemo(
        () => members.find((m) => m.user_id === currentUserId) ?? null,
        [members, currentUserId]
    );
    const actorTenantRole =
        (tenant as { role?: string } | null)?.role ??
        currentMember?.tenant_role ??
        (auth?.user as { role?: string } | null)?.role ??
        '';
    const isCurrentUserOwner = actorTenantRole === 'org_owner';
    const canInviteStaff = Boolean((adminPermissions?.can_invite_staff ?? false) && !isReadOnly);
    const canManageTeam = Boolean((adminPermissions?.can_manage_team ?? false) && !isReadOnly);
    const canVerifyDoctors = Boolean((adminPermissions?.can_verify_doctors ?? false) && !isReadOnly);
    const canManageSchedules = Boolean((adminPermissions?.can_manage_schedules ?? false) && !isReadOnly);
    const canManageRoles = Boolean(
        (adminPermissions?.can_manage_roles ?? adminPermissions?.can_verify_doctors ?? false) && !isReadOnly
    );
    const canManageCustomRoles = Boolean((adminPermissions?.can_manage_custom_roles ?? false) && !isReadOnly);
    const canManageMemberRow = useCallback(
        (m: FoundationMember): boolean => {
            if (!canManageTeam) return false;
            if (m.tenant_role === 'org_owner' && !isCurrentUserOwner) return false;
            if (!canManageRoles && ['org_owner', 'admin', 'branch_admin'].includes(m.tenant_role)) return false;
            return true;
        },
        [canManageRoles, canManageTeam, isCurrentUserOwner]
    );
    const canManageMemberLifecycle = useCallback(
        (m: FoundationMember): boolean => {
            if (!canManageRoles || m.user_id === currentUserId) return false;
            if (m.tenant_role === 'org_owner' && !isCurrentUserOwner) return false;
            return true;
        },
        [canManageRoles, currentUserId, isCurrentUserOwner]
    );
    const isMobile = useIsMobile(768);

    const normalizedInitialTab: WorkforceTab = initialTab === 'doctors' ? 'directory' : initialTab;
    const [activeTab, setActiveTab] = useState<WorkforceTab>(normalizedInitialTab);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    // Modal & Drawer State
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [showStaffFilters, setShowStaffFilters] = useState(false);
    const [selectedMember, setSelectedMember] = useState<FoundationMember | null>(null);
    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [schedulingSubject, setSchedulingSubject] = useState<SchedulableSubject | null>(null);
    const [rejectingDentist, setRejectingDentist] = useState<FoundationDentist | null>(null);
    const [confirmRevokeDentist, setConfirmRevokeDentist] = useState<FoundationDentist | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [confirmRevokeInv, setConfirmRevokeInv] = useState<FoundationInvitation | null>(null);
    const [showCustomRoleModal, setShowCustomRoleModal] = useState(false);
    const [editingCustomRole, setEditingCustomRole] = useState<CustomRoleSummary | null>(null);
    const [confirmArchiveCustomRole, setConfirmArchiveCustomRole] = useState<CustomRoleSummary | null>(null);
    const [busyCustomRoleId, setBusyCustomRoleId] = useState<number | null>(null);
    const [busyInvId, setBusyInvId] = useState<number | null>(null);
    const [busyMatrixKey, setBusyMatrixKey] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Tab 1: Unified Staff Directory Search & Filters
    const [directorySearch, setDirectorySearch] = useState('');
    const [directoryRoleFilter, setDirectoryRoleFilter] = useState(
        initialRoleFilter && initialRoleFilter !== 'all'
            ? initialRoleFilter
            : initialTab === 'doctors'
                ? 'doctor'
                : 'all'
    );
    const [directoryStatusFilter, setDirectoryStatusFilter] = useState('all');
    const [directoryStandingFilter, setDirectoryStandingFilter] = useState(initialStandingFilter || 'all');
    const [directoryBranchFilter, setDirectoryBranchFilter] = useState('all');
    const [directoryPage, setDirectoryPage] = useState(1);
    const [directoryPageSize, setDirectoryPageSize] = useState(10);

    const activeStaffFilterCount = useMemo(() => {
        let count = 0;
        if (directoryRoleFilter !== 'all') count++;
        if (directoryStatusFilter !== 'all') count++;
        if (directoryStandingFilter !== 'all') count++;
        if (directoryBranchFilter !== 'all') count++;
        return count;
    }, [directoryRoleFilter, directoryStatusFilter, directoryStandingFilter, directoryBranchFilter]);

    // Tab 3: Workforce Schedules Search & Filters
    const [scheduleSearch, setScheduleSearch] = useState('');
    const [scheduleRoleFilter, setScheduleRoleFilter] = useState('all');
    const [scheduleBranchFilter, setScheduleBranchFilter] = useState('all');

    // Tab 4: Invitations Search & Filters
    const [invitationSearch, setInvitationSearch] = useState('');
    const [invitationStatusFilter, setInvitationStatusFilter] = useState('all');
    const [isInvitationSheetOpen, setIsInvitationSheetOpen] = useState(false);

    // Tab 6: Roles & Permissions Matrix Search
    const [roleSearchQuery, setRoleSearchQuery] = useState('');

    const branchNameById = useMemo(() => {
        const map = new Map<number, string>();
        branches.forEach((b) => map.set(b.id, b.name));
        return map;
    }, [branches]);

    const dentistByUserId = useMemo(() => {
        const map = new Map<number, FoundationDentist>();
        dentists.forEach((d) => map.set(d.user_id, d));
        return map;
    }, [dentists]);

    const reloadData = useCallback(() => {
        router.reload({ only: ['members', 'dentists', 'invitations', 'branches', 'customRoles', 'scheduleSummary', 'seatGovernance'] });
    }, []);

    const handleDuplicateCustomRole = async (role: CustomRoleSummary) => {
        setBusyCustomRoleId(role.id);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/custom-roles/${role.id}/duplicate`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Duplicated '${role.name}'.`);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to duplicate custom role.'));
        } finally {
            setBusyCustomRoleId(null);
        }
    };

    const handleArchiveCustomRole = async () => {
        if (!confirmArchiveCustomRole) return;
        setBusyCustomRoleId(confirmArchiveCustomRole.id);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/custom-roles/${confirmArchiveCustomRole.id}/archive`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Archived '${confirmArchiveCustomRole.name}'.`);
                setConfirmArchiveCustomRole(null);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to archive custom role.'));
        } finally {
            setBusyCustomRoleId(null);
        }
    };

    const handleRestoreCustomRole = async (role: CustomRoleSummary) => {
        setBusyCustomRoleId(role.id);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/custom-roles/${role.id}/restore`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Restored '${role.name}'.`);
                reloadData();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to restore custom role.'));
        } finally {
            setBusyCustomRoleId(null);
        }
    };

    // TAB 1: Filtered Members (Unified Staff + Conditional Dentist Credentials)
    const filteredMembers = useMemo(() => {
        const needle = directorySearch.trim().toLowerCase();
        return members.filter((m) => {
            if (
                directoryRoleFilter !== 'all' &&
                resolveClinicRoleValue(m.tenant_role, m.staff_category) !== directoryRoleFilter
            ) {
                return false;
            }
            if (directoryStatusFilter !== 'all' && m.status !== directoryStatusFilter) return false;
            if (directoryBranchFilter !== 'all' && !m.assigned_branch_ids.includes(Number(directoryBranchFilter))) return false;
            const docRecord = m.tenant_role === 'doctor' ? dentistByUserId.get(m.user_id) : undefined;
            if (directoryStandingFilter !== 'all') {
                if (m.tenant_role !== 'doctor' || !docRecord) return false;
                if (directoryStandingFilter === 'verified' && !docRecord.is_verified) return false;
                if (
                    directoryStandingFilter === 'pending' &&
                    (docRecord.is_verified || ['rejected', 'invited', 'revoked'].includes(docRecord.verification_status))
                ) {
                    return false;
                }
                if (directoryStandingFilter === 'revoked' && docRecord.verification_status !== 'revoked') return false;
                if (directoryStandingFilter === 'rejected' && docRecord.verification_status !== 'rejected') return false;
            }
            if (!needle) return true;
            return (
                m.name.toLowerCase().includes(needle) ||
                m.email.toLowerCase().includes(needle) ||
                (m.workforce_code ?? '').toLowerCase().includes(needle) ||
                (docRecord?.license_number ?? '').toLowerCase().includes(needle) ||
                (docRecord?.specialization ?? '').toLowerCase().includes(needle)
            );
        });
    }, [
        members,
        dentistByUserId,
        directorySearch,
        directoryRoleFilter,
        directoryStatusFilter,
        directoryStandingFilter,
        directoryBranchFilter,
    ]);

    const paginatedMembers = useMemo(() => {
        const start = (directoryPage - 1) * directoryPageSize;
        return filteredMembers.slice(start, start + directoryPageSize);
    }, [filteredMembers, directoryPage, directoryPageSize]);

    // Doctor credentials & standing are consolidated inside Staff Directory above.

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

    // TAB 4: Invitation Status Constants & Counts
    const invitationStatuses: Array<{ id: string; label: string; tone: StatusTone; dot: string }> = [
        { id: 'all', label: 'All', tone: 'neutral', dot: 'bg-white' },
        { id: 'pending', label: 'Pending', tone: 'warning', dot: 'bg-amber-500' },
        { id: 'accepted', label: 'Accepted', tone: 'success', dot: 'bg-emerald-500' },
        { id: 'revoked', label: 'Revoked', tone: 'danger', dot: 'bg-rose-500' },
        { id: 'expired', label: 'Expired', tone: 'neutral', dot: 'bg-slate-400' },
    ];

    const invitationCounts = useMemo(() => ({
        all: invitations.length,
        pending: invitations.filter((i) => i.status === 'pending').length,
        accepted: invitations.filter((i) => i.status === 'accepted').length,
        revoked: invitations.filter((i) => i.status === 'revoked').length,
        expired: invitations.filter((i) => i.status === 'expired').length,
    }), [invitations]);

    // Doctor Actions
    const handleVerifyDentist = useCallback(async (dentist: FoundationDentist) => {
        if (isSubmitting) return;
        if (!(dentist.license_number ?? '').trim()) {
            setActionMessage(null);
            setActionError(`Please enter a PRC license number for ${dentist.name} before verifying credentials.`);
            setEditingDentist(dentist);
            return;
        }
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/verify`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} verified successfully.`);
                reloadData();
            } else {
                setActionError(res.data?.message || 'Failed to verify doctor.');
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to verify doctor.'));
        } finally {
            setIsSubmitting(false);
        }
    }, [isSubmitting, reloadData]);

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
    const handleSuspendMember = useCallback(async (member: FoundationMember) => {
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
    }, [reloadData]);

    const handleRestoreMember = useCallback(async (member: FoundationMember) => {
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
    }, [reloadData]);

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
                header: 'Role & Credentials',
                kind: 'text',
                sortValue: (m) => m.tenant_role,
                render: (m) => {
                    const docRecord = m.tenant_role === 'doctor' ? dentistByUserId.get(m.user_id) : undefined;
                    const standing = docRecord ? resolveDentistStandingBadge(docRecord.verification_status) : null;
                    const primaryBranchName = docRecord?.primary_branch_id
                        ? branchNameById.get(docRecord.primary_branch_id) ?? null
                        : null;

                    const roleDisplay = parseClinicRoleValue(
                        resolveClinicRoleValue(m.tenant_role, m.staff_category)
                    ).label;

                    return (
                        <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-slate-900 text-xs">
                                    {roleDisplay}
                                </span>
                                {m.custom_role_name && (
                                    <StatusBadge
                                        tone={m.custom_role_status === 'archived' ? 'warning' : 'info'}
                                        size="sm"
                                    >
                                        {m.custom_role_name}
                                        {m.custom_role_status === 'archived' ? ' (Archived)' : ''}
                                    </StatusBadge>
                                )}
                                {standing && (
                                    <StatusBadge tone={standing.tone} dot size="sm">
                                        {standing.label}
                                    </StatusBadge>
                                )}
                            </div>
                            {docRecord && (
                                <div className="text-[11px] text-slate-600 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {docRecord.license_number ? (
                                            <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200/80 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#122a50]">
                                                {docRecord.license_number}
                                            </span>
                                        ) : (
                                            <span className="text-slate-400 italic">
                                                Pending PRC Submission
                                            </span>
                                        )}
                                        <span className="text-slate-600 font-medium">
                                            {docRecord.specialization || 'General Dentistry'}
                                        </span>
                                    </div>
                                    {primaryBranchName && (
                                        <div className="text-[11px] text-slate-500">
                                            Primary: <span className="font-medium text-slate-700">{primaryBranchName}</span>
                                            {docRecord.chair_assignment ? ` · ${docRecord.chair_assignment}` : ''}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                },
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
                    const docRecord = m.tenant_role === 'doctor' ? dentistByUserId.get(m.user_id) : undefined;
                    const isSelf = m.user_id === currentUserId;
                    const canEditProfile = isSelf ? !isReadOnly : canManageMemberRow(m);
                    const canLifecycle = canManageMemberLifecycle(m);
                    const actions: RowAction[] = [
                        {
                            key: 'edit-profile',
                            label: 'Edit Profile & Roles',
                            icon: <Pencil className="h-3.5 w-3.5 text-slate-500" />,
                            onSelect: () => setSelectedMember(m),
                            disabled: !canEditProfile,
                        },
                        {
                            key: 'schedule',
                            label: docRecord ? 'Configure Working Hours' : 'Schedule',
                            icon: <CalendarRange className="h-3.5 w-3.5 text-slate-500" />,
                            onSelect: () => setSchedulingSubject(docRecord ?? m),
                            disabled: !canManageSchedules,
                        },
                    ];
                    if (docRecord) {
                        actions.push({
                            key: 'doctor-credentials',
                            label: 'Edit Credentials',
                            icon: <Award className="h-3.5 w-3.5 text-teal-600" />,
                            onSelect: () => setEditingDentist(docRecord),
                            disabled: !canVerifyDoctors,
                        });
                        if (canVerifyDoctors) {
                            if (!docRecord.is_verified) {
                                actions.push({
                                    key: 'verify-doctor',
                                    label: 'Verify Credentials',
                                    icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
                                    onSelect: () => handleVerifyDentist(docRecord),
                                    disabled: isReadOnly || isSubmitting,
                                });
                                actions.push({
                                    key: 'reject-doctor',
                                    label: 'Reject Credentials',
                                    icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
                                    destructive: true,
                                    onSelect: () => {
                                        setRejectingDentist(docRecord);
                                        setRejectReason('');
                                    },
                                    disabled: isReadOnly || isSubmitting,
                                });
                            } else {
                                actions.push({
                                    key: 'revoke-doctor',
                                    label: 'Revoke Standing',
                                    icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />,
                                    destructive: true,
                                    onSelect: () => setConfirmRevokeDentist(docRecord),
                                    disabled: isReadOnly || isSubmitting,
                                });
                            }
                        }
                    }
                    if (canLifecycle && m.status === 'active') {
                        actions.push({
                            key: 'suspend-account',
                            label: 'Suspend Account',
                            icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
                            destructive: true,
                            onSelect: () => handleSuspendMember(m),
                            disabled: isSubmitting,
                        });
                    } else if (canLifecycle && m.status === 'suspended') {
                        actions.push({
                            key: 'restore-account',
                            label: 'Restore Account',
                            icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
                            onSelect: () => handleRestoreMember(m),
                            disabled: isSubmitting,
                        });
                    }
                    return <RowActionMenu actions={actions} align="end" label={`Actions for ${m.name}`} />;
                },
            },
        ],
        [
            branchNameById,
            canManageMemberLifecycle,
            canManageMemberRow,
            canManageSchedules,
            canVerifyDoctors,
            currentUserId,
            dentistByUserId,
            handleRestoreMember,
            handleSuspendMember,
            handleVerifyDentist,
            isReadOnly,
            isSubmitting,
        ]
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
                nowrap: true,
                className: 'whitespace-nowrap min-w-[200px]',
                cellClassName: 'whitespace-nowrap font-semibold text-slate-900',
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

    const handleDownloadRolesPdf = useCallback(() => {
        const rows = matrixRows;
        if (!rows || rows.length === 0) return;

        const clinicName = tenant?.name || 'DENTRA Manila Dental Clinic';
        const planCode = (seatGovernance?.plan_code || 'PRO').replace('dentra_', '').replace('clinic-', '').toUpperCase();
        const generatedDate = new Date().toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
        });

        const getBadgeClass = (val: string) => {
            const normalized = val.trim().toLowerCase();
            if (!normalized || normalized === '—' || normalized === '-') return 'badge-neutral';
            if (/(none|blocked|denied|isolated|prohibited|\bno\b)/.test(normalized)) return 'badge-danger';
            if (/(view only|read only|read-only|limited|self|unverified|pending)/.test(normalized)) return 'badge-warning';
            if (/(branch|scoped|delegat|assigned)/.test(normalized)) return 'badge-info';
            if (/(full|allow|write|yes|verified|all)/.test(normalized)) return 'badge-success';
            return 'badge-neutral';
        };

        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
        if (!doc) {
            window.print();
            return;
        }

        doc.documentElement.setAttribute('lang', 'en');
        const head = doc.head ?? doc.documentElement.appendChild(doc.createElement('head'));
        const body = doc.body ?? doc.documentElement.appendChild(doc.createElement('body'));

        const metaCharset = doc.createElement('meta');
        metaCharset.setAttribute('charset', 'utf-8');

        const titleEl = doc.createElement('title');
        titleEl.textContent = `Roles & Permissions Governance Matrix - ${clinicName}`;

        const styleEl = doc.createElement('style');
        styleEl.textContent = ROLES_PDF_PRINT_CSS;
        head.replaceChildren(metaCharset, titleEl, styleEl);

        const el = <K extends keyof HTMLElementTagNameMap>(
            tag: K,
            className?: string,
            textContent?: string
        ): HTMLElementTagNameMap[K] => {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            if (textContent !== undefined) node.textContent = textContent;
            return node;
        };

        const header = el('div', 'header');
        const titleGroup = el('div', 'title-group');
        titleGroup.append(
            el('h1', undefined, clinicName),
            el('p', undefined, 'Enterprise Roles & Permissions Governance Matrix (RBAC Authority)')
        );
        const metaGroup = el('div', 'meta-group');
        metaGroup.append(
            el('div', 'meta-badge', `PLAN: ${planCode}`),
            el('div', undefined, `Generated: ${generatedDate}`),
            el('div', undefined, 'Policy Version: DENTRA V2 Security Standard')
        );
        header.append(titleGroup, metaGroup);

        const table = el('table');
        const thead = el('thead');
        const headRow = el('tr');
        const columns: Array<{ label: string; width: string; center?: boolean }> = [
            { label: 'Operational / Clinical Capability', width: '28%' },
            { label: 'Clinic Owner', width: '12%', center: true },
            { label: 'Clinic Admin', width: '12%', center: true },
            { label: 'Branch Manager', width: '12%', center: true },
            { label: 'Doctor (Verified)', width: '12%', center: true },
            { label: 'Doctor (Unverified)', width: '12%', center: true },
            { label: 'Receptionist', width: '12%', center: true },
        ];
        columns.forEach((col) => {
            const th = el('th', col.center ? 'center' : undefined, col.label);
            th.style.width = col.width;
            headRow.appendChild(th);
        });
        thead.appendChild(headRow);

        const tbody = el('tbody');
        rows.forEach((r) => {
            const tr = el('tr');
            tr.appendChild(el('td', 'category-cell', r.category));
            [
                r.org_owner,
                r.admin,
                r.branch_admin,
                r.doctor_verified,
                r.doctor_unverified,
                r.receptionist,
            ].forEach((val) => {
                const td = el('td', 'center');
                td.appendChild(el('span', `badge ${getBadgeClass(val)}`, val));
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
        table.append(thead, tbody);

        const footer = el('div', 'footer');
        const legend = el('div', 'legend');
        const legendTitle = el('span', undefined, 'Legend:');
        legendTitle.style.fontWeight = '700';
        legendTitle.style.color = '#1e293b';
        legend.appendChild(legendTitle);
        (
            [
                ['badge-success', 'Full / Allowed'],
                ['badge-info', 'Branch Scoped'],
                ['badge-warning', 'Limited / View Only'],
                ['badge-danger', 'Denied / Prohibited'],
            ] as const
        ).forEach(([badgeClass, label]) => {
            const item = el('span', 'legend-item');
            item.appendChild(el('span', `badge ${badgeClass}`, label));
            legend.appendChild(item);
        });
        footer.append(legend, el('div', undefined, 'Confidential & Authoritative · DENTRA Dental Platform'));

        body.replaceChildren(header, table, footer);

        iframe.contentWindow?.focus();
        setTimeout(() => {
            iframe.contentWindow?.print();
            setTimeout(() => {
                try {
                    document.body.removeChild(iframe);
                } catch {
                    // ignore
                }
            }, 1000);
        }, 300);
    }, [matrixRows, seatGovernance, tenant]);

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
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-lg sm:text-xl font-bold text-[#122a50] tracking-tight leading-snug">
                                    Workforce Management
                                </h1>
                                {seatGovernance && (
                                    <span className="sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 tabular-nums">
                                        {seatGovernance.reserved_seats}/{seatGovernance.max_users} seats
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500 max-w-2xl">
                                Manage staff accounts, dentist PRC licenses, branches, and permissions.
                            </p>
                        </div>

                        {canInviteStaff && (
                            <div className="hidden sm:flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setShowInviteModal(true)}
                                    data-testid="btn-hero-invite-staff"
                                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[40px] bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap"
                                >
                                    <Send className="h-3.5 w-3.5" />
                                    <span>Invite Staff</span>
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between pt-1">
                        {/* Consolidated 4 Canonical Tabs (Staff, Invitations, Matrix, Roles) */}
                        <div className="w-full sm:w-auto min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                            <div
                                role="tablist"
                                aria-label="Workforce management sections"
                                className="flex sm:inline-flex flex-nowrap items-center gap-0.5 sm:gap-1 p-1 bg-slate-100/90 border border-slate-200/80 rounded-xl w-full sm:w-auto"
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTab === 'directory'}
                                    onClick={() => setActiveTab('directory')}
                                    data-testid="tab-staff-directory"
                                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-1.5 sm:px-3.5 py-2 min-h-[38px] text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'directory'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <Users className="hidden sm:inline-block h-3.5 w-3.5 shrink-0" />
                                    <span>Staff</span>
                                    {dentists.some((d) => !d.is_verified && !['rejected', 'invited', 'revoked'].includes(d.verification_status)) && (
                                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Doctors Awaiting Verification" />
                                    )}
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTab === 'invitations'}
                                    onClick={() => setActiveTab('invitations')}
                                    data-testid="tab-invitations-queue"
                                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-1.5 sm:px-3.5 py-2 min-h-[38px] text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'invitations'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <Mail className="hidden sm:inline-block h-3.5 w-3.5 shrink-0" />
                                    <span>Invitations</span>
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTab === 'matrix'}
                                    onClick={() => setActiveTab('matrix')}
                                    data-testid="tab-branch-matrix"
                                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-1.5 sm:px-3.5 py-2 min-h-[38px] text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'matrix'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <UserCheck className="hidden sm:inline-block h-3.5 w-3.5 shrink-0" />
                                    <span>Matrix</span>
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeTab === 'roles'}
                                    onClick={() => setActiveTab('roles')}
                                    data-testid="tab-roles-matrix"
                                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-1.5 sm:px-3.5 py-2 min-h-[38px] text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap select-none ${activeTab === 'roles'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <ShieldAlert className="hidden sm:inline-block h-3.5 w-3.5 shrink-0" />
                                    <span>Roles</span>
                                </button>
                            </div>
                        </div>

                        {canInviteStaff && (
                            <div className="sm:hidden w-full">
                                <button
                                    type="button"
                                    onClick={() => setShowInviteModal(true)}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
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
                        {!isMobile ? (
                            <section
                                aria-label="Staff directory search and filters"
                                className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 sm:px-5 shadow-2xs space-y-3"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <div className="relative flex-1 min-w-0">
                                        <i className="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" aria-hidden="true" />
                                        <input
                                            type="text"
                                            data-testid="workforce-search-input"
                                            aria-label="Search staff directory"
                                            value={directorySearch}
                                            onChange={(e) => {
                                                setDirectorySearch(e.target.value);
                                                setDirectoryPage(1);
                                            }}
                                            placeholder="Search by employee name, email, ID, PRC license, or specialization..."
                                            className="w-full h-9 pl-9 pr-8 bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50] transition"
                                        />
                                        {directorySearch && (
                                            <button
                                                type="button"
                                                aria-label="Clear search"
                                                onClick={() => {
                                                    setDirectorySearch('');
                                                    setDirectoryPage(1);
                                                }}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                                            >
                                                <i className="bi bi-x-circle-fill text-xs" aria-hidden="true" />
                                            </button>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2.5 shrink-0 text-xs">
                                        <span className="text-slate-500 font-medium tabular-nums whitespace-nowrap">
                                            Showing <strong className="text-slate-800">{filteredMembers.length}</strong> of {members.length}
                                        </span>
                                        {(activeStaffFilterCount > 0 || directorySearch.trim().length > 0) && (
                                            <button
                                                type="button"
                                                data-testid="btn-reset-staff-filters"
                                                onClick={() => {
                                                    setDirectorySearch('');
                                                    setDirectoryRoleFilter('all');
                                                    setDirectoryStatusFilter('all');
                                                    setDirectoryStandingFilter('all');
                                                    setDirectoryBranchFilter('all');
                                                    setDirectoryPage(1);
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition cursor-pointer whitespace-nowrap"
                                            >
                                                <span>Reset filters</span>
                                                {activeStaffFilterCount > 0 && (
                                                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#122a50]/10 px-1 text-[10px] font-bold text-[#122a50]">
                                                        {activeStaffFilterCount}
                                                    </span>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2.5 border-t border-slate-100">
                                    <div className="space-y-1">
                                        <label htmlFor="filter-role" className="block text-[11px] font-semibold text-slate-500">
                                            Role
                                        </label>
                                        <CustomSelect
                                            id="filter-role"
                                            value={directoryRoleFilter}
                                            onChange={(val) => {
                                                setDirectoryRoleFilter(val);
                                                setDirectoryPage(1);
                                            }}
                                            ariaLabel="Role"
                                            sheetTitle="Filter by Role"
                                            triggerClassName="rounded-lg min-h-[38px]"
                                            options={[
                                                { value: 'all', label: 'All Roles' },
                                                ...CLINIC_ROLE_CHOICES.map((choice) => ({
                                                    value: choice.value,
                                                    label: choice.label,
                                                })),
                                            ]}
                                        />
                                    </div>

                                    <div className="space-y-1">
                                        <label htmlFor="filter-status" className="block text-[11px] font-semibold text-slate-500">
                                            Status
                                        </label>
                                        <CustomSelect
                                            id="filter-status"
                                            value={directoryStatusFilter}
                                            onChange={(val) => {
                                                setDirectoryStatusFilter(val);
                                                setDirectoryPage(1);
                                            }}
                                            ariaLabel="Status"
                                            sheetTitle="Filter by Status"
                                            triggerClassName="rounded-lg min-h-[38px]"
                                            options={[
                                                { value: 'all', label: 'All Statuses' },
                                                { value: 'active', label: 'Active' },
                                                { value: 'suspended', label: 'Suspended' },
                                            ]}
                                        />
                                    </div>

                                    {dentists.length > 0 && (
                                        <div className="space-y-1">
                                            <label htmlFor="filter-standing" className="block text-[11px] font-semibold text-slate-500">
                                                Doctor Standing
                                            </label>
                                            <CustomSelect
                                                id="filter-standing"
                                                value={directoryStandingFilter}
                                                onChange={(val) => {
                                                    setDirectoryStandingFilter(val);
                                                    setDirectoryPage(1);
                                                }}
                                                ariaLabel="Doctor Standing"
                                                sheetTitle="Filter by Doctor Standing"
                                                triggerClassName="rounded-lg min-h-[38px]"
                                                options={[
                                                    { value: 'all', label: 'All Standings' },
                                                    { value: 'verified', label: 'Verified PRC' },
                                                    { value: 'pending', label: 'Pending Review' },
                                                    { value: 'revoked', label: 'Revoked' },
                                                    { value: 'rejected', label: 'Rejected' },
                                                ]}
                                            />
                                        </div>
                                    )}

                                    {branches.length > 1 && (
                                        <div className="space-y-1">
                                            <label htmlFor="filter-branch" className="block text-[11px] font-semibold text-slate-500">
                                                Branch
                                            </label>
                                            <CustomSelect
                                                id="filter-branch"
                                                value={directoryBranchFilter}
                                                onChange={(val) => {
                                                    setDirectoryBranchFilter(val);
                                                    setDirectoryPage(1);
                                                }}
                                                ariaLabel="Branch"
                                                sheetTitle="Filter by Branch"
                                                triggerClassName="rounded-lg min-h-[38px]"
                                                options={[
                                                    { value: 'all', label: 'All Branches' },
                                                    ...branches.map((b) => ({
                                                        value: String(b.id),
                                                        label: b.name,
                                                    })),
                                                ]}
                                            />
                                        </div>
                                    )}
                                </div>
                            </section>
                        ) : (
                            <div className="space-y-2">
                                {/* Full-width Search */}
                                <div className="relative w-full">
                                    <i className="bi bi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                                    <input
                                        type="text"
                                        data-testid="workforce-search-input-mobile"
                                        value={directorySearch}
                                        onChange={(e) => {
                                            setDirectorySearch(e.target.value);
                                            setDirectoryPage(1);
                                        }}
                                        placeholder="Search name, email, ID, or PRC..."
                                        className="w-full min-h-[44px] pl-9 pr-9 py-2.5 bg-white border border-slate-200/90 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                    />
                                    {directorySearch && (
                                        <button
                                            type="button"
                                            onClick={() => setDirectorySearch('')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                        >
                                            <i className="bi bi-x-circle-fill text-xs" />
                                        </button>
                                    )}
                                </div>

                                {/* Mobile Filter Controls */}
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        data-testid="btn-open-staff-filters"
                                        onClick={() => setShowStaffFilters(true)}
                                        className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${activeStaffFilterCount > 0
                                            ? 'bg-[#122a50] text-white border-[#122a50]'
                                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                            }`}
                                    >
                                        <i className="bi bi-sliders text-xs" />
                                        <span>Filters {activeStaffFilterCount > 0 ? `(${activeStaffFilterCount})` : ''}</span>
                                    </button>
                                    {activeStaffFilterCount > 0 ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDirectoryRoleFilter('all');
                                                setDirectoryStatusFilter('all');
                                                setDirectoryStandingFilter('all');
                                                setDirectoryBranchFilter('all');
                                            }}
                                            className="min-h-[42px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition cursor-pointer"
                                        >
                                            Reset Filters
                                        </button>
                                    ) : (
                                        <div className="flex items-center justify-center text-xs font-semibold text-slate-500 bg-slate-50 border border-slate-200/70 rounded-xl">
                                            {filteredMembers.length} Staff Members
                                        </div>
                                    )}
                                </div>

                                {/* Mobile Filter Sheet */}
                                <MobileFilterSheet
                                    title="Filter Staff Directory"
                                    subtitle="Filter by role, account status, doctor standing, and branch assignment"
                                    activeFilterCount={activeStaffFilterCount}
                                    isOpen={showStaffFilters}
                                    onClose={() => setShowStaffFilters(false)}
                                    onReset={() => {
                                        setDirectoryRoleFilter('all');
                                        setDirectoryStatusFilter('all');
                                        setDirectoryStandingFilter('all');
                                        setDirectoryBranchFilter('all');
                                    }}
                                    onApply={() => setShowStaffFilters(false)}
                                >
                                    <div className="space-y-1.5">
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                            Employee Role
                                        </label>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            {[
                                                { id: 'all', label: 'All Roles' },
                                                ...CLINIC_ROLE_CHOICES.map((choice) => ({
                                                    id: choice.value,
                                                    label: choice.label,
                                                })),
                                            ].map((r) => (
                                                <button
                                                    key={r.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setDirectoryRoleFilter(r.id);
                                                        setDirectoryPage(1);
                                                    }}
                                                    className={`py-2 px-2.5 text-xs font-bold rounded-xl text-center border transition cursor-pointer ${directoryRoleFilter === r.id
                                                        ? 'bg-[#122a50] text-white border-[#122a50] shadow-xs'
                                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                        }`}
                                                >
                                                    {r.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                            Account Status
                                        </label>
                                        <div className="grid grid-cols-3 gap-1.5">
                                            {[
                                                { id: 'all', label: 'All' },
                                                { id: 'active', label: 'Active' },
                                                { id: 'suspended', label: 'Suspended' },
                                            ].map((s) => (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    onClick={() => setDirectoryStatusFilter(s.id)}
                                                    className={`py-2 px-2 text-xs font-bold rounded-xl text-center border transition cursor-pointer ${directoryStatusFilter === s.id
                                                        ? 'bg-[#122a50] text-white border-[#122a50] shadow-xs'
                                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                        }`}
                                                >
                                                    {s.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {dentists.length > 0 && (
                                        <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                                Doctor PRC Standing
                                            </label>
                                            <div className="grid grid-cols-2 gap-1.5">
                                                {[
                                                    { id: 'all', label: 'All Standings' },
                                                    { id: 'verified', label: 'Verified PRC' },
                                                    { id: 'pending', label: 'Pending Review' },
                                                    { id: 'revoked', label: 'Revoked' },
                                                    { id: 'rejected', label: 'Rejected' },
                                                ].map((st) => (
                                                    <button
                                                        key={st.id}
                                                        type="button"
                                                        onClick={() => setDirectoryStandingFilter(st.id)}
                                                        className={`py-2 px-2 text-xs font-bold rounded-xl text-center border transition cursor-pointer ${directoryStandingFilter === st.id
                                                            ? 'bg-[#122a50] text-white border-[#122a50] shadow-xs'
                                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                            }`}
                                                    >
                                                        {st.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {branches.length > 1 && (
                                        <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                                Branch Assignment
                                            </label>
                                            <div className="space-y-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setDirectoryBranchFilter('all')}
                                                    className={`w-full py-2 px-3 text-xs font-bold rounded-xl text-left border transition cursor-pointer ${directoryBranchFilter === 'all'
                                                        ? 'bg-[#122a50] text-white border-[#122a50]'
                                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                        }`}
                                                >
                                                    All Branches (Global)
                                                </button>
                                                {branches.map((b) => (
                                                    <button
                                                        key={b.id}
                                                        type="button"
                                                        onClick={() => setDirectoryBranchFilter(String(b.id))}
                                                        className={`w-full py-2 px-3 text-xs font-bold rounded-xl text-left border transition cursor-pointer ${directoryBranchFilter === String(b.id)
                                                            ? 'bg-[#122a50] text-white border-[#122a50]'
                                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                                            }`}
                                                    >
                                                        {b.name}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </MobileFilterSheet>
                            </div>
                        )}

                        {/* Content: Desktop DataTable vs Mobile Staff Cards */}
                        {!isMobile ? (
                            <DataTable
                                caption="Staff Directory"
                                testId="staff-directory-table"
                                columns={memberColumns}
                                data={paginatedMembers}
                                getRowKey={(m) => String(m.user_id)}
                                emptyState={{
                                    title: 'No workforce members found',
                                    description: 'Try adjusting your search or filter criteria.',
                                    icon: 'bi-people',
                                }}
                            />
                        ) : (
                            <div className="space-y-3">
                                {paginatedMembers.length > 0 ? (
                                    paginatedMembers.map((m) => {
                                        const docRecord = m.tenant_role === 'doctor' ? dentistByUserId.get(m.user_id) ?? null : null;
                                        return (
                                            <WorkforceStaffCard
                                                key={m.user_id}
                                                member={m}
                                                dentist={docRecord}
                                                branchNameById={branchNameById}
                                                currentUserId={currentUserId}
                                                canManageTeam={m.user_id === currentUserId ? !isReadOnly : canManageMemberRow(m)}
                                                canManageLifecycle={canManageMemberLifecycle(m)}
                                                canManageSchedules={canManageSchedules}
                                                canVerifyDoctors={canVerifyDoctors}
                                                isDoctorVerified={docRecord?.is_verified ?? false}
                                                isReadOnly={isReadOnly}
                                                isSubmitting={isSubmitting}
                                                isDoctor={m.tenant_role === 'doctor'}
                                                onViewProfile={() => setSelectedMember(m)}
                                                onEditProfile={() => setSelectedMember(m)}
                                                onConfigureSchedule={() => setSchedulingSubject(docRecord ?? m)}
                                                onDoctorCredentials={() => {
                                                    if (docRecord) setEditingDentist(docRecord);
                                                }}
                                                onVerifyDoctor={() => {
                                                    if (docRecord) handleVerifyDentist(docRecord);
                                                }}
                                                onRejectDoctor={() => {
                                                    if (docRecord) {
                                                        setRejectingDentist(docRecord);
                                                        setRejectReason('');
                                                    }
                                                }}
                                                onRevokeDoctor={() => {
                                                    if (docRecord) setConfirmRevokeDentist(docRecord);
                                                }}
                                                onSuspend={handleSuspendMember}
                                                onRestore={handleRestoreMember}
                                            />
                                        );
                                    })
                                ) : (
                                    <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
                                        <i className="bi bi-people text-3xl text-slate-300 block" />
                                        <h4 className="font-bold text-slate-800 text-sm">No workforce members found</h4>
                                        <p className="text-xs text-slate-500">Try adjusting your search or filter criteria.</p>
                                    </div>
                                )}
                            </div>
                        )}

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

                {/* TAB 3: WORKFORCE SCHEDULES (Doctors AND Receptionists/Staff) */}
                {activeTab === 'schedules' && (
                    <div className="space-y-4" data-testid="section-workforce-schedules">
                        {scheduleSummary && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs text-xs">
                                <div className="p-2 sm:p-0">
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Total Workforce</span>
                                    <span className="text-base sm:text-lg font-bold text-slate-800 tabular-nums">{members.length} Employees</span>
                                </div>
                                <div className="p-2 sm:p-0">
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Doctors</span>
                                    <span className="text-base sm:text-lg font-bold text-teal-700 tabular-nums">{dentists.length} Clinicians</span>
                                </div>
                                <div className="p-2 sm:p-0">
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Reception &amp; Staff</span>
                                    <span className="text-base sm:text-lg font-bold text-blue-700 tabular-nums">{members.length - dentists.length} Staff</span>
                                </div>
                                <div className="p-2 sm:p-0">
                                    <span className="block text-[10px] font-bold uppercase text-slate-400">Active Branches</span>
                                    <span className="text-base sm:text-lg font-bold text-slate-800 tabular-nums">{branches.length} Locations</span>
                                </div>
                            </div>
                        )}

                        {!isMobile ? (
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
                        ) : (
                            <div className="space-y-2.5">
                                <div className="relative w-full">
                                    <i className="bi bi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                                    <input
                                        type="text"
                                        data-testid="schedule-search-input-mobile"
                                        value={scheduleSearch}
                                        onChange={(e) => setScheduleSearch(e.target.value)}
                                        placeholder="Search employee schedule by name or role..."
                                        className="w-full pl-9 pr-9 py-2.5 bg-white border border-slate-200/90 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                    />
                                    {scheduleSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setScheduleSearch('')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                        >
                                            <i className="bi bi-x-circle-fill text-xs" />
                                        </button>
                                    )}
                                </div>

                                <div className="w-full overflow-x-auto no-scrollbar scroll-smooth overscroll-x-contain py-1">
                                    <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-max">
                                        {[
                                            { id: 'all', label: 'All Workforce' },
                                            { id: 'doctor', label: 'Doctors Only' },
                                            { id: 'receptionist', label: 'Receptionists Only' },
                                        ].map((item) => (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => setScheduleRoleFilter(item.id)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer select-none whitespace-nowrap ${scheduleRoleFilter === item.id
                                                    ? 'bg-[#122a50] text-white shadow-xs'
                                                    : 'text-slate-600 hover:bg-white/60'
                                                    }`}
                                            >
                                                {item.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {!isMobile ? (
                            <DataTable
                                caption="Unified Workforce Shift & Working Schedules"
                                testId="workforce-schedules-table"
                                columns={scheduleColumns}
                                data={filteredScheduleSubjects}
                                getRowKey={(m) => String(m.user_id)}
                                emptyState={{
                                    title: 'No employee schedules found',
                                    description: 'Try adjusting your search or filter criteria.',
                                    icon: 'bi-calendar-week',
                                }}
                            />
                        ) : (
                            <div className="space-y-3">
                                {filteredScheduleSubjects.length > 0 ? (
                                    filteredScheduleSubjects.map((m) => (
                                        <MobileShiftScheduleCard
                                            key={m.user_id}
                                            member={m}
                                            branchNameById={branchNameById}
                                            canManageSchedules={canManageSchedules}
                                            onConfigureSchedule={setSchedulingSubject}
                                        />
                                    ))
                                ) : (
                                    <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
                                        <i className="bi bi-calendar-week text-3xl text-slate-300 block" />
                                        <h4 className="font-bold text-slate-800 text-sm">No employee schedules found</h4>
                                        <p className="text-xs text-slate-500">Try adjusting your search or role filter.</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 4: INVITATIONS QUEUE */}
                {activeTab === 'invitations' && (
                    <div className="space-y-4" data-testid="section-invitations-queue">
                        {/* Unified Single-Row (Desktop) & Compact Preference Control (Mobile) */}
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                            {/* Search Bar (Left on Desktop, Full Width on Mobile) */}
                            <div className="relative flex-1 max-w-full md:max-w-xs lg:max-w-sm">
                                <i className="bi bi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                                <input
                                    type="text"
                                    data-testid="invitation-search-input"
                                    value={invitationSearch}
                                    onChange={(e) => setInvitationSearch(e.target.value)}
                                    placeholder="Search pending invitations by email or name..."
                                    className="w-full pl-9 pr-8 py-2 bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200/90 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#122a50] transition"
                                />
                                {invitationSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setInvitationSearch('')}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                    >
                                        <i className="bi bi-x-circle-fill text-xs" />
                                    </button>
                                )}
                            </div>

                            {/* Desktop: Status Filter Buttons in the EXACT SAME ROW (All, Pending, Accepted, Revoked, Expired) */}
                            <div className="hidden md:flex items-center gap-1 p-1 bg-slate-100/90 border border-slate-200/80 rounded-xl shrink-0">
                                {invitationStatuses.map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setInvitationStatusFilter(item.id)}
                                        data-testid={`invitation-filter-badge-${item.id}`}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer select-none whitespace-nowrap ${invitationStatusFilter === item.id
                                            ? 'bg-[#122a50] text-white shadow-xs'
                                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                            }`}
                                    >
                                        <span>{item.label}</span>
                                        <span
                                            className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums ${invitationStatusFilter === item.id
                                                ? 'bg-white/20 text-white'
                                                : 'bg-slate-200 text-slate-700'
                                                }`}
                                        >
                                            {invitationCounts[item.id as keyof typeof invitationCounts] ?? 0}
                                        </span>
                                    </button>
                                ))}
                            </div>

                            {/* Mobile: 3 Compact Buttons (All, Pending, More) with Reduced Width */}
                            <div className="grid grid-cols-3 gap-1.5 md:hidden w-full p-1 bg-slate-100/90 border border-slate-200/80 rounded-xl">
                                <button
                                    type="button"
                                    onClick={() => setInvitationStatusFilter('all')}
                                    data-testid="invitation-mobile-btn-all"
                                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer truncate ${invitationStatusFilter === 'all'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <span>All</span>
                                    <span
                                        className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ${invitationStatusFilter === 'all'
                                            ? 'bg-white/20 text-white'
                                            : 'bg-slate-200 text-slate-700'
                                            }`}
                                    >
                                        {invitationCounts.all}
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setInvitationStatusFilter('pending')}
                                    data-testid="invitation-mobile-btn-pending"
                                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer truncate ${invitationStatusFilter === 'pending'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <span>Pending</span>
                                    <span
                                        className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ${invitationStatusFilter === 'pending'
                                            ? 'bg-white/20 text-white'
                                            : 'bg-slate-200 text-slate-700'
                                            }`}
                                    >
                                        {invitationCounts.pending}
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsInvitationSheetOpen(true)}
                                    data-testid="filter-badges-burger-btn"
                                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer truncate ${invitationStatusFilter !== 'all' && invitationStatusFilter !== 'pending'
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white/60'
                                        }`}
                                >
                                    <i className="bi bi-list text-sm" />
                                    <span>
                                        {invitationStatusFilter !== 'all' && invitationStatusFilter !== 'pending'
                                            ? invitationStatusFilter.charAt(0).toUpperCase() + invitationStatusFilter.slice(1)
                                            : 'More'}
                                    </span>
                                </button>
                            </div>
                        </div>

                        {/* Mobile Status Preference BottomSheet */}
                        <BottomSheet
                            isOpen={isInvitationSheetOpen}
                            onClose={() => setIsInvitationSheetOpen(false)}
                            title="Invitation Status Preferences"
                            subtitle="Select invitation queue status"
                            testId="table-toolbar-status-sheet"
                        >
                            <div className="space-y-1.5 p-1">
                                {invitationStatuses.map((item) => {
                                    const count = invitationCounts[item.id as keyof typeof invitationCounts] ?? 0;
                                    const active = invitationStatusFilter === item.id;
                                    return (
                                        <button
                                            key={`sheet-${item.id}`}
                                            type="button"
                                            onClick={() => {
                                                setInvitationStatusFilter(item.id);
                                                setIsInvitationSheetOpen(false);
                                            }}
                                            data-testid={`sheet-badge-${item.id}`}
                                            className={`w-full flex items-center justify-between p-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${active
                                                ? 'bg-[#122a50] text-white shadow-xs'
                                                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-100'
                                                }`}
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <span className={`h-2.5 w-2.5 rounded-full ${item.dot}`} />
                                                <span className="text-sm">{item.label}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${active
                                                        ? 'bg-white/20 text-white'
                                                        : 'bg-slate-200 text-slate-700'
                                                        }`}
                                                >
                                                    {count}
                                                </span>
                                                {active && (
                                                    <i className="bi bi-check2 text-lg text-white ml-1" />
                                                )}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </BottomSheet>

                        {!isMobile ? (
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
                                        render: (inv) => {
                                            const roleLabel = parseClinicRoleValue(
                                                resolveClinicRoleValue(inv.role, inv.staff_category)
                                            ).label;
                                            return (
                                                <span className="font-semibold text-slate-800 text-xs">{roleLabel}</span>
                                            );
                                        },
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
                                        render: (inv) => {
                                            const canActOnInvitation =
                                                canInviteStaff &&
                                                (canManageRoles ||
                                                    (!['org_owner', 'admin', 'branch_admin'].includes(inv.role) &&
                                                        (!currentMember ||
                                                            inv.branch_ids.every((id) =>
                                                                currentMember.assigned_branch_ids.includes(id)
                                                            ))));
                                            return (
                                                <div className="flex items-center justify-end gap-1.5">
                                                    {inv.status === 'pending' && canActOnInvitation && (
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
                                            );
                                        },
                                    },
                                ]}
                                data={filteredInvitations}
                                getRowKey={(inv) => String(inv.id)}
                                emptyState={{
                                    title: 'No invitations found',
                                    description: 'Try adjusting your search or filter criteria.',
                                    icon: 'bi-envelope',
                                }}
                            />
                        ) : (
                            <div className="space-y-3">
                                {filteredInvitations.length > 0 ? (
                                    filteredInvitations.map((inv) => {
                                        const canActOnInvitation =
                                            canInviteStaff &&
                                            (canManageRoles ||
                                                (!['org_owner', 'admin', 'branch_admin'].includes(inv.role) &&
                                                    (!currentMember ||
                                                        inv.branch_ids.every((id) =>
                                                            currentMember.assigned_branch_ids.includes(id)
                                                        ))));
                                        return (
                                            <WorkforceInvitationCard
                                                key={inv.id}
                                                invitation={inv}
                                                branchNameById={branchNameById}
                                                canManageInvitations={canActOnInvitation}
                                                isReadOnly={isReadOnly}
                                                isBusy={busyInvId === inv.id}
                                                onResend={handleResendInvitation}
                                                onRevoke={setConfirmRevokeInv}
                                            />
                                        );
                                    })
                                ) : (
                                    <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
                                        <i className="bi bi-envelope text-3xl text-slate-300 block" />
                                        <h4 className="font-bold text-slate-800 text-sm">No invitations found</h4>
                                        <p className="text-xs text-slate-500">Try adjusting your search or status filter.</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 5: BRANCH ASSIGNMENT MATRIX */}
                {activeTab === 'matrix' && (
                    <div className="space-y-4" data-testid="section-branch-matrix">
                        {!isMobile ? (
                            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs overflow-x-auto relative">
                                <table className="w-full text-xs text-left text-slate-600 border-separate border-spacing-0">
                                    <thead className="bg-slate-50 text-slate-700 uppercase font-bold text-[10px]">
                                        <tr>
                                            <th className="px-4 py-3 sticky left-0 z-20 bg-slate-50 border-b border-r border-slate-200 shadow-[1px_0_0_0_#e2e8f0] whitespace-nowrap">
                                                Employee Name
                                            </th>
                                            <th className="px-4 py-3 border-b border-slate-200 whitespace-nowrap">Role</th>
                                            {branches.map((b) => (
                                                <th key={b.id} className="px-4 py-3 text-center border-b border-slate-200 whitespace-nowrap">
                                                    {b.name}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-medium">
                                        {members.map((m) => (
                                            <tr key={m.user_id} className="hover:bg-slate-50/50 group">
                                                <td className="px-4 py-3 font-bold text-slate-900 sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-b border-r border-slate-200/80 shadow-[1px_0_0_0_#f1f5f9] whitespace-nowrap">
                                                    {m.name}
                                                </td>
                                                <td className="px-4 py-3 border-b border-slate-100 whitespace-nowrap">
                                                    {formatRoleLabel(m.tenant_role)}
                                                </td>
                                                {branches.map((b) => {
                                                    const isAssigned = m.assigned_branch_ids.includes(b.id);
                                                    const isBusy = busyMatrixKey === `${m.user_id}-${b.id}`;
                                                    const canToggleBranch =
                                                        canManageMemberRow(m) &&
                                                        (canManageRoles ||
                                                            !currentMember ||
                                                            currentMember.assigned_branch_ids.includes(b.id));
                                                    return (
                                                        <td key={b.id} className="px-4 py-3 text-center border-b border-slate-100 whitespace-nowrap">
                                                            <button
                                                                type="button"
                                                                disabled={isBusy || isReadOnly || !canToggleBranch}
                                                                onClick={() => handleToggleBranchAssignment(m, b.id, isAssigned)}
                                                                className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                                                                    isBusy || isReadOnly || !canToggleBranch
                                                                        ? 'opacity-50 cursor-not-allowed'
                                                                        : 'cursor-pointer'
                                                                } ${isAssigned
                                                                    ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                                                    : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                                                                    }`}
                                                            >
                                                                {isBusy ? '...' : isAssigned ? 'Assigned' : '+ Add'}
                                                            </button>
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {members.map((m) => (
                                    <WorkforceMatrixInspectorCard
                                        key={m.user_id}
                                        member={m}
                                        branches={branches}
                                        busyKey={busyMatrixKey}
                                        canManageMatrix={canManageMemberRow(m)}
                                        canToggleBranch={(branchId) =>
                                            canManageMemberRow(m) &&
                                            (canManageRoles ||
                                                !currentMember ||
                                                currentMember.assigned_branch_ids.includes(branchId))
                                        }
                                        isReadOnly={isReadOnly}
                                        onToggleBranch={handleToggleBranchAssignment}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 6: ROLES & PERMISSIONS MATRIX */}
                {activeTab === 'roles' && (
                    <div className="space-y-5" data-testid="section-roles-matrix">
                        {/* Owner-Managed Custom Checklist Roles */}
                        <div
                            data-testid="custom-roles-section"
                            className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-2xs space-y-4"
                        >
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h3 className="text-sm font-bold text-[#122a50] flex items-center gap-2">
                                        <span>Custom Checklist Roles</span>
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                                            {customRoles.length}
                                        </span>
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Create clinic-specific role templates using permission checkboxes. Owner governance and PRC signing remain strictly locked.
                                    </p>
                                </div>
                                {canManageCustomRoles ? (
                                    <button
                                        type="button"
                                        data-testid="btn-create-custom-role"
                                        onClick={() => {
                                            setEditingCustomRole(null);
                                            setShowCustomRoleModal(true);
                                        }}
                                        className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-[#122a50] hover:bg-[#1a3a6c] active:scale-[0.98] transition shadow-xs cursor-pointer whitespace-nowrap min-h-[40px]"
                                    >
                                        <span>+ Create Custom Role</span>
                                    </button>
                                ) : (
                                    <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
                                        Clinic Owner governance required to create or modify custom roles
                                    </span>
                                )}
                            </div>

                            {customRoles.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-xs text-slate-500">
                                    No custom checklist roles defined yet. Use &ldquo;Create Custom Role&rdquo; to compose reusable roles like Head Front Desk or Senior Dental Assistant.
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="custom-roles-list">
                                    {customRoles.map((role) => {
                                        const isArchived = role.status === 'archived';
                                        const isBusy = busyCustomRoleId === role.id;
                                        return (
                                            <div
                                                key={role.id}
                                                data-testid={`custom-role-card-${role.id}`}
                                                className={`rounded-xl border p-3.5 space-y-2.5 transition ${
                                                    isArchived
                                                        ? 'border-slate-200 bg-slate-50/70 opacity-85'
                                                        : 'border-slate-200 bg-white'
                                                }`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <h4 className="font-bold text-sm text-slate-900 truncate">
                                                                {role.name}
                                                            </h4>
                                                            <StatusBadge tone={isArchived ? 'neutral' : 'success'} size="sm">
                                                                {isArchived ? 'Archived' : 'Active'}
                                                            </StatusBadge>
                                                        </div>
                                                        {role.description && (
                                                            <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                                                                {role.description}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md whitespace-nowrap">
                                                        {role.permissions.length} perms
                                                    </span>
                                                </div>

                                                <div className="flex flex-wrap gap-1">
                                                    {role.permissions.slice(0, 5).map((perm) => (
                                                        <span
                                                            key={perm}
                                                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-teal-50/80 border border-teal-200/70 text-[10px] font-mono text-teal-900"
                                                        >
                                                            {perm}
                                                        </span>
                                                    ))}
                                                    {role.permissions.length > 5 && (
                                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                                                            +{role.permissions.length - 5} more
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                                                    <span className="text-slate-500">
                                                        Assigned members:{' '}
                                                        <strong className="text-slate-800">{role.assigned_members_count}</strong>
                                                        {role.assigned_members && role.assigned_members.length > 0 && (
                                                            <span className="ml-1 text-slate-400">
                                                                ({role.assigned_members.map((m) => m.name).slice(0, 2).join(', ')}
                                                                {role.assigned_members.length > 2 ? ', …' : ''})
                                                            </span>
                                                        )}
                                                    </span>

                                                    {canManageCustomRoles && (
                                                        <div className="flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                data-testid={`btn-edit-custom-role-${role.id}`}
                                                                onClick={() => {
                                                                    setEditingCustomRole(role);
                                                                    setShowCustomRoleModal(true);
                                                                }}
                                                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={isBusy}
                                                                data-testid={`btn-duplicate-custom-role-${role.id}`}
                                                                onClick={() => handleDuplicateCustomRole(role)}
                                                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                                                            >
                                                                Duplicate
                                                            </button>
                                                            {isArchived ? (
                                                                <button
                                                                    type="button"
                                                                    disabled={isBusy}
                                                                    data-testid={`btn-restore-custom-role-${role.id}`}
                                                                    onClick={() => handleRestoreCustomRole(role)}
                                                                    className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
                                                                >
                                                                    Restore
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    disabled={isBusy}
                                                                    data-testid={`btn-archive-custom-role-${role.id}`}
                                                                    onClick={() => setConfirmArchiveCustomRole(role)}
                                                                    className="px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold cursor-pointer"
                                                                >
                                                                    Archive
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {seatGovernance ? (
                            !isMobile ? (
                                <DataTable
                                    caption="Roles and permissions governance matrix"
                                    testId="roles-permissions-matrix"
                                    columns={roleColumns}
                                    data={filteredRoleRows}
                                    getRowKey={(row) => row.category}
                                    density="compact"
                                    stickyHeader
                                    stickyFirstColumn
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
                                            actions={
                                                <button
                                                    type="button"
                                                    data-testid="btn-download-roles-pdf"
                                                    onClick={handleDownloadRolesPdf}
                                                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-[#122a50] hover:bg-[#1a3a6c] active:scale-[0.98] transition shadow-xs cursor-pointer whitespace-nowrap min-h-[40px]"
                                                    title="Download Enterprise Roles & Permissions Matrix PDF (Landscape)"
                                                >
                                                    <FileDown className="h-4 w-4 text-teal-400" />
                                                    <span>Download Roles Matrix</span>
                                                </button>
                                            }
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
                                <div className="space-y-3">
                                    <div className="space-y-2">
                                        <div className="relative w-full">
                                            <i className="bi bi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
                                            <input
                                                type="text"
                                                data-testid="roles-search-input-mobile"
                                                value={roleSearchQuery}
                                                onChange={(e) => setRoleSearchQuery(e.target.value)}
                                                placeholder="Search capabilities or access levels..."
                                                className="w-full pl-9 pr-9 py-2.5 bg-white border border-slate-200/90 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                                            />
                                            {roleSearchQuery && (
                                                <button
                                                    type="button"
                                                    onClick={() => setRoleSearchQuery('')}
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                                                >
                                                    <i className="bi bi-x-circle-fill text-xs" />
                                                </button>
                                            )}
                                        </div>

                                        <button
                                            type="button"
                                            data-testid="btn-download-roles-pdf-mobile"
                                            onClick={handleDownloadRolesPdf}
                                            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-[#122a50] hover:bg-[#1a3a6c] active:scale-[0.98] transition shadow-xs cursor-pointer"
                                        >
                                            <FileDown className="h-4 w-4 text-teal-400" />
                                            <span>Download Roles Matrix</span>
                                        </button>
                                    </div>

                                    <div className="space-y-3" data-testid="roles-permissions-matrix">
                                        {filteredRoleRows.length > 0 ? (
                                            filteredRoleRows.map((row) => (
                                                <WorkforceRoleCapabilityCard key={row.category} row={row} />
                                            ))
                                        ) : (
                                            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
                                                <i className="bi bi-shield-lock text-3xl text-slate-300 block" />
                                                <h4 className="font-bold text-slate-800 text-sm">No matching capabilities</h4>
                                                <p className="text-xs text-slate-500">No permission rows match your search filter.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )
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
                customRoles={customRoles}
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
                dentist={selectedMember && selectedMember.tenant_role === 'doctor' ? dentistByUserId.get(selectedMember.user_id) ?? null : null}
                currentUserId={auth?.user?.id}
                branches={branches}
                seatGovernance={seatGovernance}
                customRoles={customRoles}
                isReadOnly={isReadOnly}
                canManageTeam={
                    selectedMember
                        ? selectedMember.user_id === currentUserId
                            ? !isReadOnly
                            : canManageMemberRow(selectedMember)
                        : false
                }
                canManageLifecycle={selectedMember ? canManageMemberLifecycle(selectedMember) : false}
                canManageRoles={canManageRoles}
                isCurrentUserOwner={isCurrentUserOwner}
                canVerifyDoctors={canVerifyDoctors}
                canManageSchedules={canManageSchedules}
                onEditCredentials={(d) => setEditingDentist(d)}
                onVerifyDoctor={(d) => handleVerifyDentist(d)}
                onRejectDoctor={(d) => {
                    setRejectingDentist(d);
                    setRejectReason('');
                }}
                onRevokeDoctor={(d) => setConfirmRevokeDentist(d)}
                onConfigureSchedule={(subj) => setSchedulingSubject(subj)}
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
                canVerify={canVerifyDoctors}
                onClose={() => setEditingDentist(null)}
                onRefresh={reloadData}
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
                testId="reject-credentials-modal"
            >
                <div className="space-y-4 text-xs">
                    <div>
                        <label htmlFor="reject-credentials-rationale" className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                            Rejection Rationale *
                        </label>
                        <textarea
                            id="reject-credentials-rationale"
                            rows={3}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="e.g. License expired on PRC registry, or PRC ID image unreadable..."
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#122a50]/20 focus:border-[#122a50]"
                        />
                    </div>
                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setRejectingDentist(null)}
                            className="min-h-[40px] sm:min-h-[38px] px-4 py-2 border border-slate-200 bg-white text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={isSubmitting || !rejectReason.trim()}
                            onClick={handleRejectDentist}
                            className="min-h-[40px] sm:min-h-[38px] px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50 cursor-pointer"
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
                description="Revoking PRC verification locks this doctor's clinical prescribing and chart signing permissions until re-verified. Their employment account, clinic appointments, and historical records remain active and unchanged."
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

            <CustomRoleBuilderModal
                isOpen={showCustomRoleModal}
                mode={editingCustomRole ? 'edit' : 'create'}
                role={editingCustomRole}
                capabilityGroups={seatGovernance?.capability_groups ?? []}
                protectedCapabilities={seatGovernance?.protected_capabilities ?? []}
                isReadOnly={!canManageCustomRoles}
                onClose={() => {
                    setShowCustomRoleModal(false);
                    setEditingCustomRole(null);
                }}
                onSuccess={(msg) => {
                    setActionMessage(msg);
                    reloadData();
                }}
                onError={setActionError}
            />

            <ConfirmDialog
                open={Boolean(confirmArchiveCustomRole)}
                onOpenChange={(open) => {
                    if (!open) {
                        setConfirmArchiveCustomRole(null);
                    }
                }}
                title={`Archive Custom Role · ${confirmArchiveCustomRole?.name ?? ''}`}
                description={
                    confirmArchiveCustomRole && confirmArchiveCustomRole.assigned_members_count > 0
                        ? `${confirmArchiveCustomRole.assigned_members_count} team member(s) are currently assigned this role. Archiving immediately removes these custom role permissions from them while preserving their Base Role and individual overrides.`
                        : 'Archiving this custom role prevents assigning it to new members or invitations. You can restore it anytime.'
                }
                confirmLabel="Archive Custom Role"
                tone="destructive"
                onConfirm={handleArchiveCustomRole}
            />
        </AppShellLayout>
    );
}
