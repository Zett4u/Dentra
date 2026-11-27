/**
 * Centralized human-readable display labels for DENTRA V2 internal roles,
 * staff categories, and permission/capability slugs.
 *
 * Keeps raw internal identifiers (`org_owner`, `clinic_owner`, `super_admin`,
 * `dental_assistant`, `patients.view`, etc.) out of user-facing UI.
 */

const ACRONYMS = new Set(['SMS', 'POS', 'PRC', 'ID', 'API', 'PHI', 'DCC', 'SSE', 'URL']);

const STAFF_CATEGORY_LABELS: Record<string, string> = {
    clinic_owner: 'Owner',
    org_owner: 'Owner',
    dental_assistant: 'Dental Assistant',
    receptionist: 'Reception',
    reception: 'Reception',
    front_desk: 'Reception',
    dentist: 'Dentist',
    doctor: 'Dentist',
    clinic_manager: 'Clinic Manager',
    administrative_staff: 'Admin Staff',
    admin_staff: 'Admin Staff',
    branch_admin: 'Branch Admin',
};

const ROLE_LABELS: Record<string, string> = {
    org_owner: 'Owner',
    clinic_owner: 'Owner',
    owner: 'Owner',
    admin: 'Clinic Admin',
    clinic_admin: 'Clinic Admin',
    branch_admin: 'Branch Admin',
    doctor: 'Dentist',
    dentist: 'Dentist',
    staff: 'Reception',
    reception: 'Reception',
    receptionist: 'Reception',
    front_desk: 'Reception',
    dental_assistant: 'Dental Assistant',
    clinic_manager: 'Clinic Manager',
    administrative_staff: 'Admin Staff',
    user: 'User',
    system: 'Platform Admin',
    super_admin: 'Platform Admin',
    platform_super_admin: 'Platform Admin',
    platform_operator: 'Platform Admin',
    platform_admin: 'Platform Admin',
    patient: 'Patient',
};

const CAPABILITY_LABELS: Record<string, string> = {
    view_own_profile: 'Own Profile',
    'patients.view': 'Patient Directory',
    'patients.list': 'Patient Directory',
    'patients.create': 'Register Patients',
    'patients.edit': 'Edit Patients',
    'patients.archive': 'Archive Patients',
    'patients.restore': 'Restore Patients',
    'patients.link_user': 'Link Patient Accounts',
    'patients.unlink_user': 'Unlink Patient Accounts',
    'households.view': 'Household Records',
    'households.manage': 'Manage Households',
    'portal_delegations.grant': 'Grant Portal Access',
    'portal_delegations.revoke': 'Revoke Portal Access',
    'appointments.view': 'Appointments',
    'appointments.view_own': 'My Appointments',
    'appointments.create': 'Book Appointments',
    'appointments.create_portal': 'Portal Booking',
    'appointments.reschedule': 'Reschedule Appointments',
    'appointments.manage_status': 'Manage Visits',
    'appointments.cancel': 'Cancel Appointments',
    'queue.view': 'Queue View',
    'queue.manage': 'Queue Control',
    'visits.open': 'Start Visits',
    'visits.complete': 'Complete Visits',
    'clinical_records.read': 'Clinical Charts',
    'clinical_records.write': 'Clinical Notes',
    'clinical_records.read_limited': 'Limited Clinical View',
    'clinical_records.read_own': 'My Clinical Records',
    'clinical_notes.read': 'Clinical Notes',
    'clinical_notes.write': 'Write Clinical Notes',
    'odontogram.read': 'Dental Charting',
    'odontogram.write': 'Edit Dental Chart',
    'xrays.view': 'View X-Rays',
    'xrays.upload': 'Upload X-Rays',
    'treatment_plans.create': 'Treatment Plans',
    'treatment_plans.approve': 'Approve Treatment Plans',
    'billing.view': 'Billing & POS',
    'billing.view_own': 'My Billing',
    'billing.write': 'Create Invoices',
    'billing.manage': 'Manage Invoices',
    'billing.process_payment': 'Process Payments',
    'billing.void': 'Void Invoices',
    'billing.void_invoice': 'Void Invoices',
    'packages.view': 'Clinic Packages',
    'packages.manage': 'Manage Packages',
    'services.manage': 'Clinic Services',
    'settings.manage': 'Clinic Settings',
    'reports.view': 'Practice Reports',
    'users.manage': 'Team & Roles',
    'branches.manage': 'Branch Management',
    'audit.view': 'Audit Logs',
    'data.export': 'Data Export',
    'reminders.manage': 'Follow-up Reminders',
    'reminders.sms': 'SMS Reminders',
    'reminders.email': 'Email Reminders',
    'reminders.messenger': 'Messenger Reminders',
    'notifications.view': 'Notifications',
};

