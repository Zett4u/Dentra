export interface AuthenticatedUser {
    id: number;
    name: string;
    email: string;
    role?: string;
    first_name?: string;
    middle_name?: string;
    last_name?: string;
    suffix?: string;
    phone?: string;
    is_platform_operator?: boolean;
}

export interface TenantSharedContext {
    id: number;
    slug: string;
    name: string;
    status: string;
    role: string;
    staff_category?: string | null;
    timezone: string;
    currency: string;
    operations_mode?: 'solo_practice' | 'team_based' | 'custom' | string;
    logo_url?: string | null;
    short_name?: string | null;
    brand_primary_color?: string | null;
    available_tenants?: Array<{ id: number; name: string; slug: string; role: string }>;
}

export interface BranchStructuredDay {
    open: boolean;
    start: string | null;
    end: string | null;
    break_start?: string | null;
    break_end?: string | null;
}

export interface BranchSharedContext {
    id: number;
    name: string;
    status: string;
    role: string;
    timezone?: string | null;
    operations_mode?: 'inherited' | 'solo_practice' | 'team_based' | 'custom' | string;
    is_org_admin_bypass: boolean;
    structured_hours?: Record<string, BranchStructuredDay>;
    available_branches?: Array<{
        id: number;
        name: string;
        slug: string;
        structured_hours?: Record<string, BranchStructuredDay>;
    }>;
}

export interface NavigationBanner {
    type: 'danger' | 'warning' | 'info' | 'notice';
    message: string;
    action_label: string | null;
    action_route: string | null;
}

export interface NavigationItem {
    id: string;
    label: string;
    icon: string;
    route: string;
    enabled: boolean;
    badge: string | null;
    can_create?: boolean;
    can_write?: boolean;
}

export interface SubscriptionSummary {
    plan_code: string;
    plan_label: string;
    status:
        | 'active'
        | 'trial'
        | 'expiring'
        | 'grace_period'
        | 'past_due'
        | 'expired'
        | 'suspended'
        | 'cancelled'
        | string;
    days_remaining: number | null;
    expires_at: string | null;
    renewal_date_label: string | null;
    used_seats: number;
    reserved_seats: number;
    max_seats: number | null;
    can_renew: boolean;
    upgrade_route: string;
}

export interface InAppNotificationItem {
    id: number;
    type: string;
    title: string;
    body: string;
    severity?: 'info' | 'success' | 'warning' | 'urgent';
    priority?: 'low' | 'normal' | 'high' | 'urgent' | string;
    category?: string | null;
    patient_name?: string | null;
    schedule_label?: string | null;
    action_label?: string | null;
    action_item_id?: number | null;
    action_url?: string | null;
    read_at: string | null;
    archived_at?: string | null;
    created_at: string;
}

export interface NotificationPreferences {
    sound_mode: 'all' | 'important_only' | 'muted';
    push_enabled?: boolean;
    quiet_hours_enabled: boolean;
    quiet_hours_start: string;
    quiet_hours_end: string;
    timezone: string;
    category_preferences?: Record<string, boolean>;
}

export interface PushDeviceRecord {
    id: number;
    branch_id: number | null;
    device_name: string;
    status: string;
    content_encoding: string;
    endpoint_hash: string;
    is_current_device: boolean;
    created_at?: string | null;
    last_seen_at: string | null;
    last_success_at: string | null;
    last_failure_at: string | null;
}

export interface PushStatusResponse {
    enabled: boolean;
    vapid_public_key: string | null;
    push_enabled: boolean;
    devices: PushDeviceRecord[];
}

export interface ActionItemRecord {
    id: number;
    branch_id: number;
    queue_key: string;
    item_type: string;
    resource_type: string;
    resource_id: number;
    patient_id: number | null;
    patient_name: string | null;
    required_capability: string;
    priority: 'low' | 'normal' | 'high' | 'urgent' | string;
    status: 'open' | 'claimed' | 'in_progress' | 'overdue' | 'completed' | 'cancelled' | string;
    ownership_mode: string;
    assigned_user_id: number | null;
    assigned_user_name: string | null;
    claimed_by_user_id: number | null;
    claimed_by_user_name: string | null;
    title: string;
    summary: string | null;
    destination_url: string;
    due_at: string | null;
    escalated_at: string | null;
    completed_at: string | null;
    version: number;
    metadata?: Record<string, unknown> | null;
    created_at: string;
}

