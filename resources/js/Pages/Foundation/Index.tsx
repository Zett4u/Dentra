import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { Button } from '@/Components/ui/Button';
import { SearchInput } from '@/Components/ui/SearchInput';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Drawer } from '@/Components/ui/Drawer';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import axios from 'axios';

export interface FoundationBranch {
    id: number;
    name: string;
    slug: string;
    status: string;
    address: string | null;
    phone: string | null;
    reply_to_email?: string | null;
    operating_hours?: string | null;
    operations_mode?: 'inherited' | 'solo_practice' | 'team_based' | 'custom';
    memberships_count: number;
    doctors_count?: number;
    staff_count?: number;
    created_at: string | null;
}

export interface DentistBranchSchedule {
    id?: number;
    branch_id: number;
    mon_working: boolean;
    mon_start: string;
    mon_end: string;
    tue_working: boolean;
    tue_start: string;
    tue_end: string;
    wed_working: boolean;
    wed_start: string;
    wed_end: string;
    thu_working: boolean;
    thu_start: string;
    thu_end: string;
    fri_working: boolean;
    fri_start: string;
    fri_end: string;
    sat_working: boolean;
    sat_start: string;
    sat_end: string;
    sun_working: boolean;
    sun_start: string;
    sun_end: string;
    lunch_start: string;
    lunch_end: string;
    slot_duration_minutes: number;
    appointment_buffer_minutes: number;
    max_patients_per_day: number;
}

export interface FoundationDentist {
    user_id: number;
    name: string;
    email: string | null;
    membership_status?: string;
    dentist_profile_id: number | null;
    license_number: string;
    specialization: string;
    primary_branch_id?: number | null;
    assigned_branch_ids?: number[];
    chair_assignment?: string;
    can_collect_payments?: boolean;
    queue_status?: string;
    can_prescribe: boolean;
    can_supervise: boolean;
    verification_status: string;
    is_verified: boolean;
    verified_at: string | null;
    verified_by_name: string | null;
    expires_at: string | null;
    leave_dates?: string[];
    schedules?: DentistBranchSchedule[];
    upcoming_appointments_count?: number;
}

export interface FoundationMember {
    membership_id: number;
    user_id: number;
    name: string;
    first_name?: string;
    last_name?: string;
    email: string | null;
    phone?: string | null;
    workforce_code?: string;
    tenant_role: string;
    staff_category?: string;
    operational_preset?: string;
    status: string;
    suspension_reason?: string | null;
    primary_branch_id?: number | null;
    assigned_branch_ids: number[];
    branch_assignments?: Array<{
        branch_id: number;
        role: string;
        operational_preset?: string | null;
        capability_overrides?: Record<string, boolean>;
    }>;
    capability_overrides?: Record<string, boolean>;
    effective_capabilities?: string[];
    dentist_profile?: FoundationDentist | null;
    joined_at?: string | null;
    revoked_at?: string | null;
    recent_activity?: Array<{
        id: number;
        action: string;
        created_at: string | null;
        context?: Record<string, unknown>;
    }>;
}

export interface FoundationInvitation {
    id: number;
    email: string;
    first_name: string | null;
    last_name: string | null;
    full_name: string;
    role: string;
    staff_category: string | null;
    branch_ids: number[];
    primary_branch_id: number | null;
    primary_branch_name: string | null;
    license_number: string | null;
    specialization: string | null;
    status: string;
    sent_count: number;
    last_sent_at: string | null;
    expires_at: string | null;
    accepted_at: string | null;
    revoked_at: string | null;
    invited_by_name: string;
}

export interface SeatGovernanceProps {
    plan_code: string;
    subscription_state: string;
    grace_period_ends_at: string | null;
    max_users: number;
    used_users: number;
    pending_invitations: number;
    reserved_seats: number;
    max_doctors: number;
    used_doctors: number;
    pending_doctor_invitations: number;
    reserved_doctor_seats: number;
    max_branches: number;
    used_branches: number;
    delegable_capabilities: Array<{
        key: string;
        label: string;
        group: string;
    }>;
    role_permission_matrix: Array<{
        category: string;
        org_owner: string;
        admin: string;
        branch_admin: string;
        doctor_verified: string;
        doctor_unverified: string;
        receptionist: string;
        dental_assistant: string;
        administrative_staff: string;
    }>;
}

export interface FoundationExport {
    id: number;
    status: string;
    checksum: string | null;
    file_size_bytes: number | null;
    created_at: string | null;
    completed_at: string | null;
    download_url: string;
}

export interface FoundationProcedureTemplate {
    id: number;
    trigger_keyword: string;
    finding_text: string;
    default_fee: number;
    clinical_summary: string | null;
    tooth_number_hint: string | null;
    is_active: boolean;
}

export interface FoundationPageProps extends SharedInertiaProps {
    branches?: FoundationBranch[];
    dentists?: FoundationDentist[];
    staff?: FoundationMember[];
    members?: FoundationMember[];
    invitations?: FoundationInvitation[];
    seatGovernance?: SeatGovernanceProps;
    exports?: FoundationExport[];
    clinicSettings?: {
        name: string;
        timezone: string;
        currency: string;
        default_clinical_chart: 'digital_index_card' | 'odontogram' | 'split';
        operations_mode?: 'solo_practice' | 'team_based' | 'custom';
        reply_to_email?: string | null;
    };
    procedureTemplates?: FoundationProcedureTemplate[];
    architecture: {
        adr: string;
        stack: {
            backend: string;
            bridge: string;
            ui: string;
            styling: string;
        };
        tokenStoragePolicy: string;
        sharedPropsPolicy: string;
    };
}

interface DesignComponentSpec {
    id: string;
    component: string;
    purpose: string;
    s106ReuseTarget: string;
    accessibilityContract: string;
}

const COMPONENT_CATALOG: DesignComponentSpec[] = [
    {
        id: 'app-shell',
        component: 'AppShellLayout',
        purpose: 'Enterprise clinic shell with tenant/branch header & capability sidebar',
        s106ReuseTarget: 'Wraps all S1-06 Patient Registry & Profile views',
        accessibilityContract: 'Skip-to-content link, landmark regions, mobile menu aria-expanded',
    },
    {
        id: 'page-header',
        component: 'PageHeader',
        purpose: 'Consistent page heading, eyebrow badge, and primary action bar',
        s106ReuseTarget: 'Patient Registry header & Register New Patient trigger',
        accessibilityContract: 'Single h1 hierarchy with semantic header landmark',
    },
    {
        id: 'search-input',
        component: 'SearchInput',
        purpose: 'Debounced-ready search field with clear button & accessible search role',
        s106ReuseTarget: 'Blind-index patient lookup (chart_number, last_name, mobile)',
        accessibilityContract: 'role="search", explicit label, keyboard-accessible clear control',
    },
    {
        id: 'data-table',
        component: 'DataTable',
        purpose: 'Typed tabular grid with integrated loading, empty, and error states',
        s106ReuseTarget: 'Paginated Patient Registry table & branch assignment list',
        accessibilityContract: 'Table caption, scope="col", keyboard Enter/Space row activation',
    },
    {
        id: 'drawer',
        component: 'Drawer',
        purpose: 'Slide-over dialog for registration forms and quick patient summaries',
        s106ReuseTarget: 'New Patient Registration form & Patient Profile quick-view drawer',
        accessibilityContract: 'role="dialog", aria-modal="true", Escape key handler',
    },
];

const DEFAULT_SCHEDULE = (branchId: number): DentistBranchSchedule => ({
    branch_id: branchId,
    mon_working: true,
    mon_start: '09:00',
    mon_end: '17:00',
    tue_working: true,
    tue_start: '09:00',
    tue_end: '17:00',
    wed_working: true,
    wed_start: '09:00',
    wed_end: '17:00',
    thu_working: true,
    thu_start: '09:00',
    thu_end: '17:00',
    fri_working: true,
    fri_start: '09:00',
    fri_end: '17:00',
    sat_working: true,
    sat_start: '09:00',
    sat_end: '15:00',
    sun_working: false,
    sun_start: '09:00',
    sun_end: '15:00',
    lunch_start: '12:00',
    lunch_end: '13:00',
    slot_duration_minutes: 30,
    appointment_buffer_minutes: 0,
    max_patients_per_day: 16,
});

