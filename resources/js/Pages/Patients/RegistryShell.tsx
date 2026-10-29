import React, { useMemo, useState } from 'react';
import { Head, useForm, usePage } from '@inertiajs/react';
import type {
    PatientRegistryPermissions,
    SharedInertiaProps,
    SyntheticPatientRecord,
} from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { Button } from '@/Components/ui/Button';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { SearchInput } from '@/Components/ui/SearchInput';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Drawer } from '@/Components/ui/Drawer';
import { AlertBanner } from '@/Components/ui/StateFeedback';

export interface RegistryShellPageProps extends SharedInertiaProps {
    shellMetadata: {
        phase: string;
        targetTicket: string;
        isSyntheticShell: boolean;
        persistenceEnabled: boolean;
        notice: string;
    };
    permissions: PatientRegistryPermissions;
}

/**
 * Synthetic Demonstration Dataset for Patient Registry Display.
 * Marked with SYNTH-2026-* chart numbers so it can never be mistaken for live clinical records.
 */
export const SYNTHETIC_PATIENTS: SyntheticPatientRecord[] = [
    {
        id: 'synth-pt-101',
        chartNumber: 'SYNTH-2026-000101',
        firstName: 'Elena',
        middleName: 'Mercado',
        lastName: 'Santos-Dela Cruz',
        fullNameFormatted: 'SANTOS-DELA CRUZ, Elena M. [SYNTHETIC]',
        dateOfBirth: '1989-04-14',
        ageYears: 37,
        sexAtBirth: 'female',
        maskedMobile: '+63 917 *** **42',
        maskedEmail: 'e***@synthetic-demo.local',
        branchCode: 'MNL-MAIN',
        branchName: 'Makati Flagship Branch',
        status: 'active',
        isPediatric: false,
        lastVisitDate: '2026-10-12',
        allergiesSummary: 'Penicillin (hives), Latex sensitivity (synthetic demo)',
        medicalAlertsSummary: 'Controlled hypertension — verify BP prior to local anesthesia with epinephrine.',
    },
    {
        id: 'synth-pt-102',
        chartNumber: 'SYNTH-2026-000102',
        firstName: 'Lucas',
        middleName: 'Reyes',
        lastName: 'Villanueva',
        suffix: 'Jr.',
        fullNameFormatted: 'VILLANUEVA, Lucas R., Jr. [SYNTHETIC]',
        dateOfBirth: '2017-09-22',
        ageYears: 9,
        sexAtBirth: 'male',
        maskedMobile: '+63 918 *** **88',
        maskedEmail: 'guardian.v***@synthetic-demo.local',
        branchCode: 'MNL-MAIN',
        branchName: 'Makati Flagship Branch',
        status: 'active',
        isPediatric: true,
        guardianSummary: 'Maria R. Villanueva (Mother · Legal Guardian)',
        lastVisitDate: '2026-10-20',
        allergiesSummary: 'No known drug allergies (NKDA)',
        medicalAlertsSummary: 'Pediatric asthma — carries salbutamol inhaler.',
    },
    {
        id: 'synth-pt-103',
        chartNumber: 'SYNTH-2026-000103',
        firstName: 'Rafael',
        lastName: 'Mendoza',
        fullNameFormatted: 'MENDOZA, Rafael [SYNTHETIC]',
        dateOfBirth: '1974-12-03',
        ageYears: 51,
        sexAtBirth: 'male',
        maskedMobile: '+63 920 *** **19',
        maskedEmail: 'r.m***@synthetic-demo.local',
        branchCode: 'BGC-02',
        branchName: 'BGC Bonifacio Clinic',
        status: 'active',
        isPediatric: false,
        lastVisitDate: '2026-09-18',
        allergiesSummary: 'Aspirin / NSAIDs',
        medicalAlertsSummary: 'Type 2 Diabetes Mellitus (HbA1c 6.8%). Morning appointments preferred.',
    },
];

type ViewMode = 'normal' | 'loading' | 'empty' | 'error';
type ProfileTab = 'overview' | 'appointments' | 'clinical' | 'billing';