export interface ActionItemEventRecord {
    id: number;
    action: string;
    from_status: string | null;
    to_status: string | null;
    actor_name: string;
    from_user_name: string | null;
    to_user_name: string | null;
    note: string | null;
    created_at: string;
}

export interface EffectiveAccessProjection {
    subscription_state: string;
    plan_code: string;
    version?: number;
    operations_mode?: string;
    entitlements: string[];
    role: string;
    branch_role: string;
    staff_category?: string | null;
    is_workforce: boolean;
    is_admin: boolean;
    is_verified_dentist: boolean;
    is_operational: boolean;
    is_read_only: boolean;
    can_export: boolean;
    can_renew: boolean;
    canRead: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canSend: boolean;
    canVoid: boolean;
    actions: {
        canRead?: boolean;
        canCreate?: boolean;
        canUpdate?: boolean;
        canSend?: boolean;
        canVoid?: boolean;
        canCreatePackage?: boolean;
        canEditPackage?: boolean;
        canArchivePackage?: boolean;
        canCreatePatient?: boolean;
        canEditPatient?: boolean;
        canCreateAppointment?: boolean;
        canRescheduleAppointment?: boolean;
        canCancelAppointment?: boolean;
        canCheckIn?: boolean;
        canCallNext?: boolean;
        canWriteClinical?: boolean;
        canSignClinical?: boolean;
        canSendFollowUp?: boolean;
        canSendTransactionalEmail?: boolean;
        canCreateInvoice?: boolean;
        canRecordPayment?: boolean;
        canInviteStaff?: boolean;
        canManageSettings?: boolean;
        patients_view: boolean;
        patients_create: boolean;
        patients_edit: boolean;
        patients_archive: boolean;
        appointments_view: boolean;
        appointments_create: boolean;
        appointments_reschedule: boolean;
        appointments_cancel: boolean;
        appointments_manage_status: boolean;
        queue_view: boolean;
        queue_manage: boolean;
        clinical_read: boolean;
        clinical_write: boolean;
        clinical_sign?: boolean;
        followup_view: boolean;
        followup_manage: boolean;
        followup_send: boolean;
        packages_view: boolean;
        packages_manage: boolean;
        package_catalog_manage?: boolean;
        billing_view: boolean;
        billing_create: boolean;
        billing_payment: boolean;
        billing_send_receipt: boolean;
        billing_void: boolean;
        team_manage: boolean;
        data_export: boolean;
    };
    modules: {
        dashboard: boolean;
        reception: boolean;
        dcc: boolean;
        calendar: boolean;
        follow_up: boolean;
        patients: boolean;
        packages: boolean;
        package_management?: boolean;
        billing: boolean;
        admin: boolean;
        reports?: boolean;
        exports?: boolean;
        audit: boolean;
    };
}

export interface NavigationModel {
    banner: NavigationBanner | null;
    is_read_only: boolean;
    subscription_state: string;
    items: NavigationItem[];
    effective_access?: EffectiveAccessProjection;
}

export interface RegisteredPatientConfirmation {
    id: number;
    chart_number: string;
    first_name: string;
    last_name: string;
    display_name: string;
    dob?: string;
    gender?: string;
    intake_source?: string;
    created_at?: string;
}

export interface SharedInertiaProps {
    auth: {
        user: AuthenticatedUser;
    } | null;
    tenant: TenantSharedContext | null;
    branch: BranchSharedContext | null;
    capabilities: Record<string, boolean>;
    navigation: NavigationModel | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    subscriptionSummary?: SubscriptionSummary | null;
    unreadNotificationsCount?: number;
    notificationPreferences?: NotificationPreferences | null;
    flash?: {
        success?: string | null;
        error?: string | null;
        registeredPatient?: RegisteredPatientConfirmation | null;
    };
    [key: string]: unknown;
}

export interface PatientRegistryPermissions {
    canViewPatients: boolean;
    canCreatePatient: boolean;
    canEditPatient: boolean;
    canViewMedicalAlerts: boolean;
    canEditMedicalAlerts?: boolean;
}

export interface SyntheticPatientRecord {
    id: string;
    chartNumber: string;
    firstName: string;
    middleName?: string;
    lastName: string;
    suffix?: string;
    fullNameFormatted: string;
    dateOfBirth: string;
    ageYears: number;
    sexAtBirth: 'male' | 'female' | 'intersex' | 'prefer_not_to_say';
    maskedMobile: string;
    maskedEmail: string;
    branchCode: string;
    branchName: string;
    status: 'active' | 'inactive' | 'archived';
    isPediatric: boolean;
    guardianSummary?: string;
    lastVisitDate: string;
    allergiesSummary: string;
    medicalAlertsSummary: string;
}