export default function FoundationIndex({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    branches = [],
    dentists = [],
    staff = [],
    members,
    invitations = [],
    seatGovernance,
    exports = [],
    clinicSettings,
    procedureTemplates = [],
    effectiveAccess,
}: FoundationPageProps) {
    const teamMembers: FoundationMember[] = members ?? staff;
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ??
            navigation?.effective_access?.is_read_only ??
            navigation?.is_read_only ??
            false
    );

    const [activeTab, setActiveTab] = useState<
        'team' | 'invitations' | 'dentists' | 'staff' | 'branches' | 'roles' | 'preferences' | 'exports' | 'design'
    >('team');
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Team Search & Filters
    const [teamSearch, setTeamSearch] = useState('');
    const [teamRoleFilter, setTeamRoleFilter] = useState('all');
    const [teamBranchFilter, setTeamBranchFilter] = useState('all');
    const [teamStatusFilter, setTeamStatusFilter] = useState('all');

    // Invite Team Member Modal State
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteFirstName, setInviteFirstName] = useState('');
    const [inviteLastName, setInviteLastName] = useState('');
    const [inviteRole, setInviteRole] = useState<'doctor' | 'staff' | 'admin' | 'branch_admin'>('staff');
    const [inviteStaffCategory, setInviteStaffCategory] = useState('receptionist');
    const [inviteBranchIds, setInviteBranchIds] = useState<number[]>(
        branches[0] ? [branches[0].id] : []
    );
    const [invitePrimaryBranchId] = useState<number | null>(
        branches[0] ? branches[0].id : null
    );
    const [inviteLicenseNumber, setInviteLicenseNumber] = useState('');
    const [inviteSpecialization, setInviteSpecialization] = useState('General Dentistry');
    const [latestAcceptUrl, setLatestAcceptUrl] = useState<string | null>(null);

    // Member Detail / Edit Drawer State
    const [selectedMember, setSelectedMember] = useState<FoundationMember | null>(null);
    const [editFirstName, setEditFirstName] = useState('');
    const [editLastName, setEditLastName] = useState('');
    const [editPhone, setEditPhone] = useState('');
    const [editWorkforceCode, setEditWorkforceCode] = useState('');
    const [editRole, setEditRole] = useState('staff');
    const [editStaffCategory, setEditStaffCategory] = useState('receptionist');
    const [editBranchIds, setEditBranchIds] = useState<number[]>([]);
    const [editPrimaryBranchId, setEditPrimaryBranchId] = useState<number | null>(null);
    const [editCapabilityOverrides, setEditCapabilityOverrides] = useState<Record<string, boolean>>({});
    const [suspensionReason, setSuspensionReason] = useState('');

    // Branch Create / Edit Modal State
    const [showAddBranchModal, setShowAddBranchModal] = useState(false);
    const [editingBranch, setEditingBranch] = useState<FoundationBranch | null>(null);
    const [branchName, setBranchName] = useState('');
    const [branchSlug, setBranchSlug] = useState('');
    const [branchAddress, setBranchAddress] = useState('');
    const [branchPhone, setBranchPhone] = useState('');
    const [branchReplyToEmail, setBranchReplyToEmail] = useState('');
    const [branchOperatingHours, setBranchOperatingHours] = useState('Mon–Sat • 9:00 AM – 6:00 PM');

    // Dentist Credentials & Leave Modal State
    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [licenseNumber, setLicenseNumber] = useState('');
    const [specialization, setSpecialization] = useState('General Dentistry');
    const [canPrescribe, setCanPrescribe] = useState(true);
    const [canSupervise, setCanSupervise] = useState(false);
    const [canCollectPayments, setCanCollectPayments] = useState(false);
    const [chairAssignment, setChairAssignment] = useState('');
    const [licenseExpiresAt, setLicenseExpiresAt] = useState('');
    const [leaveDatesInput, setLeaveDatesInput] = useState('');

    // Dentist Weekly Schedule Modal State
    const [schedulingDentist, setSchedulingDentist] = useState<FoundationDentist | null>(null);
    const [scheduleBranchId, setScheduleBranchId] = useState<number>(branches[0]?.id ?? 1);
    const [scheduleForm, setScheduleForm] = useState<DentistBranchSchedule>(
        DEFAULT_SCHEDULE(branches[0]?.id ?? 1)
    );

    // Clinical Preferences & Procedure Template state
    const [defaultChartMode, setDefaultChartMode] = useState<'digital_index_card' | 'odontogram' | 'split'>(
        clinicSettings?.default_clinical_chart ?? 'split'
    );
    const [operationsMode, setOperationsMode] = useState<'solo_practice' | 'team_based' | 'custom'>(
        clinicSettings?.operations_mode ?? 'team_based'
    );
    const [clinicReplyToEmail, setClinicReplyToEmail] = useState(
        clinicSettings?.reply_to_email ?? ''
    );
    const [editOperationalPreset, setEditOperationalPreset] = useState<string>('doctor_only');
    const [clinicDisplayName] = useState(clinicSettings?.name ?? tenant?.name ?? '');
    const [tplKeyword, setTplKeyword] = useState('');
    const [tplFinding, setTplFinding] = useState('');
    const [tplFee, setTplFee] = useState('');
    const [tplSummary, setTplSummary] = useState('');

    // Export Generation State
    const [isGeneratingExport, setIsGeneratingExport] = useState(false);

    // Design System tab states
    const [searchFilter, setSearchFilter] = useState('');
    const [drawerOpen, setDrawerOpen] = useState(false);

    const openMemberDrawer = (m: FoundationMember) => {
        setSelectedMember(m);
        setEditFirstName(m.first_name ?? m.name.split(' ')[0] ?? '');
        setEditLastName(m.last_name ?? m.name.split(' ').slice(1).join(' ') ?? '');
        setEditPhone(m.phone ?? '');
        setEditWorkforceCode(m.workforce_code ?? '');
        setEditRole(m.tenant_role);
        setEditStaffCategory(m.staff_category ?? 'receptionist');
        setEditOperationalPreset(m.operational_preset || (m.tenant_role === 'doctor' ? 'doctor_only' : 'team_based'));
        setEditBranchIds(m.assigned_branch_ids ?? []);
        setEditPrimaryBranchId(m.primary_branch_id ?? m.assigned_branch_ids?.[0] ?? null);
        setEditCapabilityOverrides(m.capability_overrides ?? {});
        setSuspensionReason(m.suspension_reason ?? '');
    };

    const openScheduleModal = (dentist: FoundationDentist) => {
        setSchedulingDentist(dentist);
        const targetBranch = dentist.primary_branch_id ?? branches[0]?.id ?? 1;
        setScheduleBranchId(targetBranch);
        const existing = dentist.schedules?.find((s) => s.branch_id === targetBranch);
        setScheduleForm(existing ? { ...existing } : DEFAULT_SCHEDULE(targetBranch));
    };

    const handleScheduleBranchChange = (newBranchId: number) => {
        setScheduleBranchId(newBranchId);
        const existing = schedulingDentist?.schedules?.find((s) => s.branch_id === newBranchId);
        setScheduleForm(existing ? { ...existing } : DEFAULT_SCHEDULE(newBranchId));
    };

    // Handlers
    const handleInviteSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/invitations', {
                email: inviteEmail,
                first_name: inviteFirstName,
                last_name: inviteLastName,
                role: inviteRole,
                staff_category: inviteRole === 'doctor' ? 'dentist' : inviteStaffCategory,
                branch_ids: inviteBranchIds,
                primary_branch_id: invitePrimaryBranchId || inviteBranchIds[0],
                license_number: inviteRole === 'doctor' && inviteLicenseNumber ? inviteLicenseNumber : undefined,
                specialization: inviteRole === 'doctor' ? inviteSpecialization : undefined,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Workforce invitation sent.');
                if (res.data.accept_url) {
                    setLatestAcceptUrl(res.data.accept_url);
                }
                setShowInviteModal(false);
                setInviteEmail('');
                setInviteFirstName('');
                setInviteLastName('');
                setInviteLicenseNumber('');
                router.reload({ only: ['invitations', 'seatGovernance', 'members', 'staff'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to send workforce invitation.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleResendInvitation = async (inv: FoundationInvitation) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${inv.id}/resend`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Invitation resent to ${inv.email}.`);
                if (res.data.accept_url) {
                    setLatestAcceptUrl(res.data.accept_url);
                }
                router.reload({ only: ['invitations', 'seatGovernance'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to resend invitation.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeInvitation = async (inv: FoundationInvitation) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${inv.id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Invitation revoked.');
                router.reload({ only: ['invitations', 'seatGovernance'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to revoke invitation.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveMember = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedMember) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const payload: Record<string, unknown> = {
                first_name: editFirstName,
                last_name: editLastName,
                phone: editPhone || null,
                workforce_code: editWorkforceCode || null,
                staff_category: editStaffCategory,
                primary_branch_id: editPrimaryBranchId,
                branch_ids: editBranchIds,
                operational_preset: editOperationalPreset,
            };

            if (selectedMember.user_id !== auth?.user?.id) {
                payload.role = editRole;
                payload.capability_overrides = editCapabilityOverrides;
            }

            const res = await axios.patch(`/app/foundation/members/${selectedMember.user_id}`, payload);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Team member updated.');
                setSelectedMember(null);
                router.reload({ only: ['members', 'staff', 'dentists', 'branches', 'seatGovernance'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to update team member.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSuspendMember = async (member: FoundationMember) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/members/${member.user_id}/suspend`, {
                reason: suspensionReason || 'Suspended by Clinic Administration',
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Member suspended.');
                setSelectedMember(null);
                router.reload({ only: ['members', 'staff', 'dentists', 'seatGovernance'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to suspend member.');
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
                setActionMessage(res.data.message || 'Member access restored.');
                setSelectedMember(null);
                router.reload({ only: ['members', 'staff', 'dentists', 'seatGovernance'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to restore member.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeMember = async (member: FoundationMember) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/members/${member.user_id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Clinic membership revoked.');
                setSelectedMember(null);
                router.reload({ only: ['members', 'staff', 'dentists', 'seatGovernance'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to revoke membership.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCreateBranch = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/branches', {
                name: branchName,
                slug: branchSlug || undefined,
                address: branchAddress || undefined,
                phone: branchPhone || undefined,
                reply_to_email: branchReplyToEmail ? branchReplyToEmail.trim() : undefined,
                operating_hours: branchOperatingHours || undefined,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch created successfully.');
                setShowAddBranchModal(false);
                setBranchName('');
                setBranchSlug('');
                setBranchAddress('');
                setBranchPhone('');
                setBranchReplyToEmail('');
                setBranchOperatingHours('Mon–Sat • 9:00 AM – 6:00 PM');
                router.reload({ only: ['branches', 'seatGovernance', 'branch'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to create branch.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdateBranch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingBranch) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.patch(`/app/foundation/branches/${editingBranch.id}`, {
                name: branchName,
                address: branchAddress || null,
                phone: branchPhone || null,
                reply_to_email: branchReplyToEmail ? branchReplyToEmail.trim() : null,
                operating_hours: branchOperatingHours || null,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch updated.');
                setEditingBranch(null);
                router.reload({ only: ['branches', 'branch'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to update branch.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleToggleBranchStatus = async (b: FoundationBranch) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        const nextStatus = b.status === 'active' ? 'inactive' : 'active';
        try {
            const res = await axios.patch(`/app/foundation/branches/${b.id}`, {
                status: nextStatus,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || `Branch ${b.name} marked ${nextStatus}.`);
                router.reload({ only: ['branches', 'seatGovernance', 'branch'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to toggle branch status.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveDentistCredentials = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingDentist) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        const parsedLeaveDates = leaveDatesInput
            .split(',')
            .map((d) => d.trim())
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

        try {
            const res = await axios.post(`/app/foundation/dentists/${editingDentist.user_id}/credentials`, {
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
                setActionMessage(res.data.message || 'Dentist credentials updated.');
                setEditingDentist(null);
                router.reload({ only: ['dentists', 'members'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to update dentist credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveDentistSchedule = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!schedulingDentist) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/foundation/dentists/${schedulingDentist.user_id}/schedule`, {
                ...scheduleForm,
                branch_id: scheduleBranchId,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Doctor weekly schedule saved.');
                setSchedulingDentist(null);
                router.reload({ only: ['dentists', 'members'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to save doctor schedule.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleVerifyDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/verify`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} verified successfully.`);
                router.reload({ only: ['dentists', 'members'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to verify doctor credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} credentials revoked.`);
                router.reload({ only: ['dentists', 'members'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to revoke doctor credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleToggleStaffBranch = async (userId: number, branchId: number, currentlyAssigned: boolean) => {
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/staff/assign-branch', {
                user_id: userId,
                branch_id: branchId,
                assigned: !currentlyAssigned,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch assignment updated.');
                router.reload({ only: ['staff', 'members', 'dentists', 'branches'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to update branch assignment.');
        }
    };

    const handleGenerateExport = async () => {
        setIsGeneratingExport(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/exports');
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Export generated successfully.');
                router.reload({ only: ['exports'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to generate clinic data export.');
        } finally {
            setIsGeneratingExport(false);
        }
    };

    const handleSaveClinicalPreferences = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/preferences', {
                default_clinical_chart: defaultChartMode,
                operations_mode: operationsMode,
                name: clinicDisplayName || undefined,
                reply_to_email: clinicReplyToEmail ? clinicReplyToEmail.trim() : null,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Clinical preferences and operations mode updated.');
                router.reload({ only: ['clinicSettings', 'tenant'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to save clinical preferences.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveProcedureTemplate = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/procedure-templates', {
                trigger_keyword: tplKeyword,
                finding_text: tplFinding,
                default_fee: parseFloat(tplFee || '0'),
                clinical_summary: tplSummary || undefined,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Procedure template saved.');
                setTplKeyword('');
                setTplFinding('');
                setTplFee('');
                setTplSummary('');
                router.reload({ only: ['procedureTemplates'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to save procedure template.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const filteredTeamMembers = teamMembers.filter((m) => {
        const q = teamSearch.trim().toLowerCase();
        if (q) {
            const matchesName = m.name.toLowerCase().includes(q);
            const matchesEmail = (m.email ?? '').toLowerCase().includes(q);
            const matchesCode = (m.workforce_code ?? '').toLowerCase().includes(q);
            if (!matchesName && !matchesEmail && !matchesCode) return false;
        }
        if (teamRoleFilter !== 'all' && m.tenant_role !== teamRoleFilter) {
            return false;
        }
        if (teamStatusFilter !== 'all' && m.status !== teamStatusFilter) {
            return false;
        }
        if (teamBranchFilter !== 'all') {
            const bId = Number(teamBranchFilter);
            if (!m.assigned_branch_ids.includes(bId)) return false;
        }
        return true;
    });

    const filteredComponents = COMPONENT_CATALOG.filter(
        (item) =>
            item.component.toLowerCase().includes(searchFilter.toLowerCase()) ||
            item.s106ReuseTarget.toLowerCase().includes(searchFilter.toLowerCase())
    );

    const designColumns: DataTableColumn<DesignComponentSpec>[] = [
        { key: 'component', header: 'Component', className: 'font-mono text-xs font-semibold text-slate-800', render: (row) => row.component },
        { key: 'purpose', header: 'Operational Purpose', className: 'text-xs text-slate-600', render: (row) => row.purpose },
        { key: 's106ReuseTarget', header: 'S1-06 Reuse Target', className: 'text-xs text-emerald-800 font-medium', render: (row) => row.s106ReuseTarget },
        { key: 'accessibilityContract', header: 'Accessibility Contract', className: 'text-xs font-mono text-slate-500', render: (row) => row.accessibilityContract },
    ];

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            activeSection="dashboard"
        >
            <Head title="Clinic Administration & Workforce · DENTRA V2" />

            <div data-testid="permitted-capabilities-list" className="sr-only">
                {Object.entries(capabilities ?? {})
                    .filter(([, allowed]) => Boolean(allowed))
                    .map(([cap]) => cap)
                    .join(', ')}
            </div>

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'DENTRA Practice'}`}
                title="Practice Workforce, Branches & Governance"
                subtitle="Manage doctors, receptionists, dental assistants, multi-branch assignments, PRC credentialing, schedules, and role capabilities."
                badge={
                    <span
                        data-testid="foundation-badge"
                        className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300"
                    >
                        {seatGovernance?.plan_code ? seatGovernance.plan_code.replace('dentra_', 'DENTRA ').toUpperCase() : 'Active Clinic'}
                    </span>
                }
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {!isReadOnly && (
                            <>
                                <button
                                    type="button"
                                    data-testid="btn-invite-team-member"
                                    onClick={() => setShowInviteModal(true)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition"
                                >
                                    <i className="bi bi-person-plus-fill" />
                                    <span>Invite Team Member</span>
                                </button>
                                <button
                                    type="button"
                                    data-testid="btn-add-branch"
                                    onClick={() => {
                                        setEditingBranch(null);
                                        setBranchName('');
                                        setBranchSlug('');
                                        setBranchAddress('');
                                        setBranchPhone('');
                                        setBranchReplyToEmail('');
                                        setBranchOperatingHours('Mon–Sat • 9:00 AM – 6:00 PM');
                                        setShowAddBranchModal(true);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition"
                                >
                                    <i className="bi bi-plus-lg" />
                                    <span>Add Operational Branch</span>
                                </button>
                            </>
                        )}
                        {activeTab === 'exports' && (
                            <button
                                type="button"
                                data-testid="btn-generate-export"
                                disabled={isGeneratingExport}
                                onClick={handleGenerateExport}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50"
                            >
                                <i className={`bi ${isGeneratingExport ? 'bi-arrow-repeat animate-spin' : 'bi-shield-check'}`} />
                                <span>{isGeneratingExport ? 'Compiling Archive...' : 'Generate SHA-256 Export'}</span>
                            </button>
                        )}
                    </div>
                }
            />

            <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
                {/* Seat & Branch Quota Summary Banner */}
                {seatGovernance && (
                    <div
                        data-testid="seat-quota-banner"
                        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs"
                    >
                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-100">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Workforce Seat Quota
                            </span>
                            <div className="mt-1 flex items-baseline justify-between">
                                <span className="text-lg font-black text-slate-900" data-testid="quota-seats-summary">
                                    {seatGovernance.reserved_seats} / {seatGovernance.max_users}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-500">
                                    {seatGovernance.used_users} active · {seatGovernance.pending_invitations} pending
                                </span>
                            </div>
                        </div>

                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-100">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Licensed Doctor Seats
                            </span>
                            <div className="mt-1 flex items-baseline justify-between">
                                <span className="text-lg font-black text-indigo-900" data-testid="quota-doctors-summary">
                                    {seatGovernance.reserved_doctor_seats} / {seatGovernance.max_doctors}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-500">
                                    {dentists.filter((d) => d.is_verified).length} PRC verified
                                </span>
                            </div>
                        </div>

                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-100">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Operational Branches
                            </span>
                            <div className="mt-1 flex items-baseline justify-between">
                                <span className="text-lg font-black text-emerald-800" data-testid="quota-branches-summary">
                                    {seatGovernance.used_branches} / {seatGovernance.max_branches}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-500">
                                    Active branch locations
                                </span>
                            </div>
                        </div>

                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-100">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Subscription Standing
                            </span>
                            <div className="mt-1 flex items-baseline justify-between">
                                <span className="text-sm font-black uppercase text-slate-900">
                                    {seatGovernance.subscription_state}
                                </span>
                                <a
                                    href="/app/audit-logs"
                                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 underline"
                                >
                                    View Audit Logs →
                                </a>
                            </div>
                        </div>
                    </div>
                )}

                {/* Feedback Alerts */}
                {actionMessage && (
                    <AlertBanner tone="success" title="Administrative Notice">
                        <div>{actionMessage}</div>
                        {latestAcceptUrl && (
                            <div className="mt-1 text-[11px] font-mono break-all" data-testid="latest-invitation-accept-url">
                                Invitation Link: {latestAcceptUrl}
                            </div>
                        )}
                    </AlertBanner>
                )}
                {actionError && (
                    <AlertBanner tone="danger" title="Governance / Validation Notice">
                        {actionError}
                    </AlertBanner>
                )}

                {/* Tab Navigation */}
                <div className="flex border-b border-slate-200 gap-1 overflow-x-auto pb-px">
                    <button
                        type="button"
                        data-testid="tab-team"
                        onClick={() => setActiveTab('team')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'team'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-people-fill mr-2" />
                        Team &amp; Users ({teamMembers.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-invitations"
                        onClick={() => setActiveTab('invitations')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'invitations'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-envelope-paper mr-2" />
                        Invitations ({invitations.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-dentists"
                        onClick={() => setActiveTab('dentists')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'dentists'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-award mr-2" />
                        Doctors &amp; Schedules ({dentists.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-staff"
                        onClick={() => setActiveTab('staff')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'staff'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-diagram-3 mr-2" />
                        Staff &amp; Branch Matrix ({teamMembers.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-branches"
                        onClick={() => setActiveTab('branches')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'branches'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-buildings mr-2" />
                        Operational Branches ({branches.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-roles"
                        onClick={() => setActiveTab('roles')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'roles'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-shield-lock mr-2" />
                        Roles &amp; Permissions
                    </button>
                    <button
                        type="button"
                        data-testid="tab-preferences"
                        onClick={() => setActiveTab('preferences')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'preferences'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-sliders mr-2" />
                        Clinical Preferences &amp; Fee Catalog ({procedureTemplates.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-exports"
                        onClick={() => setActiveTab('exports')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'exports'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-cloud-arrow-down mr-2" />
                        Exports ({exports.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-design"
                        onClick={() => setActiveTab('design')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'design'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-layers mr-2" />
                        UI System
                    </button>
                </div>

                {/* TAB: TEAM & USERS */}
                {activeTab === 'team' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="p-4 border-b border-slate-100 bg-slate-50/60 grid grid-cols-1 sm:grid-cols-4 gap-3">
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                    Search Name / Email / Workforce Code
                                </label>
                                <input
                                    type="search"
                                    data-testid="team-search-input"
                                    value={teamSearch}
                                    onChange={(e) => setTeamSearch(e.target.value)}
                                    placeholder="Search team directory..."
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                    Filter by Role
                                </label>
                                <select
                                    data-testid="team-filter-role"
                                    value={teamRoleFilter}
                                    onChange={(e) => setTeamRoleFilter(e.target.value)}
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                                >
                                    <option value="all">All Roles</option>
                                    <option value="org_owner">Clinic Owner</option>
                                    <option value="admin">Clinic Administrator</option>
                                    <option value="branch_admin">Branch Manager</option>
                                    <option value="doctor">Doctor / Dentist</option>
                                    <option value="staff">Support Staff</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                    Filter by Branch
                                </label>
                                <select
                                    data-testid="team-filter-branch"
                                    value={teamBranchFilter}
                                    onChange={(e) => setTeamBranchFilter(e.target.value)}
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                                >
                                    <option value="all">All Branches</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={String(b.id)}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                    Filter by Status
                                </label>
                                <select
                                    data-testid="team-filter-status"
                                    value={teamStatusFilter}
                                    onChange={(e) => setTeamStatusFilter(e.target.value)}
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="active">Active</option>
                                    <option value="suspended">Suspended</option>
                                    <option value="inactive">Revoked / Inactive</option>
                                </select>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse" data-testid="team-members-table">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Team Member</th>
                                        <th className="py-3 px-4">Code</th>
                                        <th className="py-3 px-4">Role &amp; Sub-Category</th>
                                        <th className="py-3 px-4">Clinical Standing</th>
                                        <th className="py-3 px-4">Assigned Branches</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredTeamMembers.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                                No team members match the current filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredTeamMembers.map((m) => (
                                            <tr key={m.user_id} className="hover:bg-slate-50/50" data-testid={`team-member-row-${m.user_id}`}>
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{m.name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{m.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                    {m.workforce_code || `WF-${m.user_id}`}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                        {m.tenant_role.replace('_', ' ')}
                                                    </span>
                                                    {m.staff_category && (
                                                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                                                            {m.staff_category.replace(/_/g, ' ')}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    {m.tenant_role === 'doctor' ? (
                                                        <div>
                                                            <span
                                                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                                    m.dentist_profile?.is_verified
                                                                        ? 'bg-emerald-100 text-emerald-800'
                                                                        : 'bg-amber-100 text-amber-800'
                                                                }`}
                                                            >
                                                                {m.dentist_profile?.is_verified
                                                                    ? `Verified (${m.dentist_profile.license_number})`
                                                                    : 'Unverified PRC'}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-400">Non-Clinical / Support</span>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <div className="flex flex-wrap gap-1">
                                                        {branches
                                                            .filter((b) => m.assigned_branch_ids.includes(b.id))
                                                            .map((b) => (
                                                                <span
                                                                    key={b.id}
                                                                    className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700"
                                                                >
                                                                    {b.name}
                                                                </span>
                                                            ))}
                                                        {m.assigned_branch_ids.length === 0 && (
                                                            <span className="text-[11px] text-rose-500 italic">No branch assigned</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        data-testid={`member-status-${m.user_id}`}
                                                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                            m.status === 'active'
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : m.status === 'suspended'
                                                                  ? 'bg-amber-100 text-amber-800'
                                                                  : 'bg-rose-100 text-rose-800'
                                                        }`}
                                                    >
                                                        {m.status}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-manage-member-${m.user_id}`}
                                                        onClick={() => openMemberDrawer(m)}
                                                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition"
                                                    >
                                                        Manage Member
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: INVITATIONS */}
                {activeTab === 'invitations' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Workforce Invitations &amp; Onboarding Queue
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Tenant-bound, single-use invitations linked to Xoftware X Central workforce identity.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowInviteModal(true)}
                                className="px-3 py-1.5 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-slate-800"
                            >
                                + New Invitation
                            </button>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse" data-testid="invitations-table">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Invitee</th>
                                        <th className="py-3 px-4">Role / Category</th>
                                        <th className="py-3 px-4">Primary Branch</th>
                                        <th className="py-3 px-4">Expires At</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {invitations.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                                                No workforce invitations sent yet. Click &quot;Invite Team Member&quot; to onboard doctors or staff.
                                            </td>
                                        </tr>
                                    ) : (
                                        invitations.map((inv) => (
                                            <tr key={inv.id} data-testid={`invitation-row-${inv.id}`}>
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{inv.full_name}</div>
                                                    <div className="text-[11px] font-mono text-slate-500">{inv.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 text-indigo-800">
                                                        {inv.role}
                                                    </span>
                                                    {inv.staff_category && (
                                                        <span className="ml-1.5 text-[11px] text-slate-500 capitalize">
                                                            ({inv.staff_category.replace(/_/g, ' ')})
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-slate-700">
                                                    {inv.primary_branch_name || 'Assigned Branch'}
                                                </td>
                                                <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                    {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : '—'}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        data-testid={`invitation-status-${inv.id}`}
                                                        className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                            inv.status === 'accepted'
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : inv.status === 'pending'
                                                                  ? 'bg-blue-100 text-blue-800'
                                                                  : 'bg-slate-200 text-slate-600'
                                                        }`}
                                                    >
                                                        {inv.status}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    {inv.status === 'pending' && (
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-resend-invitation-${inv.id}`}
                                                                disabled={isSubmitting}
                                                                onClick={() => handleResendInvitation(inv)}
                                                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
                                                            >
                                                                Resend
                                                            </button>
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-revoke-invitation-${inv.id}`}
                                                                disabled={isSubmitting}
                                                                onClick={() => handleRevokeInvitation(inv)}
                                                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs"
                                                            >
                                                                Revoke
                                                            </button>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: DOCTORS & SCHEDULES */}
                {activeTab === 'dentists' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Professional Doctor Credentialing (PRC), Branch Working Hours &amp; Leave Governance
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Only verified doctors with valid PRC license numbers can conduct clinical encounters, sign charts, or prescribe.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Doctor Name</th>
                                        <th className="py-3 px-4">PRC License #</th>
                                        <th className="py-3 px-4">Specialization &amp; Chair</th>
                                        <th className="py-3 px-4 text-center">Prescribing / POS</th>
                                        <th className="py-3 px-4 text-center">Leave / Appts</th>
                                        <th className="py-3 px-4 text-center">Verification Standing</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {dentists.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                                No doctor accounts found in this tenant. Click &quot;Invite Team Member&quot; to invite a dentist.
                                            </td>
                                        </tr>
                                    ) : (
                                        dentists.map((d) => (
                                            <tr key={d.user_id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{d.name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{d.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4 font-mono font-bold text-blue-700">
                                                    {d.license_number || (
                                                        <span className="text-slate-400 italic font-normal">Pending Registration</span>
                                                    )}
                                                    {d.expires_at && (
                                                        <div className="text-[10px] text-slate-400 font-normal">
                                                            Exp: {d.expires_at}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-slate-700 font-medium">
                                                    <div>{d.specialization}</div>
                                                    {d.chair_assignment && (
                                                        <div className="text-[11px] text-slate-500">Chair: {d.chair_assignment}</div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-center space-y-1">
                                                    <div>
                                                        <span
                                                            className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                d.can_prescribe ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                                                            }`}
                                                        >
                                                            Rx: {d.can_prescribe ? 'Authorized' : 'Restricted'}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <span
                                                            className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                d.can_collect_payments ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'
                                                            }`}
                                                        >
                                                            Billing: {d.can_collect_payments ? 'Enabled' : 'Reception Only'}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="py-3.5 px-4 text-center font-mono text-[11px] text-slate-600">
                                                    <div>{d.upcoming_appointments_count ?? 0} upcoming</div>
                                                    {(d.leave_dates?.length ?? 0) > 0 && (
                                                        <div className="text-amber-700 font-semibold">
                                                            {d.leave_dates?.length} leave date(s)
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        data-testid={`dentist-standing-${d.user_id}`}
                                                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                                                            d.is_verified
                                                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                                                        }`}
                                                    >
                                                        {d.is_verified ? 'Verified Active' : d.verification_status}
                                                    </span>
                                                    {d.verified_by_name && (
                                                        <div className="text-[10px] text-slate-400 mt-0.5">
                                                            by {d.verified_by_name}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-schedule-dentist-${d.user_id}`}
                                                            onClick={() => openScheduleModal(d)}
                                                            className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                                                        >
                                                            Schedule
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-edit-dentist-${d.user_id}`}
                                                            onClick={() => {
                                                                setEditingDentist(d);
                                                                setLicenseNumber(d.license_number);
                                                                setSpecialization(d.specialization);
                                                                setCanPrescribe(d.can_prescribe);
                                                                setCanSupervise(d.can_supervise);
                                                                setCanCollectPayments(Boolean(d.can_collect_payments));
                                                                setChairAssignment(d.chair_assignment ?? '');
                                                                setLicenseExpiresAt(d.expires_at ?? '');
                                                                setLeaveDatesInput((d.leave_dates ?? []).join(', '));
                                                            }}
                                                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
                                                        >
                                                            Edit Credentials
                                                        </button>
                                                        {!d.is_verified ? (
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-verify-dentist-${d.user_id}`}
                                                                disabled={isSubmitting || !d.license_number}
                                                                onClick={() => handleVerifyDentist(d)}
                                                                className="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition disabled:opacity-50"
                                                            >
                                                                Verify PRC
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-revoke-dentist-${d.user_id}`}
                                                                disabled={isSubmitting}
                                                                onClick={() => handleRevokeDentist(d)}
                                                                className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition disabled:opacity-50"
                                                            >
                                                                Revoke
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: STAFF & BRANCH ASSIGNMENTS MATRIX */}
                {activeTab === 'staff' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Clinical Staff &amp; Multi-Branch Assignment Matrix
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Toggle operational branch access for receptionists, dental assistants, administrative staff, and doctors.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Staff Member</th>
                                        <th className="py-3 px-4">Role &amp; Sub-Category</th>
                                        <th className="py-3 px-4">Assigned Operational Branches</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {teamMembers.length === 0 ? (
                                        <tr>
                                            <td colSpan={3} className="py-8 text-center text-slate-400 italic">
                                                No personnel registered in this tenant.
                                            </td>
                                        </tr>
                                    ) : (
                                        teamMembers.map((s) => (
                                            <tr key={s.user_id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{s.name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{s.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-slate-100 text-slate-700">
                                                        {s.tenant_role}
                                                    </span>
                                                    {s.staff_category && (
                                                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                                                            {s.staff_category.replace(/_/g, ' ')}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {branches.map((b) => {
                                                            const isAssigned = s.assigned_branch_ids.includes(b.id);
                                                            return (
                                                                <button
                                                                    key={b.id}
                                                                    type="button"
                                                                    data-testid={`branch-assign-${s.user_id}-${b.id}`}
                                                                    onClick={() => handleToggleStaffBranch(s.user_id, b.id, isAssigned)}
                                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                                                                        isAssigned
                                                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                                                                            : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'
                                                                    }`}
                                                                >
                                                                    <i
                                                                        className={`bi ${
                                                                            isAssigned ? 'bi-check-circle-fill text-emerald-600' : 'bi-circle text-slate-300'
                                                                        }`}
                                                                    />
                                                                    <span>{b.name}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: OPERATIONAL BRANCHES */}
                {activeTab === 'branches' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Operational Branch Locations
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Clinical branches managed under this tenant. Reception, queues, appointments, and billing are isolated by branch context.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Branch Name</th>
                                        <th className="py-3 px-4">Slug</th>
                                        <th className="py-3 px-4">Address &amp; Phone</th>
                                        <th className="py-3 px-4">Operating Hours</th>
                                        <th className="py-3 px-4 text-center">Personnel</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {branches.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                                No operational branches configured. Click &quot;Add Operational Branch&quot; to create one.
                                            </td>
                                        </tr>
                                    ) : (
                                        branches.map((b) => (
                                            <tr key={b.id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900 flex items-center gap-2">
                                                    <i className="bi bi-building text-slate-400" />
                                                    <span>{b.name}</span>
                                                </td>
                                                <td className="py-3.5 px-4 font-mono text-slate-600">{b.slug}</td>
                                                <td className="py-3.5 px-4 text-slate-600">
                                                    <div>{b.address || '—'}</div>
                                                    <div className="text-[11px] font-mono text-slate-400">{b.phone || ''}</div>
                                                </td>
                                                <td className="py-3.5 px-4 text-slate-600">
                                                    {b.operating_hours || 'Mon–Sat • 9:00 AM – 6:00 PM'}
                                                </td>
                                                <td className="py-3.5 px-4 text-center font-mono font-semibold text-slate-700">
                                                    {b.memberships_count}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                                                            b.status === 'active'
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : 'bg-slate-200 text-slate-600'
                                                        }`}
                                                    >
                                                        {b.status}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-edit-branch-${b.id}`}
                                                            onClick={() => {
                                                                setEditingBranch(b);
                                                                setBranchName(b.name);
                                                                setBranchAddress(b.address ?? '');
                                                                setBranchPhone(b.phone ?? '');
                                                                setBranchReplyToEmail(b.reply_to_email ?? '');
                                                                setBranchOperatingHours(
                                                                    b.operating_hours ?? 'Mon–Sat • 9:00 AM – 6:00 PM'
                                                                );
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-toggle-branch-${b.id}`}
                                                            onClick={() => handleToggleBranchStatus(b)}
                                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
                                                        >
                                                            {b.status === 'active' ? 'Deactivate' : 'Activate'}
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: ROLES, PERMISSIONS & SEAT GOVERNANCE */}
                {activeTab === 'roles' && seatGovernance && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs" data-testid="roles-permissions-matrix">
                        <div className="px-5 py-4 border-b border-slate-100">
                            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                Authoritative Clinic Roles, Clinical Standing &amp; Permission Matrix
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Clinical signing, odontogram writes, and prescribing strictly require a Verified Dentist standing and are never granted by administrative ownership alone.
                            </p>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[10px]">
                                        <th className="py-3 px-4">Operational / Clinical Capability</th>
                                        <th className="py-3 px-3">Clinic Owner</th>
                                        <th className="py-3 px-3">Clinic Admin</th>
                                        <th className="py-3 px-3">Branch Manager</th>
                                        <th className="py-3 px-3 text-emerald-800">Doctor (Verified)</th>
                                        <th className="py-3 px-3 text-amber-800">Doctor (Unverified)</th>
                                        <th className="py-3 px-3">Receptionist</th>
                                        <th className="py-3 px-3">Dental Assistant</th>
                                        <th className="py-3 px-3">Admin Staff</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {seatGovernance.role_permission_matrix.map((row) => (
                                        <tr key={row.category} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-bold text-slate-900">{row.category}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.org_owner}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.admin}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.branch_admin}</td>
                                            <td className="py-3 px-3 font-semibold text-emerald-800">{row.doctor_verified}</td>
                                            <td className="py-3 px-3 text-amber-800">{row.doctor_unverified}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.receptionist}</td>
                                            <td className="py-3 px-3 text-slate-600">{row.dental_assistant}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.administrative_staff}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB: CLINICAL PREFERENCES & SERVICE FEE CATALOG */}
                {activeTab === 'preferences' && (
                    <div className="space-y-6" data-testid="clinical-preferences-panel">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Clinic Settings → Clinical Preferences → Default Clinical Chart
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Configure which clinical charting interface opens by default when doctors launch a clinical encounter in the Doctor Command Center.
                                </p>
                            </div>

                            <form onSubmit={handleSaveClinicalPreferences} className="space-y-6">
                                {/* Operations Mode Configuration */}
                                <div className="space-y-3" data-testid="operations-mode-card">
                                    <div>
                                        <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                            <i className="bi bi-gear-wide-connected text-teal-600" />
                                            <span>Clinic Operations Mode (Workflow Configuration)</span>
                                        </h4>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            Define the operational staffing arrangement for your clinic. In Solo Practice mode, dentists perform reception, appointments, treatment, and routine billing through one account.
                                        </p>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        {[
                                            {
                                                id: 'solo_practice' as const,
                                                title: 'Solo Practice / All-in-One',
                                                badge: '1-Doctor Clinics',
                                                desc: 'Designed for clinics where the dentist performs reception, queue check-in, appointments, treatment, and routine billing. Authorized doctors receive complete operational capabilities with zero account switching.',
                                            },
                                            {
                                                id: 'team_based' as const,
                                                title: 'Team-Based Practice',
                                                badge: 'Standard Staffed Clinic',
                                                desc: 'Designed for clinics with receptionists, dental assistants, and cashiers. Operational responsibilities are segregated by role with cross-role capabilities granted explicitly where needed.',
                                            },
                                            {
                                                id: 'custom' as const,
                                                title: 'Custom / Hybrid Mode',
                                                badge: 'Branch Flexibility',
                                                desc: 'Tailor operational presets per branch and per employee. A doctor can act as solo receptionist/cashier at one branch and strictly clinical at another.',
                                            },
                                        ].map((mode) => (
                                            <label
                                                key={mode.id}
                                                data-testid={`operations-mode-${mode.id}`}
                                                className={`cursor-pointer rounded-xl border-2 p-4 transition flex flex-col justify-between ${
                                                    operationsMode === mode.id
                                                        ? 'border-teal-600 bg-teal-50/40 ring-2 ring-teal-500/20'
                                                        : 'border-slate-200 hover:border-slate-300'
                                                }`}
                                            >
                                                <div>
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs font-bold text-slate-900">{mode.title}</span>
                                                        <input
                                                            type="radio"
                                                            name="operations_mode"
                                                            value={mode.id}
                                                            checked={operationsMode === mode.id}
                                                            onChange={() => setOperationsMode(mode.id)}
                                                            className="text-teal-600"
                                                        />
                                                    </div>
                                                    <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-600 mt-1.5">
                                                        {mode.badge}
                                                    </span>
                                                    <p className="text-[11px] text-slate-600 mt-2 leading-relaxed">{mode.desc}</p>
                                                </div>
                                            </label>
                                        ))}
                                    </div>
                                </div>

                                {/* Default Clinical Chart View */}
                                <div className="space-y-3 pt-4 border-t border-slate-100">
                                    <div>
                                        <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                            <i className="bi bi-layout-split text-teal-600" />
                                            <span>Default Clinical Chart View</span>
                                        </h4>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            Configure which clinical charting interface opens by default when launching an encounter in the Doctor Command Center.
                                        </p>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {[
                                        {
                                            id: 'digital_index_card' as const,
                                            title: 'Legacy Digital Index Card',
                                            desc: 'Opens the chronological Philippines dental index card ledger first (procedures, fees, discounts, payments, running balance).',
                                        },
                                        {
                                            id: 'odontogram' as const,
                                            title: 'Interactive 5-Surface Odontogram',
                                            desc: 'Opens the anatomical FDI 5-surface permanent (11–48) & primary (51–85) dental chart first.',
                                        },
                                        {
                                            id: 'split' as const,
                                            title: 'Split View (Odontogram + Index Card)',
                                            desc: 'Displays both the interactive 5-surface Odontogram and the Digital Index Card in one unified workspace.',
                                        },
                                    ].map((opt) => (
                                        <label
                                            key={opt.id}
                                            data-testid={`chart-pref-${opt.id}`}
                                            className={`cursor-pointer rounded-xl border-2 p-4 transition flex flex-col justify-between ${
                                                defaultChartMode === opt.id
                                                    ? 'border-emerald-600 bg-emerald-50/40'
                                                    : 'border-slate-200 hover:border-slate-300'
                                            }`}
                                        >
                                            <div>
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-slate-900">{opt.title}</span>
                                                    <input
                                                        type="radio"
                                                        name="default_clinical_chart"
                                                        value={opt.id}
                                                        checked={defaultChartMode === opt.id}
                                                        onChange={() => setDefaultChartMode(opt.id)}
                                                        className="text-emerald-600"
                                                    />
                                                </div>
                                                <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">{opt.desc}</p>
                                            </div>
                                        </label>
                                    ))}
                                    </div>
                                </div>

                                {/* Clinic Reply-To & Inbound Inquiry Routing */}
                                <div className="space-y-3 pt-4 border-t border-slate-100" data-testid="reply-to-email-section">
                                    <div>
                                        <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                            <i className="bi bi-envelope-at text-teal-600" />
                                            <span>Transactional Email &amp; Reply-To Routing</span>
                                        </h4>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            All outbound emails are securely delivered from the authorized provider mailbox (<code className="font-mono text-teal-700 bg-teal-50 px-1 py-0.5 rounded">dentra@xoftwarex.com</code>) with your dynamic clinic sender name. Patient replies route to your verified reply-to address.
                                        </p>
                                    </div>
                                    <div className="max-w-md">
                                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                            Clinic Reply-To Mailbox (Optional)
                                        </label>
                                        <input
                                            type="email"
                                            value={clinicReplyToEmail}
                                            onChange={(e) => setClinicReplyToEmail(e.target.value)}
                                            placeholder="e.g. reception@yourdentalclinic.com"
                                            data-testid="input-clinic-reply-to"
                                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                                        />
                                        <p className="text-[10px] text-slate-400 mt-1">
                                            Leave blank to use the system inquiry mailbox (<code className="font-mono">inquiry@xoftwarex.com</code>). Branches can override this with their own local desk mailbox.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                                    <div className="text-xs text-slate-500">
                                        Active Default:{' '}
                                        <strong className="font-mono text-slate-900" data-testid="active-default-chart-mode">
                                            {defaultChartMode}
                                        </strong>
                                    </div>
                                    <button
                                        type="submit"
                                        data-testid="btn-save-clinical-preferences"
                                        disabled={isSubmitting}
                                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50"
                                    >
                                        {isSubmitting ? 'Saving...' : 'Save Clinical Preferences'}
                                    </button>
                                </div>
                            </form>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="px-5 py-4 border-b border-slate-100">
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Clinic Service &amp; Procedure Fee Catalog ({procedureTemplates.length})
                                </h3>
                            </div>

                            <form
                                onSubmit={handleSaveProcedureTemplate}
                                className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                            >
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                        Trigger Keyword *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        data-testid="input-tpl-keyword"
                                        value={tplKeyword}
                                        onChange={(e) => setTplKeyword(e.target.value)}
                                        placeholder="e.g. prophy"
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                        Procedure / Finding Name *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        data-testid="input-tpl-finding"
                                        value={tplFinding}
                                        onChange={(e) => setTplFinding(e.target.value)}
                                        placeholder="e.g. Oral Prophylaxis (Scaling & Polishing)"
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                        Default Fee (PHP) *
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        required
                                        data-testid="input-tpl-fee"
                                        value={tplFee}
                                        onChange={(e) => setTplFee(e.target.value)}
                                        placeholder="1500.00"
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                                    />
                                </div>
                                <div>
                                    <button
                                        type="submit"
                                        data-testid="btn-save-procedure-template"
                                        disabled={isSubmitting}
                                        className="w-full px-3 py-1.5 rounded-lg bg-[#122a50] text-white text-xs font-bold hover:bg-slate-800"
                                    >
                                        + Save Service
                                    </button>
                                </div>
                            </form>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                            <th className="py-2.5 px-4">Keyword</th>
                                            <th className="py-2.5 px-4">Procedure / Service Name</th>
                                            <th className="py-2.5 px-4 text-right">Default Fee</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {procedureTemplates.length === 0 ? (
                                            <tr>
                                                <td colSpan={3} className="py-6 text-center text-slate-400 italic">
                                                    No custom procedure templates added yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            procedureTemplates.map((pt) => (
                                                <tr key={pt.id}>
                                                    <td className="py-2.5 px-4 font-mono font-bold text-indigo-700">
                                                        {pt.trigger_keyword}
                                                    </td>
                                                    <td className="py-2.5 px-4 font-semibold text-slate-800">
                                                        {pt.finding_text}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                                                        ₱{Number(pt.default_fee).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB: EXPORTS */}
                {activeTab === 'exports' && (
                    <div className="space-y-6">
                        <div className="bg-gradient-to-r from-blue-900 to-indigo-950 p-6 rounded-2xl text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                            <div>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-500/20 text-blue-200 border border-blue-400/30 mb-2">
                                    Zero Data Hostage Guarantee
                                </span>
                                <h3 className="text-lg font-bold text-white">Authoritative Tenant Cryptographic Data Export</h3>
                                <p className="text-xs text-blue-200 mt-1 max-w-2xl leading-relaxed">
                                    Export all practice master data, branch layouts, and operational ledgers into a portable, cryptographically verified JSON archive protected by SHA-256.
                                </p>
                            </div>
                            <button
                                type="button"
                                data-testid="btn-hero-generate-export"
                                disabled={isGeneratingExport}
                                onClick={handleGenerateExport}
                                className="px-5 py-2.5 bg-white hover:bg-blue-50 text-blue-950 font-bold text-xs rounded-xl shadow-sm transition shrink-0 disabled:opacity-50 flex items-center gap-2"
                            >
                                <i className={`bi ${isGeneratingExport ? 'bi-arrow-repeat animate-spin' : 'bi-download'}`} />
                                <span>{isGeneratingExport ? 'Generating Export...' : 'Request Export Now'}</span>
                            </button>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                            <th className="py-3 px-4">Export ID</th>
                                            <th className="py-3 px-4">Status</th>
                                            <th className="py-3 px-4 font-mono">SHA-256 Checksum</th>
                                            <th className="py-3 px-4 text-right">File Size</th>
                                            <th className="py-3 px-4">Generated At</th>
                                            <th className="py-3 px-4 text-right">Download</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {exports.length === 0 ? (
                                            <tr>
                                                <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                                                    No export archives generated yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            exports.map((exp) => (
                                                <tr key={exp.id}>
                                                    <td className="py-3.5 px-4 font-mono font-bold text-slate-800">#{exp.id}</td>
                                                    <td className="py-3.5 px-4">
                                                        <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-emerald-100 text-emerald-800">
                                                            {exp.status}
                                                        </span>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                        {exp.checksum ? `${exp.checksum.substring(0, 16)}...` : '—'}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-right font-mono text-slate-700">
                                                        {exp.file_size_bytes ? `${(exp.file_size_bytes / 1024).toFixed(1)} KB` : '—'}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-slate-600">
                                                        {exp.completed_at ? new Date(exp.completed_at).toLocaleString() : 'Processing'}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-right">
                                                        <a
                                                            href={exp.download_url}
                                                            data-testid={`btn-download-export-${exp.id}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg transition"
                                                        >
                                                            <i className="bi bi-download" />
                                                            <span>Download JSON</span>
                                                        </a>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB: DESIGN SYSTEM */}
                {activeTab === 'design' && (
                    <div className="space-y-6">
                        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <h2 className="text-base font-bold text-slate-900">S1-05 Reusable Component Catalog</h2>
                                <div className="w-full sm:w-80">
                                    <SearchInput
                                        id="component-catalog-search"
                                        label="Filter UI primitives"
                                        value={searchFilter}
                                        onChange={setSearchFilter}
                                        placeholder="Filter primitives by name..."
                                    />
                                </div>
                            </div>

                            <DataTable
                                caption="S1-05 Design System Primitives and S1-06 Reuse Mapping"
                                columns={designColumns}
                                data={filteredComponents}
                                getRowKey={(row) => row.id}
                                onRowClick={() => setDrawerOpen(true)}
                                footerSummary={`Showing ${filteredComponents.length} of ${COMPONENT_CATALOG.length} reusable S1-05 UI primitives.`}
                            />
                        </section>
                    </div>
                )}
            </div>

            {/* MODAL: INVITE TEAM MEMBER */}
            {showInviteModal && (
                <div
                    data-testid="invite-team-modal"
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                >
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Invite Clinic Team Member</h3>
                                <p className="text-xs text-slate-500">
                                    Sends a 7-day, single-use workforce invitation bound to Xoftware X Central identity.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowInviteModal(false)}
                                className="text-slate-400 hover:text-slate-600"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleInviteSubmit} className="space-y-4 mt-4">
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
                                        <option value="branch_admin">Branch Manager</option>
                                        <option value="admin">Clinic Administrator</option>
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

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setShowInviteModal(false)}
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
                    </div>
                </div>
            )}

            {/* DRAWER: MEMBER DETAIL, BRANCHES, DELEGABLE CAPABILITIES & GOVERNANCE */}
            <Drawer
                isOpen={Boolean(selectedMember)}
                onClose={() => setSelectedMember(null)}
                title={selectedMember ? `Manage Team Member · ${selectedMember.name}` : 'Manage Member'}
                subtitle={selectedMember?.email ?? ''}
                footer={
                    selectedMember ? (
                        <div className="flex items-center justify-between w-full gap-2">
                            <div className="flex items-center gap-1.5">
                                {selectedMember.user_id !== auth?.user?.id && (
                                    <>
                                        {selectedMember.status === 'active' ? (
                                            <button
                                                type="button"
                                                data-testid={`btn-suspend-member-${selectedMember.user_id}`}
                                                disabled={isSubmitting}
                                                onClick={() => handleSuspendMember(selectedMember)}
                                                className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold"
                                            >
                                                Suspend Access
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                data-testid={`btn-restore-member-${selectedMember.user_id}`}
                                                disabled={isSubmitting}
                                                onClick={() => handleRestoreMember(selectedMember)}
                                                className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold"
                                            >
                                                Restore Access
                                            </button>
                                        )}
                                        {selectedMember.status !== 'inactive' && (
                                            <button
                                                type="button"
                                                data-testid={`btn-revoke-member-${selectedMember.user_id}`}
                                                disabled={isSubmitting}
                                                onClick={() => handleRevokeMember(selectedMember)}
                                                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold"
                                            >
                                                Revoke Membership
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                                <Button variant="outline" onClick={() => setSelectedMember(null)}>
                                    Close
                                </Button>
                                <button
                                    type="button"
                                    data-testid="btn-save-member-drawer"
                                    disabled={isSubmitting}
                                    onClick={handleSaveMember}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </div>
                    ) : undefined
                }
            >
                {selectedMember && (
                    <form onSubmit={handleSaveMember} className="space-y-5 text-xs" data-testid="member-detail-drawer">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">First Name</label>
                                <input
                                    type="text"
                                    value={editFirstName}
                                    onChange={(e) => setEditFirstName(e.target.value)}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Last Name</label>
                                <input
                                    type="text"
                                    value={editLastName}
                                    onChange={(e) => setEditLastName(e.target.value)}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Phone</label>
                                <input
                                    type="text"
                                    value={editPhone}
                                    onChange={(e) => setEditPhone(e.target.value)}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Workforce Code</label>
                                <input
                                    type="text"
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
                                    disabled={selectedMember.user_id === auth?.user?.id}
                                    value={editRole}
                                    onChange={(e) => setEditRole(e.target.value)}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs disabled:bg-slate-100"
                                >
                                    <option value="staff">Support Staff</option>
                                    <option value="doctor">Doctor / Dentist</option>
                                    <option value="branch_admin">Branch Manager</option>
                                    <option value="admin">Clinic Administrator</option>
                                    <option value="org_owner">Clinic Owner</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                    Staff Sub-Category
                                </label>
                                <select
                                    data-testid="select-member-staff-category"
                                    value={editStaffCategory}
                                    onChange={(e) => setEditStaffCategory(e.target.value)}
                                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                                >
                                    <option value="receptionist">Receptionist</option>
                                    <option value="dental_assistant">Dental Assistant</option>
                                    <option value="administrative_staff">Administrative Staff</option>
                                    <option value="clinic_manager">Clinic / Branch Manager</option>
                                    <option value="dentist">Dentist</option>
                                    <option value="clinic_owner">Clinic Owner</option>
                                </select>
                            </div>
                        </div>

                        {/* Operational Role Preset */}
                        <div className="pt-3 border-t border-slate-100">
                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                Operational Role Preset
                            </label>
                            <select
                                data-testid="select-operational-preset"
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

                        {seatGovernance?.delegable_capabilities && selectedMember.user_id !== auth?.user?.id && (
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
                                        const isEffective = selectedMember.effective_capabilities?.includes(cap.key) ?? false;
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

                        {selectedMember.recent_activity && selectedMember.recent_activity.length > 0 && (
                            <div className="pt-3 border-t border-slate-100 space-y-2">
                                <label className="block text-[10px] font-bold uppercase text-slate-600">
                                    Recent Audit Activity
                                </label>
                                <div className="space-y-1">
                                    {selectedMember.recent_activity.map((act) => (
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

            {/* MODAL: ADD OR EDIT BRANCH */}
            {(showAddBranchModal || editingBranch) && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <h3 className="text-base font-bold text-slate-900">
                                {editingBranch ? `Edit Branch · ${editingBranch.name}` : 'Add Operational Branch'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowAddBranchModal(false);
                                    setEditingBranch(null);
                                }}
                                className="text-slate-400 hover:text-slate-600"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>

                        <form onSubmit={editingBranch ? handleUpdateBranch : handleCreateBranch} className="space-y-4 mt-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Branch Name *</label>
                                <input
                                    type="text"
                                    required
                                    data-testid="input-branch-name"
                                    value={branchName}
                                    onChange={(e) => setBranchName(e.target.value)}
                                    placeholder="e.g. Mandaue City Satellite"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                />
                            </div>

                            {!editingBranch && (
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                        Slug / Identifier (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        data-testid="input-branch-slug"
                                        value={branchSlug}
                                        onChange={(e) => setBranchSlug(e.target.value)}
                                        placeholder="e.g. mnd-sat-01"
                                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                    />
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Address</label>
                                <input
                                    type="text"
                                    data-testid="input-branch-address"
                                    value={branchAddress}
                                    onChange={(e) => setBranchAddress(e.target.value)}
                                    placeholder="e.g. 2nd Flr City Mall, Mandaue"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Phone</label>
                                <input
                                    type="text"
                                    data-testid="input-branch-phone"
                                    value={branchPhone}
                                    onChange={(e) => setBranchPhone(e.target.value)}
                                    placeholder="e.g. +63 32 888 1234"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Branch Reply-To Email (Optional)
                                </label>
                                <input
                                    type="email"
                                    data-testid="input-branch-reply-to"
                                    value={branchReplyToEmail}
                                    onChange={(e) => setBranchReplyToEmail(e.target.value)}
                                    placeholder="e.g. branch.desk@yourclinic.com"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                    When set, appointment and billing notification replies for this branch will be sent here instead of clinic-wide.
                                </p>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Operating Hours
                                </label>
                                <input
                                    type="text"
                                    data-testid="input-branch-hours"
                                    value={branchOperatingHours}
                                    onChange={(e) => setBranchOperatingHours(e.target.value)}
                                    placeholder="Mon–Sat • 9:00 AM – 6:00 PM"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowAddBranchModal(false);
                                        setEditingBranch(null);
                                    }}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-submit-branch"
                                    disabled={isSubmitting || !branchName.trim()}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50"
                                >
                                    {isSubmitting ? 'Saving...' : editingBranch ? 'Save Branch' : 'Create Branch'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: EDIT DOCTOR CREDENTIALS & LEAVE DATES */}
            {editingDentist && (
                <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Doctor Credentials (PRC) &amp; Leave</h3>
                                <p className="text-xs text-slate-500">{editingDentist.name}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditingDentist(null)}
                                className="text-slate-400 hover:text-slate-600"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveDentistCredentials} className="space-y-4 mt-4">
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

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                        Specialization
                                    </label>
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
                                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                        Chair / Operatory
                                    </label>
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
                                    onClick={() => setEditingDentist(null)}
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
            )}

            {/* MODAL: DOCTOR BRANCH WEEKLY SCHEDULE */}
            {schedulingDentist && (
                <div
                    data-testid="dentist-schedule-modal"
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                >
                    <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">
                                    Branch Weekly Working Hours · {schedulingDentist.name}
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Configure working days, shift hours, lunch break, and appointment slot duration per branch.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSchedulingDentist(null)}
                                className="text-slate-400 hover:text-slate-600"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveDentistSchedule} className="space-y-4 mt-4 text-xs">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                        Branch Location
                                    </label>
                                    <select
                                        value={scheduleBranchId}
                                        onChange={(e) => handleScheduleBranchChange(Number(e.target.value))}
                                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
                                    >
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                        Slot Duration (Minutes)
                                    </label>
                                    <input
                                        type="number"
                                        min={10}
                                        max={180}
                                        value={scheduleForm.slot_duration_minutes}
                                        onChange={(e) =>
                                            setScheduleForm({
                                                ...scheduleForm,
                                                slot_duration_minutes: Number(e.target.value),
                                            })
                                        }
                                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2 border border-slate-100 rounded-xl p-3 bg-slate-50/50">
                                {(
                                    [
                                        ['mon', 'Monday'],
                                        ['tue', 'Tuesday'],
                                        ['wed', 'Wednesday'],
                                        ['thu', 'Thursday'],
                                        ['fri', 'Friday'],
                                        ['sat', 'Saturday'],
                                        ['sun', 'Sunday'],
                                    ] as const
                                ).map(([code, label]) => {
                                    const workingKey = `${code}_working` as keyof DentistBranchSchedule;
                                    const startKey = `${code}_start` as keyof DentistBranchSchedule;
                                    const endKey = `${code}_end` as keyof DentistBranchSchedule;
                                    const isWorking = Boolean(scheduleForm[workingKey]);
                                    return (
                                        <div key={code} className="grid grid-cols-3 items-center gap-2">
                                            <label className="inline-flex items-center gap-2 font-semibold text-slate-800">
                                                <input
                                                    type="checkbox"
                                                    checked={isWorking}
                                                    onChange={(e) =>
                                                        setScheduleForm({
                                                            ...scheduleForm,
                                                            [workingKey]: e.target.checked,
                                                        })
                                                    }
                                                />
                                                <span>{label}</span>
                                            </label>
                                            <input
                                                type="time"
                                                disabled={!isWorking}
                                                value={String(scheduleForm[startKey])}
                                                onChange={(e) =>
                                                    setScheduleForm({
                                                        ...scheduleForm,
                                                        [startKey]: e.target.value,
                                                    })
                                                }
                                                className="px-2 py-1 border border-slate-200 rounded text-xs font-mono disabled:opacity-40"
                                            />
                                            <input
                                                type="time"
                                                disabled={!isWorking}
                                                value={String(scheduleForm[endKey])}
                                                onChange={(e) =>
                                                    setScheduleForm({
                                                        ...scheduleForm,
                                                        [endKey]: e.target.value,
                                                    })
                                                }
                                                className="px-2 py-1 border border-slate-200 rounded text-xs font-mono disabled:opacity-40"
                                            />
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setSchedulingDentist(null)}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-submit-dentist-schedule"
                                    disabled={isSubmitting}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save Weekly Schedule'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Design System Verification Drawer */}
            <Drawer
                isOpen={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                title="Slide-Over Drawer Primitive Verification"
                subtitle="Accessible modal dialog with Escape key close and backdrop dismissal"
                footer={
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => setDrawerOpen(false)}>
                            Close Drawer
                        </Button>
                    </div>
                }
            >
                <div className="space-y-4 text-sm text-slate-700">
                    <p>
                        This slide-over drawer primitive (<code className="font-mono text-xs">Drawer.tsx</code>) is directly reused for Team Member Administration and Patient Registration.
                    </p>
                </div>
            </Drawer>
        </AppShellLayout>
    );
}
