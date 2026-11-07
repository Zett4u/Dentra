export interface AuthenticatedUser {
    id: number;
    name: string;
    email: string;
    role?: string;
    first_name?: string;
    last_name?: string;
}

export interface TenantSharedContext {
    id: number;
    slug: string;
    name: string;
    status: string;
    role: string;
    timezone: string;
    currency: string;
    available_tenants?: Array<{ id: number; name: string; slug: string; role: string }>;
}

export interface BranchSharedContext {
    id: number;
    name: string;
    status: string;
    role: string;
    is_org_admin_bypass: boolean;
    available_branches?: Array<{ id: number; name: string; slug: string }>;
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

export interface EffectiveAccessProjection {
    subscription_state: string;
    plan_code: string;
    entitlements: string[];
    role: string;
    branch_role: string;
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
        followup_view: boolean;
        followup_manage: boolean;
        followup_send: boolean;
        packages_view: boolean;
        packages_manage: boolean;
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
        billing: boolean;
        admin: boolean;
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
    created_at: string | null;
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
    time_label: string;
    scheduling_type: string;
    status: string;
    dentist_name: string;
    branch_name: string;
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

export interface PatientProfileRecord {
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
    latest_visit_id?: number | null;
    appointments?: PatientProfileAppointment[];
    encounters?: PatientProfileEncounter[];
    odontogram_summary?: PatientProfileToothSummary[];
    index_card?: PatientProfileIndexCardRow[];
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
    allergies_summary: string | null;
    medical_alerts_summary: string | null;
}