function normalizeKey(value?: string | null): string {
    if (!value) {
        return '';
    }
    return value
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
}

function toCleanTitleCase(raw: string): string {
    const tokens = raw
        .trim()
        .replace(/[._/-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .split(' ')
        .filter((token) => token.length > 0);

    if (tokens.length === 0) {
        return '';
    }

    return tokens
        .map((token) => {
            const upper = token.toUpperCase();
            if (ACRONYMS.has(upper)) {
                return upper;
            }
            const lower = token.toLowerCase();
            return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ');
}

/**
 * Formats an internal role and optional staff category into a clean,
 * human-readable display label. Never outputs raw `snake_case`.
 */
export function formatRoleLabel(role?: string | null, staffCategory?: string | null): string {
    const normalizedCategory = normalizeKey(staffCategory);
    if (normalizedCategory && STAFF_CATEGORY_LABELS[normalizedCategory]) {
        return STAFF_CATEGORY_LABELS[normalizedCategory];
    }

    const normalizedRole = normalizeKey(role);
    if (normalizedRole && ROLE_LABELS[normalizedRole]) {
        return ROLE_LABELS[normalizedRole];
    }

    const fallbackSource =
        (staffCategory && staffCategory.trim().length > 0 ? staffCategory : null) ??
        (role && role.trim().length > 0 ? role : null);

    if (!fallbackSource) {
        return 'User';
    }

    const humanized = toCleanTitleCase(fallbackSource);
    return humanized || 'User';
}

/**
 * Formats an internal permission/capability slug (e.g., `patients.view`,
 * `clinical_records.write`) into a clean, human-readable label.
 * Never leaks raw `snake_case` or `dot.slugs`.
 */
export function formatCapabilityLabel(slug: string): string {
    const trimmed = (slug ?? '').trim();
    if (!trimmed) {
        return 'Access';
    }

    const exact = CAPABILITY_LABELS[trimmed] ?? CAPABILITY_LABELS[trimmed.toLowerCase()];
    if (exact) {
        return exact;
    }

    const normalized = trimmed.toLowerCase().replace(/[\s-]+/g, '_');
    if (CAPABILITY_LABELS[normalized]) {
        return CAPABILITY_LABELS[normalized];
    }

    const humanized = toCleanTitleCase(trimmed);
    return humanized || 'Access';
}

export interface ClinicRoleChoice {
    value: string;
    label: string;
    role: 'org_owner' | 'admin' | 'branch_admin' | 'doctor' | 'staff';
    staffCategory: string;
    isAdminOnly?: boolean;
    isOwnerOnly?: boolean;
}

export const CLINIC_ROLE_CHOICES: ClinicRoleChoice[] = [
    { value: 'staff', label: 'Receptionist', role: 'staff', staffCategory: 'receptionist' },
    { value: 'doctor', label: 'Dentist', role: 'doctor', staffCategory: 'dentist' },
    { value: 'branch_admin', label: 'Branch Manager', role: 'branch_admin', staffCategory: 'clinic_manager', isAdminOnly: true },
    { value: 'admin', label: 'Clinic Administrator', role: 'admin', staffCategory: 'clinic_manager', isAdminOnly: true },
    { value: 'org_owner', label: 'Clinic Owner', role: 'org_owner', staffCategory: 'clinic_owner', isOwnerOnly: true },
];

export function resolveClinicRoleValue(role?: string | null, _staffCategory?: string | null): string {
    const r = (role ?? 'staff').trim().toLowerCase();
    if (r === 'doctor' || r === 'branch_admin' || r === 'admin' || r === 'org_owner') {
        return r;
    }
    return 'staff';
}

export function parseClinicRoleValue(value: string): ClinicRoleChoice {
    return CLINIC_ROLE_CHOICES.find((c) => c.value === value) ?? CLINIC_ROLE_CHOICES[0]!;
}