export interface DirectoryPatientRecord {
    id: number;
    chart_number: string;
    first_name: string;
    middle_name: string | null;
    last_name: string;
    suffix: string | null;
    full_name_formatted: string;
    date_of_birth: string;
    age_years: number | null;
    gender: string;
    masked_phone: string;
    masked_email: string;
    branch_name: string;
    branch_code: string;
    status: string;
    is_pediatric: boolean;
    latest_visit_id?: number | null;
    assigned_doctor_id?: number | null;
    assigned_doctor_name?: string | null;
    assigned_at?: string | null;
    visits_count?: number;
    last_visit_at?: string | null;
    created_at: string | null;
}

export interface EligibleDoctorOption {
    id: number;
    name: string;
    full_name: string;
    specialization: string;
    license_number?: string | null;
}

export interface DirectoryTabCounts {
    all: number;
    assigned: number;
    unassigned: number;
    my_patients: number;
}

export interface PaginationLink {
    url: string | null;
    label: string;
    active: boolean;
}

export interface PaginatedResponse<T> {
    data: T[];
    current_page: number;
    first_page_url: string;
    from: number | null;
    last_page: number;
    last_page_url: string;
    links: PaginationLink[];
    next_page_url: string | null;
    path: string;
    per_page: number;
    prev_page_url: string | null;
    to: number | null;
    total: number;
}

export interface PatientProfileBranch {
    id: number;
    name: string;
    slug: string;
    assignment_type: string;
    assigned_at: string | null;
}

export interface PatientProfileAppointment {
    id: number;
    appointment_day: string;
    scheduled_start_at?: string | null;
    scheduled_end_at?: string | null;
    duration_minutes?: number | null;
    time_label: string;
    scheduling_type: string;
    status: string;
    dentist_user_id?: number | null;
    dentist_name: string;
    branch_id?: number | null;
    branch_name: string;
    purpose?: string | null;
    notes?: string | null;
    revision?: number;
}

export interface PatientProfileEncounter {
    id: number;
    visit_date: string;
    visit_type: string;
    status: string;
    chief_complaint: string | null;
    clinical_summary: string | null;
    dentist_name: string;
    total_billed: number;
    total_paid: number;
    balance_due: number;
    workspace_url: string;
    clinical_note?: {
        is_locked?: boolean;
        locked_at?: string | null;
        version?: number;
        subjective?: string;
        objective?: string;
        assessment?: string;
        plan?: string;
    } | null;
    attachments?: PatientProfileDocumentRow[];
}

export interface PatientProfileToothSummary {
    id: number;
    tooth_number: number;
    surface: string;
    condition: string;
    severity: string;
    notes: string | null;
    recorded_at: string | null;
}

export interface PatientProfileIndexCardRow {
    id: number;
    visit_id: number | null;
    ledger_date: string;
    tooth_number: string;
    finding: string;
    fee: number;
    discount_amount: number;
    net_fee: number;
    paid_amount: number;
    balance: number;
    status?: string;
    doctor_name: string;
    provenance: string;
}

export interface PatientProfileBillingRow {
    id: number;
    invoice_number: string;
    visit_id: number | null;
    invoice_status: string;
    payment_status: string;
    subtotal: number;
    discount_amount: number;
    total_amount: number;
    amount_paid: number;
    balance_due: number;
    issued_at: string;
    invoice_url: string;
}

export interface PatientProfilePackagePayment {
    id: number;
    amount_paid: number;
    payment_date: string | null;
    remarks: string;
    payment_method: string;
    status: string;
    previous_balance: number;
    new_balance: number;
    recorded_by_name: string;
}

export interface PatientProfilePackageRecord {
    id: number;
    package_id: number;
    package_name: string;
    payment_type: string;
    contract_amount: number;
    discount_percent: number;
    discount_amount: number;
    total_payable: number;
    amount_paid: number;
    remaining_balance: number;
    status: string;
    enrolled_at: string | null;
    enrolled_by_name: string;
    notes: string | null;
    payments: PatientProfilePackagePayment[];
}