export default function RegistryShell({
    auth,
    tenant,
    branch,
    navigation,
    shellMetadata,
    permissions,
    flash: directFlash,
}: RegistryShellPageProps) {
    const page = usePage<RegistryShellPageProps>();
    const flash = directFlash ?? page?.props?.flash;

    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState<ViewMode>('normal');
    const [selectedPatient, setSelectedPatient] = useState<SyntheticPatientRecord | null>(null);
    const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>('overview');
    const [registrationDrawerOpen, setRegistrationDrawerOpen] = useState(false);

    // Real Patient Registration Form via Inertia v2
    const {
        data: formData,
        setData: setFormData,
        post: postRegistration,
        processing: isSubmitting,
        errors: formErrors,
        reset: resetForm,
        clearErrors,
    } = useForm({
        first_name: '',
        middle_name: '',
        last_name: '',
        suffix: '',
        dob: '',
        gender: 'female' as 'male' | 'female' | 'other' | 'prefer_not_to_say',
        phone: '',
        email: '',
        address: '',
        emergency_contact_name: '',
        emergency_contact_phone: '',
        intake_source: 'walk_in' as 'walk_in' | 'referral' | 'online_booking' | 'repeat' | 'other',
    });

    const isReadOnly = navigation?.is_read_only ?? false;
    const canCreatePatient = permissions.canCreatePatient && !isReadOnly;

    const filteredPatients = useMemo(() => {
        if (viewMode === 'empty') {
            return [];
        }
        const q = searchQuery.trim().toLowerCase();
        if (!q) {
            return SYNTHETIC_PATIENTS;
        }
        return SYNTHETIC_PATIENTS.filter(
            (pt) =>
                pt.fullNameFormatted.toLowerCase().includes(q) ||
                pt.chartNumber.toLowerCase().includes(q) ||
                pt.maskedMobile.toLowerCase().includes(q)
        );
    }, [searchQuery, viewMode]);

    const columns: DataTableColumn<SyntheticPatientRecord>[] = [
        {
            key: 'chartNumber',
            header: 'Chart No.',
            render: (pt) => (
                <span className="font-mono text-xs font-semibold text-teal-800">
                    {pt.chartNumber}
                </span>
            ),
        },
        {
            key: 'fullNameFormatted',
            header: 'Patient Full Name',
            render: (pt) => (
                <div>
                    <span className="font-semibold text-slate-900">{pt.fullNameFormatted}</span>
                    {pt.isPediatric && (
                        <span className="ml-2 inline-flex items-center rounded-sm bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                            Pediatric
                        </span>
                    )}
                </div>
            ),
        },
        {
            key: 'dateOfBirth',
            header: 'DOB / Age',
            render: (pt) => (
                <span className="text-slate-600">
                    {pt.dateOfBirth} ({pt.ageYears}y)
                </span>
            ),
        },
        {
            key: 'sexAtBirth',
            header: 'Sex',
            render: (pt) => (
                <span className="capitalize text-slate-700">{pt.sexAtBirth}</span>
            ),
        },
        {
            key: 'maskedMobile',
            header: 'Contact Mobile (Masked)',
            render: (pt) => (
                <span className="font-mono text-xs text-slate-600">{pt.maskedMobile}</span>
            ),
        },
        {
            key: 'branchCode',
            header: 'Home Branch',
            render: (pt) => (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {pt.branchCode}
                </span>
            ),
        },
        {
            key: 'actions',
            header: 'Action',
            render: (pt) => (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPatient(pt);
                        setActiveProfileTab('overview');
                    }}
                >
                    Open Drawer
                </Button>
            ),
        },
    ];

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        postRegistration('/app/patients', {
            preserveScroll: true,
            onSuccess: () => {
                resetForm();
                setRegistrationDrawerOpen(false);
            },
        });
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            navigation={navigation}
            activeSection="patients"
        >
            <Head title="Patient Registry & Registration (S1-06.1)" />

            <PageHeader
                eyebrow={`${shellMetadata.phase} · Primary Branch: ${branch?.name ?? 'Clinic Branch'}`}
                title="Patient Registry"
                subtitle="Authorized front-desk patient intake with AES-256-GCM envelope encryption, atomic chart number generation, and primary branch assignment."
                badge={
                    <span
                        data-testid="synthetic-shell-badge"
                        className={[
                            'inline-flex items-center rounded-full px-3 py-0.5 text-xs font-bold border',
                            shellMetadata.persistenceEnabled
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : 'bg-amber-100 text-amber-900 border-amber-300',
                        ].join(' ')}
                    >
                        {shellMetadata.persistenceEnabled
                            ? 'REAL PERSISTENCE ACTIVE — S1-06.1'
                            : 'SYNTHETIC UI SHELL — NON-PERSISTENT'}
                    </span>
                }
                actions={
                    <Button
                        variant="primary"
                        disabled={!canCreatePatient}
                        onClick={() => {
                            clearErrors();
                            setRegistrationDrawerOpen(true);
                        }}
                        data-testid="add-patient-button"
                    >
                        + Register New Patient
                    </Button>
                }
            />

            <div className="space-y-5 p-4 sm:p-6 lg:p-8">
                {/* Real Registration Success Confirmation Banner */}
                {flash?.registeredPatient && (
                    <div
                        role="alert"
                        data-testid="patient-registration-success-banner"
                        className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-emerald-950 shadow-sm space-y-2"
                    >
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white font-bold text-xs">
                                    ✓
                                </span>
                                <p className="font-bold text-sm text-emerald-900">
                                    Patient Registered Successfully
                                </p>
                            </div>
                            <span
                                data-testid="registered-chart-number"
                                className="rounded-md bg-emerald-200/80 px-2.5 py-1 font-mono text-xs font-bold text-emerald-950"
                            >
                                {flash.registeredPatient.chart_number}
                            </span>
                        </div>
                        <p className="text-xs text-emerald-800">
                            Patient <strong>{flash.registeredPatient.display_name}</strong> has been allocated atomic chart number{' '}
                            <strong className="font-mono">{flash.registeredPatient.chart_number}</strong> with primary branch assignment to{' '}
                            <strong>{branch?.name ?? 'Current Branch'}</strong>. Encrypted record and security audit logged.
                        </p>
                    </div>
                )}

                {/* Explicit Persistence & Phase Notice */}
                <AlertBanner
                    tone="notice"
                    title="DENTRA V2 Patient Registry Operations"
                >
                    {shellMetadata.notice} New patient intake posts to <code className="font-mono text-xs">POST /app/patients</code> with atomic chart number sequencing, AES-256-GCM encryption, and fail-closed tenant capability validation.
                </AlertBanner>

                {/* Search Bar & Interactive UI State Switcher */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
                    <div className="w-full lg:max-w-md">
                        <SearchInput
                            id="patient-registry-search"
                            label="Search patient directory"
                            value={searchQuery}
                            onChange={setSearchQuery}
                            placeholder="Search by chart no., last name, or mobile..."
                            helperText="Searches execute deterministic HMAC-SHA256 blind-index lookups."
                        />
                    </div>

                    <div
                        role="group"
                        aria-label="Preview UI States"
                        className="flex flex-wrap items-center gap-1.5"
                    >
                        <span className="mr-1 text-xs font-semibold text-slate-500">
                            UI State Preview:
                        </span>
                        {(['normal', 'loading', 'empty', 'error'] as ViewMode[]).map((mode) => (
                            <Button
                                key={mode}
                                variant={viewMode === mode ? 'secondary' : 'outline'}
                                size="sm"
                                onClick={() => setViewMode(mode)}
                                data-testid={`state-mode-${mode}`}
                            >
                                {mode.charAt(0).toUpperCase() + mode.slice(1)}
                            </Button>
                        ))}
                    </div>
                </div>

                {/* Patient Registry Table / State Shell */}
                <DataTable
                    caption="Patient Registry Directory"
                    columns={columns}
                    data={filteredPatients}
                    getRowKey={(pt) => pt.id}
                    onRowClick={(pt) => {
                        setSelectedPatient(pt);
                        setActiveProfileTab('overview');
                    }}
                    isLoading={viewMode === 'loading'}
                    error={
                        viewMode === 'error'
                            ? {
                                  title: 'Unable to load Patient Registry records',
                                  message:
                                      'Simulated network timeout or tenant context mismatch while querying the encrypted patient directory.',
                                  code: 'ERR_REGISTRY_FETCH_TIMEOUT',
                                  onRetry: () => setViewMode('normal'),
                              }
                            : null
                    }
                    emptyState={{
                        title: 'No matching patient records found',
                        description: searchQuery
                            ? `No patient matched "${searchQuery}". Verify spelling or register a new patient chart.`
                            : 'This clinic branch currently has no matching patient charts in the current filter.',
                        actionLabel: '+ Register New Patient',
                        onAction: () => {
                            clearErrors();
                            setRegistrationDrawerOpen(true);
                        },
                        actionDisabled: !canCreatePatient,
                    }}
                    footerSummary={`Displaying ${filteredPatients.length} patient directory entries · Masked contact fields enforced for list views.`}
                />
            </div>

            {/* 1. Patient Registration Slide-Over Drawer (Real S1-06.1 Persistence) */}
            <Drawer
                isOpen={registrationDrawerOpen}
                onClose={() => setRegistrationDrawerOpen(false)}
                title={
                    shellMetadata.isSyntheticShell
                        ? 'Register New Patient (S1-06 UI Shell)'
                        : 'Register New Patient (S1-06.1)'
                }
                subtitle={`Primary Clinic Branch: ${branch?.name ?? 'Assigned Branch'} · Encrypted AES-256-GCM Storage`}
                widthClass="max-w-2xl"
                footer={
                    <div className="flex items-center justify-between gap-3 w-full">
                        <span className="text-xs text-slate-500 hidden sm:inline">
                            Atomic Chart Sequencing · Primary Branch Assignment
                        </span>
                        <div className="flex gap-2 ml-auto">
                            <Button
                                variant="outline"
                                onClick={() => setRegistrationDrawerOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="primary"
                                type="submit"
                                form="s106-patient-registration-form"
                                disabled={isSubmitting || !canCreatePatient}
                                data-testid="submit-patient-registration"
                            >
                                {isSubmitting ? 'Registering...' : 'Register Patient'}
                            </Button>
                        </div>
                    </div>
                }
            >
                <form
                    id="s106-patient-registration-form"
                    onSubmit={handleFormSubmit}
                    className="space-y-5"
                >
                    {/* Duplicate Warning / Conflict Presentation */}
                    {shellMetadata.isSyntheticShell && (
                        <div
                            role="alert"
                            data-testid="duplicate-warning-banner"
                            className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950 space-y-3"
                        >
                            <div className="flex items-center justify-between">
                                <p className="text-sm font-bold">
                                    Potential Duplicate Patient Detected
                                </p>
                                <code className="rounded bg-amber-200/80 px-2 py-0.5 font-mono text-xs font-semibold text-amber-900">
                                    POTENTIAL_DUPLICATE_PATIENT
                                </code>
                            </div>
                            <p className="text-xs text-amber-900">
                                Deterministic blind-index lookup found an existing chart matching demographic index.
                            </p>
                        </div>
                    )}

                    {formErrors.email && (
                        <div
                            role="alert"
                            data-testid="duplicate-warning-banner"
                            className="rounded-xl border-2 border-rose-400 bg-rose-50 p-4 text-rose-950 space-y-2"
                        >
                            <div className="flex items-center justify-between">
                                <p className="text-sm font-bold">
                                    Registration Conflict Detected
                                </p>
                                <code className="rounded bg-rose-200/80 px-2 py-0.5 font-mono text-xs font-semibold text-rose-900">
                                    DUPLICATE_PATIENT_EMAIL
                                </code>
                            </div>
                            <p className="text-xs text-rose-900">
                                {formErrors.email}
                            </p>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <InputField
                            id="reg-first-name"
                            label="First Name"
                            value={formData.first_name}
                            onChange={(e) => setFormData('first_name', e.target.value)}
                            error={formErrors.first_name}
                            required
                        />
                        <InputField
                            id="reg-middle-name"
                            label="Middle Name"
                            value={formData.middle_name}
                            onChange={(e) => setFormData('middle_name', e.target.value)}
                            error={formErrors.middle_name}
                            placeholder="Optional"
                        />
                        <InputField
                            id="reg-last-name"
                            label="Last Name / Surname"
                            value={formData.last_name}
                            onChange={(e) => setFormData('last_name', e.target.value)}
                            error={formErrors.last_name}
                            required
                        />
                        <InputField
                            id="reg-suffix"
                            label="Suffix"
                            value={formData.suffix}
                            onChange={(e) => setFormData('suffix', e.target.value)}
                            error={formErrors.suffix}
                            placeholder="e.g., Jr., III (Optional)"
                        />
                        <InputField
                            id="reg-dob"
                            label="Date of Birth"
                            type="date"
                            max={new Date().toISOString().split('T')[0]}
                            value={formData.dob}
                            onChange={(e) => setFormData('dob', e.target.value)}
                            error={formErrors.dob}
                            required
                        />
                        <SelectField
                            id="reg-sex"
                            label="Sex / Gender at Birth"
                            value={formData.gender}
                            onChange={(e) =>
                                setFormData(
                                    'gender',
                                    e.target.value as
                                        | 'male'
                                        | 'female'
                                        | 'other'
                                        | 'prefer_not_to_say'
                                )
                            }
                            options={[
                                { value: 'female', label: 'Female' },
                                { value: 'male', label: 'Male' },
                                { value: 'other', label: 'Other' },
                                { value: 'prefer_not_to_say', label: 'Prefer not to say' },
                            ]}
                            error={formErrors.gender}
                            required
                        />
                        <InputField
                            id="reg-mobile"
                            label="Primary Mobile Phone"
                            type="tel"
                            value={formData.phone}
                            onChange={(e) => setFormData('phone', e.target.value)}
                            hint="Philippine mobile (09XXXXXXXXX) or E.164 (+639XXXXXXXXX)."
                            error={formErrors.phone}
                            required
                        />
                        <InputField
                            id="reg-email"
                            label="Email Address"
                            type="email"
                            value={formData.email}
                            onChange={(e) => setFormData('email', e.target.value)}
                            hint="Optional. Encrypted via AES-256-GCM envelope."
                            error={formErrors.email}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <SelectField
                            id="reg-intake-source"
                            label="Intake Source"
                            value={formData.intake_source}
                            onChange={(e) =>
                                setFormData(
                                    'intake_source',
                                    e.target.value as
                                        | 'walk_in'
                                        | 'referral'
                                        | 'online_booking'
                                        | 'repeat'
                                        | 'other'
                                )
                            }
                            options={[
                                { value: 'walk_in', label: 'Walk-In' },
                                { value: 'referral', label: 'Referral' },
                                { value: 'online_booking', label: 'Online Booking' },
                                { value: 'repeat', label: 'Repeat' },
                                { value: 'other', label: 'Other' },
                            ]}
                            error={formErrors.intake_source}
                        />
                        <InputField
                            id="reg-address"
                            label="Residential Address"
                            value={formData.address}
                            onChange={(e) => setFormData('address', e.target.value)}
                            error={formErrors.address}
                            placeholder="Street, Barangay, City, Province"
                        />
                    </div>

                    <div className="border-t border-slate-200 pt-4 space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Emergency Contact (Optional)
                        </h3>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <InputField
                                id="reg-emergency-name"
                                label="Emergency Contact Name"
                                value={formData.emergency_contact_name}
                                onChange={(e) => setFormData('emergency_contact_name', e.target.value)}
                                error={formErrors.emergency_contact_name}
                                placeholder="Contact person full name"
                            />
                            <InputField
                                id="reg-emergency-phone"
                                label="Emergency Contact Phone"
                                type="tel"
                                value={formData.emergency_contact_phone}
                                onChange={(e) => setFormData('emergency_contact_phone', e.target.value)}
                                error={formErrors.emergency_contact_phone}
                                placeholder="09XXXXXXXXX or +63..."
                            />
                        </div>
                    </div>

                    {/* Clinical Governance Section — Explicitly Locked for Reception Intake */}
                    <div className="border-t border-slate-200 pt-4 space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                RA 10173 Clinical Medical History & Allergy Intake
                            </h3>
                            <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                                Clinical Governance Policy Locked
                            </span>
                        </div>
                        <AlertBanner tone="notice" title="Reception Intake Policy Notice">
                            Allergy, systemic condition, and medical-alert documentation is restricted to licensed clinical staff during examination and cannot be recorded at front-desk reception intake.
                        </AlertBanner>
                    </div>
                </form>
            </Drawer>

            {/* 2. Patient Profile Quick-View Slide-Over Drawer */}
            <Drawer
                isOpen={selectedPatient !== null}
                onClose={() => setSelectedPatient(null)}
                title={selectedPatient?.fullNameFormatted ?? 'Patient Profile'}
                subtitle={
                    selectedPatient
                        ? `Chart ${selectedPatient.chartNumber} · ${selectedPatient.branchName}`
                        : undefined
                }
                widthClass="max-w-2xl"
                footer={
                    <div className="flex justify-between items-center w-full">
                        <span className="text-xs text-slate-500">
                            Patient Profile Details · Encrypted Storage
                        </span>
                        <Button variant="outline" onClick={() => setSelectedPatient(null)}>
                            Close Profile
                        </Button>
                    </div>
                }
            >
                {selectedPatient && (
                    <div className="space-y-5">
                        {/* RA 10173 SPI Medical Alert Banner (Gated by clinical_records.read_limited) */}
                        {permissions.canViewMedicalAlerts ? (
                            <div
                                role="alert"
                                data-testid="spi-medical-alert-banner"
                                className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-950 space-y-1.5"
                            >
                                <div className="flex items-center justify-between">
                                    <p className="text-xs font-bold uppercase tracking-wider text-rose-800">
                                        Chairside Medical & Allergy Alert (RA 10173 SPI)
                                    </p>
                                    <span className="rounded bg-rose-200 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-900">
                                        clinical_records.read_limited
                                    </span>
                                </div>
                                <p className="text-sm font-semibold">
                                    Allergies: {selectedPatient.allergiesSummary}
                                </p>
                                <p className="text-xs text-rose-900">
                                    Medical Alert: {selectedPatient.medicalAlertsSummary}
                                </p>
                            </div>
                        ) : (
                            <AlertBanner
                                tone="info"
                                title="Clinical Medical Alerts Redacted"
                            >
                                Your current role does not hold{' '}
                                <code className="font-mono text-xs">clinical_records.read_limited</code>.
                                Chairside SPI alerts are hidden per server policy.
                            </AlertBanner>
                        )}

                        {/* Profile Module Tabs */}
                        <div
                            role="tablist"
                            aria-label="Patient Profile Sections"
                            className="flex border-b border-slate-200 gap-2"
                        >
                            {(
                                [
                                    { id: 'overview', label: 'Demographics (S1-06)' },
                                    { id: 'appointments', label: 'Appointments (S1-07)' },
                                    { id: 'clinical', label: 'Clinical Chart (S1-08)' },
                                    { id: 'billing', label: 'Billing (S1-09)' },
                                ] as { id: ProfileTab; label: string }[]
                            ).map((tab) => (
                                <button
                                    key={tab.id}
                                    role="tab"
                                    type="button"
                                    aria-selected={activeProfileTab === tab.id}
                                    onClick={() => setActiveProfileTab(tab.id)}
                                    className={[
                                        'border-b-2 px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none',
                                        activeProfileTab === tab.id
                                            ? 'border-teal-700 text-teal-800'
                                            : 'border-transparent text-slate-500 hover:text-slate-800',
                                    ].join(' ')}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {activeProfileTab === 'overview' ? (
                            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                                <div className="rounded-lg border border-slate-200 p-3">
                                    <dt className="text-slate-500">Immutable Chart Number</dt>
                                    <dd className="mt-1 font-mono font-semibold text-slate-900">
                                        {selectedPatient.chartNumber}
                                    </dd>
                                </div>
                                <div className="rounded-lg border border-slate-200 p-3">
                                    <dt className="text-slate-500">Date of Birth / Age</dt>
                                    <dd className="mt-1 font-semibold text-slate-900">
                                        {selectedPatient.dateOfBirth} ({selectedPatient.ageYears} years)
                                    </dd>
                                </div>
                                <div className="rounded-lg border border-slate-200 p-3">
                                    <dt className="text-slate-500">Masked Mobile / Email</dt>
                                    <dd className="mt-1 font-mono text-slate-900">
                                        {selectedPatient.maskedMobile} · {selectedPatient.maskedEmail}
                                    </dd>
                                </div>
                                <div className="rounded-lg border border-slate-200 p-3">
                                    <dt className="text-slate-500">Assigned Home Branch</dt>
                                    <dd className="mt-1 font-semibold text-slate-900">
                                        {selectedPatient.branchName} ({selectedPatient.branchCode})
                                    </dd>
                                </div>
                                {selectedPatient.guardianSummary && (
                                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 sm:col-span-2">
                                        <dt className="text-amber-800 font-semibold">
                                            Guardian / Dependent Relationship
                                        </dt>
                                        <dd className="mt-1 text-amber-950">
                                            {selectedPatient.guardianSummary}
                                        </dd>
                                    </div>
                                )}
                            </dl>
                        ) : (
                            <AlertBanner
                                tone="notice"
                                title={`Scheduled for Subsequent Sprint (${activeProfileTab.toUpperCase()})`}
                            >
                                This tab slot is reserved in the Patient Profile Drawer for
                                integration in S1-07 (Appointments & Queue), S1-08 (Clinical
                                Records & Odontogram), and S1-09 (Billing & Ledger).
                            </AlertBanner>
                        )}
                    </div>
                )}
            </Drawer>
        </AppShellLayout>
    );
}
