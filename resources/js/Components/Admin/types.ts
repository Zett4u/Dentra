import type { SharedInertiaProps } from '@/types/inertia';

export interface BranchBlockedDate {
    date: string;
    reason?: string | null;
}

export interface FoundationBranch {
    id: number;
    name: string;
    slug: string;
    status: 'active' | 'inactive';
    address: string | null;
    phone: string | null;
    reply_to_email?: string | null;
    timezone?: string | null;
    operating_hours: string | null;
    structured_hours?: StructuredOperatingHours | null;
    operations_mode?: string | null;
    effective_settings?: Record<string, { value: unknown; origin: string }>;
    max_appointments_per_hour?: number;
    default_appointment_duration_minutes?: number;
    booking_interval_minutes?: number;
    min_advance_booking_minutes?: number;
    max_booking_horizon_days?: number;
    blocked_dates?: BranchBlockedDate[];
    memberships_count: number;
    doctors_count?: number;
    staff_count?: number;
    today_appointments_count?: number;
    queue_count?: number;
}

export interface StructuredDayHours {
    open: boolean;
    start: string;
    end: string;
    break_start?: string | null;
    break_end?: string | null;
}

export interface StructuredOperatingHours {
    mon: StructuredDayHours;
    tue: StructuredDayHours;
    wed: StructuredDayHours;
    thu: StructuredDayHours;
    fri: StructuredDayHours;
    sat: StructuredDayHours;
    sun: StructuredDayHours;
}

export interface OnboardingStep {
    id: string;
    title: string;
    description: string;
    is_completed: boolean;
    is_blocked?: boolean;
    blocked_reason?: string | null;
    missing_reason?: string | null;
    cta_label: string;
    cta_href: string;
}

export interface OnboardingProgressData {
    is_complete: boolean;
    admin_setup_complete?: boolean;
    clinical_readiness_complete?: boolean;
    readiness_status_label?: string;
    completed_count: number;
    total_steps: number;
    completion_percent: number;
    steps: OnboardingStep[];
}

export interface DentistBranchSchedule {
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
    id: number;
    user_id: number;
    name: string;
    email: string;
    license_number: string;
    specialization: string;
    primary_branch_id?: number | null;
    chair_assignment?: string | null;
    verification_status: 'unverified' | 'verified' | 'revoked' | 'invited' | 'rejected';
    is_verified: boolean;
    verified_at: string | null;
    verified_by_name?: string | null;
    rejection_reason?: string | null;
    can_prescribe: boolean;
    can_supervise: boolean;
    can_collect_payments?: boolean;
    queue_status?: 'available' | 'busy' | 'on_break' | 'offline';
    expires_at?: string | null;
    leave_dates?: string[];
    schedules?: DentistBranchSchedule[];
    upcoming_appointments_count?: number;
    is_pending_invitation?: boolean;
    invitation_id?: number | null;
}