export interface ClinicPackageOption {
    id: number;
    package_name: string;
    payment_type: string;
    discount_percent: number;
    contract_amount: number;
}

export interface PatientProfileDocumentRow {
    id: number;
    visit_id: number;
    visit_date: string;
    attachment_type: string;
    caption: string | null;
    description: string | null;
    file_name: string;
    file_size: number;
    mime_type: string;
    uploader_name: string;
    uploaded_at: string | null;
    view_url: string;
}

export interface PatientActivityTimelineEvent {
    id: string;
    category: string;
    filter_group?: string;
    title: string;
    description: string;
    actor_name: string;
    occurred_at: string | null;
}

export interface MasterActivityFeedEvent {
    id: string;
    type: 'services' | 'transfers' | 'visits';
    category: string;
    patient_id: number;
    patient_name: string;
    chart_number: string;
    title: string;
    description: string;
    actor_name: string;
    occurred_at: string | null;
}

export interface PatientProfileRecord {
    id: number;
    chart_number: string;
    first_name: string;
    middle_name: string | null;
    last_name: string;
    suffix: string | null;
    full_name_formatted: string;
    date_of_birth: string;
    birth_year?: number | null;
    age_years: number | null;
    estimated_age?: number | null;
    gender: string;
    occupation?: string | null;
    phone: string;
    email: string | null;
    address: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
    intake_source: string;
    status: string;
    is_pediatric: boolean;
    created_at: string | null;
    updated_at: string | null;
    primary_branch: {
        id: number;
        name: string;
        slug: string;
    } | null;
    branches: PatientProfileBranch[];
    assigned_doctor?: {
        id: number;
        name: string;
        email?: string | null;
        assigned_at: string | null;
        transfer_type?: string;
    } | null;
    visit_count?: number;
    last_visit_at?: string | null;
    latest_visit_id?: number | null;
    has_open_visit?: boolean;
    active_visit_id?: number | null;
    chair_state?: 'in_chair' | 'waiting' | 'not_in_chair';
    today_queue_ticket?: {
        id: number;
        queue_code: string;
        status: string;
    } | null;
    appointments?: PatientProfileAppointment[];
    encounters?: PatientProfileEncounter[];
    odontogram_summary?: PatientProfileToothSummary[];
    index_card?: PatientProfileIndexCardRow[];
    treatment_plan_items?: Array<{
        id: number;
        planned_date: string | null;
        completed_date: string | null;
        procedure_name: string;
        finding: string | null;
        tooth_number: string | null;
        raw_tooth_token?: string | null;
        fee: number;
        discount_percent: number;
        discount_amount: number;
        net_amount: number;
        paid_amount: number;
        balance: number;
        status: string;
        raw_legacy_status?: string | null;
        visit_id_completed: number | null;
        linked_ledger_id: number | null;
        doctor_name: string | null;
        notes: string | null;
    }>;
    treatment_plan_totals?: {
        total_items: number;
        pending_count: number;
        scheduled_count: number;
        completed_count: number;
        cancelled_count: number;
        archived_count: number;
        active_estimate: number;
        completed_value: number;
    };
    financial_status?: string;
    ledger_edit_logs?: any[];
    edit_logs?: any[];
    index_card_totals?: {
        fee: number;
        discount: number;
        net: number;
        paid: number;
        balance: number;
    };
    billing?: PatientProfileBillingRow[];
    billing_totals?: {
        subtotal: number;
        discount: number;
        total: number;
        paid: number;
        balance_due: number;
    };
    active_package?: PatientProfilePackageRecord | null;
    package_history?: PatientProfilePackageRecord[];
    available_packages?: ClinicPackageOption[];
    documents?: PatientProfileDocumentRow[];
    treatment_balance_due?: number;
    billing_balance_due?: number;
    package_remaining_balance?: number;
    total_outstanding?: number;
    ledger_balance?: number;
    subscription_balance?: number;
    balance_breakdown?: 'both' | 'ledger_only' | 'subscription_only' | 'none';
    balance_breakdown_label?: string;
    allergies_summary: string | null;
    medical_alerts_summary: string | null;
    medical_alerts_updated_at?: string | null;
    medical_alerts_updated_by_name?: string | null;
    latest_clinical_note?: {
        id: number;
        visit_id: number | null;
        is_locked: boolean;
        locked_at: string | null;
        version: number;
        subjective: string;
        objective: string;
        assessment: string;
        plan: string;
    } | null;
}


