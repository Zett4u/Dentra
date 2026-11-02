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
}

export interface BranchSharedContext {
    id: number;
    name: string;
    status: string;
    role: string;
    is_org_admin_bypass: boolean;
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

export interface NavigationModel {
    banner: NavigationBanner | null;
    is_read_only: boolean;
    subscription_state: string;
    items: NavigationItem[];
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
    allergies_summary: string | null;
    medical_alerts_summary: string | null;
}