export interface FoundationMember {
    user_id: number;
    name: string;
    first_name?: string;
    last_name?: string;
    email: string;
    phone?: string | null;
    workforce_code?: string | null;
    tenant_role: string;
    staff_category?: string | null;
    custom_role_id?: number | null;
    custom_role_name?: string | null;
    custom_role_status?: string | null;
    operational_preset?: string | null;
    status: 'active' | 'suspended' | 'inactive' | string;
    suspension_reason?: string | null;
    has_local_password?: boolean;
    is_oidc_only?: boolean;
    auth_type?: 'local' | 'oidc_only' | 'hybrid';
    assigned_branch_ids: number[];
    primary_branch_id?: number | null;
    capability_sources?: Record<string, { allowed: boolean; source: string }>;
    branch_assignments?: Array<{
        branch_id: number;
        role: string;
        operational_preset?: string | null;
        capability_overrides?: Record<string, boolean>;
    }>;
    capability_overrides?: Record<string, boolean>;
    effective_capabilities?: string[];
    dentist_profile?: FoundationDentist | null;
    schedules?: DentistBranchSchedule[];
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
    custom_role_id?: number | null;
    custom_role_name?: string | null;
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

export interface CapabilityGroup {
    id: string;
    label: string;
    clinical_workflow: boolean;
    capabilities: Array<{
        key: string;
        label: string;
        custom_role_only?: boolean;
    }>;
}

export interface ProtectedCapabilityItem {
    key: string;
    label: string;
    category: 'owner_governance' | 'professional_authority' | string;
}

export interface CustomRoleAssignedMember {
    user_id: number;
    name: string;
    tenant_role: string;
    status: string;
}

export interface CustomRoleSummary {
    id: number;
    name: string;
    slug: string;
    description: string | null;
    permissions: string[];
    status: 'active' | 'archived' | string;
    created_at: string | null;
    updated_at: string | null;
    archived_at?: string | null;
    creator_name?: string | null;
    assigned_members_count: number;
    assigned_members?: CustomRoleAssignedMember[];
}

export interface SeatGovernanceProps {
    plan_code: string;
    subscription_state: string;
    expires_at?: string | null;
    subscription_version?: number;
    last_synced_at?: string | null;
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
    capability_groups?: CapabilityGroup[];
    protected_capabilities?: ProtectedCapabilityItem[];
    role_permission_matrix: Array<{
        category: string;
        org_owner: string;
        admin: string;
        branch_admin: string;
        doctor_verified: string;
        doctor_unverified: string;
        receptionist: string;
        dental_assistant?: string;
        administrative_staff?: string;
    }>;
}

export interface FoundationExport {
    id: number;
    status: string;
    scope?: string;
    branch_id?: number | null;
    branch_name?: string | null;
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

export interface ClinicSettings {
    name: string;
    timezone: string;
    currency: string;
    /** @deprecated Legacy preference; the Digital Index Card is the only supported presentation. */
    default_clinical_chart?: 'digital_index_card' | 'odontogram' | 'split';
    operations_mode?: 'solo_practice' | 'team_based' | 'custom';
    reply_to_email?: string | null;
}

export interface AdminPermissions {
    can_manage_team: boolean;
    can_invite_staff: boolean;
    can_verify_doctors: boolean;
    can_create_branches: boolean;
    can_edit_branches: boolean;
    can_toggle_branches: boolean;
    can_manage_preferences: boolean;
    can_manage_roles?: boolean;
    can_manage_custom_roles?: boolean;
    can_manage_schedules?: boolean;
    can_view_reports?: boolean;
    can_export_data: boolean;
}

export interface ScheduleSummaryData {
    today: string;
    timezone: string;
    total_doctors: number;
    configured_branch_schedules: number;
    on_leave_today_count: number;
    upcoming_appointments_total: number;
}

export interface ReportBranchRow {
    branch_id: number;
    branch_name: string;
    status: string;
    today_appointments: number;
    active_queue: number | null;
    month_collected: number | null;
    outstanding_balance: number | null;
    pending_follow_ups: number;
    active_workforce: number;
}

export interface ReportsWorkspaceData {
    generated_at: string;
    currency: string;
    overview: DashboardOverviewData;
    branch_breakdown: ReportBranchRow[];
    notification_health: {
        sent_30d: number;
        failed_30d: number;
    };
    entitlements: {
        has_billing: boolean;
        has_queue: boolean;
        can_export_data: boolean;
    };
}

export interface DashboardAlertItem {
    id: string;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
    action_label: string;
    href: string;
}

export interface DashboardActivityItem {
    id: number;
    action: string;
    summary: string;
    actor_name: string;
    resource_type: string | null;
    occurred_at: string | null;
}

export interface DashboardOverviewData {
    generated_at: string;
    today_label: string;
    timezone: string;
    scope: {
        mode: 'branch' | 'tenant';
        branch_id: number | null;
        branch_name: string;
        branch_ids: number[];
        can_toggle_tenant_scope: boolean;
    };
    appointments: {
        today_total: number;
        confirmed: number;
        pending_confirmation: number;
        in_clinic: number;
        completed: number;
        cancelled_or_no_show: number;
        upcoming_7_days: number;
    };
    queue: {
        entitled: boolean;
        waiting: number;
        in_consultation: number;
        completed_today: number;
        cancelled_today: number;
        walk_ins_today: number;
        active_tickets: number;
    };
    doctors_and_staff: {
        active_doctors: number;
        verified_doctors: number;
        unverified_doctors: number;
        available_doctors_now: number;
        busy_or_on_break_doctors: number;
        on_leave_today_doctors: number;
        active_staff: number;
        active_admins: number;
        pending_invitations?: number;
        operational_branches?: number;
        total_active_in_scope: number;
        preview: Array<{
            user_id: number;
            name: string;
            specialization: string;
            is_verified: boolean;
            verification_status: string;
            queue_status: string;
            chair_assignment?: string | null;
        }>;
    };
    collections: {
        entitled: boolean;
        currency: string;
        today_collected: number;
        today_transactions_count: number;
        month_collected: number;
        outstanding_balance: number;
        open_invoices_count: number;
    };
    follow_ups: {
        pending_total: number;
        overdue: number;
        due_today: number;
        unconfirmed_appointments: number;
    };
    alerts: DashboardAlertItem[];
    recent_activity: DashboardActivityItem[];
    onboarding?: OnboardingProgressData | null;
}

export interface AdminBaseProps extends SharedInertiaProps {
    isAdmin?: boolean;
    adminPermissions?: AdminPermissions;
    branches?: FoundationBranch[];
    seatGovernance?: SeatGovernanceProps | null;
    customRoles?: CustomRoleSummary[];
}

export const DEFAULT_SCHEDULE = (branchId: number): DentistBranchSchedule => ({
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

export function formatMoney(amount: number, currency = 'PHP'): string {
    const symbol = currency === 'USD' ? '$' : '₱';
    return `${symbol}${Number(amount || 0).toLocaleString('en-PH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
}

export function resolveDentistStandingBadge(status: string): {
    tone: 'success' | 'warning' | 'danger' | 'neutral';
    label: string;
} {
    if (status === 'verified') return { tone: 'success', label: 'Verified PRC' };
    if (status === 'rejected') return { tone: 'danger', label: 'Rejected' };
    if (status === 'revoked') return { tone: 'neutral', label: 'Revoked' };
    return { tone: 'warning', label: 'Pending Review' };
}

