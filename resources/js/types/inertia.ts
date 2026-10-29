export interface AuthenticatedUser {
    id: number;
    name: string;
    email: string;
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

