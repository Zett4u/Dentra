import React, { useMemo, useState } from 'react';
import { Head } from '@inertiajs/react';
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
 * 100% Synthetic Demonstration Dataset for S1-05 UI Shell Verification.
 * Marked with SYNTH-2026-* chart numbers so it can never be mistaken for live clinical records.
 */
export const SYNTHETIC_PATIENTS: SyntheticPatientRecord[] = [
    {
        id: 'synth-pt-101',
        chartNumber: 'SYNTH-2026-000101',
        firstName: ' Elena ',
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
}: RegistryShellPageProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState<ViewMode>('normal');
    const [selectedPatient, setSelectedPatient] = useState<SyntheticPatientRecord | null>(null);
    const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>('overview');
    const [registrationDrawerOpen, setRegistrationDrawerOpen] = useState(false);

    // Registration Form Shell State (Non-Persistent UI Preview)
    const [firstName, setFirstName] = useState('Elena');
    const [middleName, setMiddleName] = useState('Mercado');
    const [lastName, setLastName] = useState('Santos-Dela Cruz');
    const [dateOfBirth, setDateOfBirth] = useState('1989-04-14');
    const [sexAtBirth, setSexAtBirth] = useState('female');
    const [mobileNumber, setMobileNumber] = useState('+639170000042');
    const [guardianName, setGuardianName] = useState('');
    const [allergiesInput, setAllergiesInput] = useState('');
    const [simulateDuplicateWarning, setSimulateDuplicateWarning] = useState(true);
    const [confirmDuplicateOverride, setConfirmDuplicateOverride] = useState(false);
    const [formPreviewFeedback, setFormPreviewFeedback] = useState<string | null>(null);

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
            key: 'patient',
            header: 'Patient Name (Synthetic)',
            render: (pt) => (
                <div>
                    <p className="font-semibold text-slate-900">{pt.fullNameFormatted}</p>
                    {pt.isPediatric && pt.guardianSummary && (
                        <p className="text-xs text-amber-800">
                            Pediatric · Guardian: {pt.guardianSummary}
                        </p>
                    )}
                </div>
            ),
        },
        {
            key: 'demographics',
            header: 'DOB / Age / Sex',
            render: (pt) => (
                <span className="text-xs text-slate-700">
                    {pt.dateOfBirth} ({pt.ageYears} yrs · {pt.sexAtBirth})
                </span>
            ),
        },
        {
            key: 'contact',
            header: 'Masked Contact (RA 10173)',
            render: (pt) => (
                <div className="font-mono text-xs text-slate-600">
                    <p>{pt.maskedMobile}</p>
                    <p className="text-[11px] text-slate-400">{pt.maskedEmail}</p>
                </div>
            ),
        },
        {
            key: 'branch',
            header: 'Assigned Branch',
            render: (pt) => (
                <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {pt.branchCode}
                </span>
            ),
        },
        {
            key: 'actions',
            header: 'Profile',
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

    const handlePreviewSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (simulateDuplicateWarning && !confirmDuplicateOverride) {
            setFormPreviewFeedback(
                'Duplicate safeguard active: please check "Confirm intentional registration despite duplicate match" to proceed in S1-06.'
            );
            return;
        }
        setFormPreviewFeedback(
            'S1-05 UI Shell Validation Passed: In S1-06.1 this form will submit to POST /api/v1/patients with PatientCryptoService encryption and ChartNumberService allocation.'
        );
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            navigation={navigation}
            activeSection="patients"
        >
            <Head title="Patient Registry UI Shell (S1-06 Readiness)" />

            <PageHeader
                eyebrow={`${shellMetadata.phase} UI Shell · Target: ${shellMetadata.targetTicket} Patient Registry`}
                title="Patient Registry"
                subtitle="Enterprise dental patient directory shell demonstrating blind-index search filters, masked RA 10173 contact columns, duplicate-warning workflow, and slide-over patient profile drawer."
                badge={
                    <span
                        data-testid="synthetic-shell-badge"
                        className="inline-flex items-center rounded-full bg-amber-100 px-3 py-0.5 text-xs font-bold text-amber-900 border border-amber-300"
                    >
                        SYNTHETIC UI SHELL — NON-PERSISTENT
                    </span>
                }
                actions={
                    <Button
                        variant="primary"
                        disabled={!canCreatePatient}
                        onClick={() => {
                            setFormPreviewFeedback(null);
                            setRegistrationDrawerOpen(true);
                        }}
                        data-testid="add-patient-button"
                    >
                        + Register New Patient
                    </Button>
                }
            />

            <div className="space-y-5 p-4 sm:p-6 lg:p-8">
                {/* Explicit Non-Persistence Banner */}
                <AlertBanner
                    tone="warning"
                    title="S1-05 Frontend Shell Notice (Synthetic Data Only)"
                >
                    {shellMetadata.notice} All records below use the{' '}
                    <code className="font-mono text-xs">SYNTH-2026-*</code> prefix. Server policy check{' '}
                    <code className="font-mono text-xs">patients.view</code> is enforced by{' '}
                    <code className="font-mono text-xs">FrontendFoundationController</code>.
                </AlertBanner>

                {/* Search Bar & Interactive UI State Switcher */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
                    <div className="w-full lg:max-w-md">
                        <SearchInput
                            id="patient-registry-search"
                            label="Search synthetic patient records"
                            value={searchQuery}
                            onChange={setSearchQuery}
                            placeholder="Search by chart no. (SYNTH-2026), last name, or mobile..."
                            helperText="In S1-06, searches execute deterministic HMAC-SHA256 blind-index lookups."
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
                    caption="Synthetic Patient Registry Directory"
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
                            ? `No synthetic patient matched "${searchQuery}". Verify spelling or register a new patient chart.`
                            : 'This clinic branch currently has no matching patient charts in the current filter.',
                        actionLabel: '+ Register New Patient',
                        onAction: () => setRegistrationDrawerOpen(true),
                        actionDisabled: !canCreatePatient,
                    }}
                    footerSummary={`Displaying ${filteredPatients.length} synthetic patient records · Masked contact fields enforced for list views.`}
                />
            </div>

            {/* 1. Patient Registration Slide-Over Drawer (with Duplicate-Warning Presentation) */}
            <Drawer
                isOpen={registrationDrawerOpen}
                onClose={() => setRegistrationDrawerOpen(false)}
                title="Register New Patient (S1-06 UI Shell)"
                subtitle="Demonstrates demographics layout, guardian fields, and POTENTIAL_DUPLICATE_PATIENT warning flow"
                widthClass="max-w-2xl"
                footer={
                    <div className="flex items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={simulateDuplicateWarning}
                                onChange={(e) => {
                                    setSimulateDuplicateWarning(e.target.checked);
                                    setConfirmDuplicateOverride(false);
                                }}
                                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                            />
                            <span>Simulate 409 Duplicate Match Banner</span>
                        </label>
                        <div className="flex gap-2">
                            <Button
                                variant="outline"
                                onClick={() => setRegistrationDrawerOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="primary"
                                type="submit"
                                form="s106-registration-shell-form"
                                disabled={!canCreatePatient}
                            >
                                Validate Registration Shell
                            </Button>
                        </div>
                    </div>
                }
            >
                <form
                    id="s106-registration-shell-form"
                    onSubmit={handlePreviewSubmit}
                    className="space-y-5"
                >
                    <AlertBanner tone="info" title="S1-05 Non-Persistent Registration Shell">
                        Submitting this form validates client-side layout and duplicate-warning controls
                        only. Production persistence and encryption are scheduled for S1-06.1.
                    </AlertBanner>

                    {/* Duplicate Warning Presentation (ADR-002 / S1-05 Section 4 Requirement) */}
                    {simulateDuplicateWarning && (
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
                                Deterministic blind-index lookup found an existing chart in{' '}
                                <strong>{tenant?.name ?? 'this tenant'}</strong> matching normalized{' '}
                                <code className="font-mono">last_name_bi</code> +{' '}
                                <code className="font-mono">date_of_birth</code>:
                            </p>
                            <div className="rounded-lg border border-amber-300 bg-white p-3 text-xs flex items-center justify-between">
                                <div>
                                    <p className="font-bold text-slate-900">
                                        SANTOS-DELA CRUZ, Elena M. [SYNTHETIC]
                                    </p>
                                    <p className="text-slate-600">
                                        Chart: <span className="font-mono">SYNTH-2026-000101</span> · DOB:
                                        1989-04-14 · Branch: MNL-MAIN
                                    </p>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        setRegistrationDrawerOpen(false);
                                        setSelectedPatient(SYNTHETIC_PATIENTS[0] ?? null);
                                    }}
                                >
                                    Open Existing Chart
                                </Button>
                            </div>
                            <label className="flex items-start gap-2.5 pt-1 text-xs font-medium text-amber-950 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={confirmDuplicateOverride}
                                    onChange={(e) => setConfirmDuplicateOverride(e.target.checked)}
                                    data-testid="confirm-duplicate-override-checkbox"
                                    className="mt-0.5 rounded border-amber-500 text-teal-700 focus:ring-teal-600"
                                />
                                <span>
                                    Confirm intentional registration despite duplicate match (sends{' '}
                                    <code className="font-mono">confirm_duplicate_override: true</code> in
                                    S1-06.1)
                                </span>
                            </label>
                        </div>
                    )}

                    {formPreviewFeedback && (
                        <AlertBanner tone="success" title="Shell Validation Result">
                            {formPreviewFeedback}
                        </AlertBanner>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <InputField
                            id="reg-first-name"
                            label="First Name"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            required
                        />
                        <InputField
                            id="reg-middle-name"
                            label="Middle Name"
                            value={middleName}
                            onChange={(e) => setMiddleName(e.target.value)}
                        />
                        <InputField
                            id="reg-last-name"
                            label="Last Name"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            required
                        />
                        <InputField
                            id="reg-dob"
                            label="Date of Birth"
                            type="date"
                            value={dateOfBirth}
                            onChange={(e) => setDateOfBirth(e.target.value)}
                            required
                        />
                        <SelectField
                            id="reg-sex"
                            label="Sex at Birth"
                            value={sexAtBirth}
                            onChange={(e) => setSexAtBirth(e.target.value)}
                            options={[
                                { value: 'female', label: 'Female' },
                                { value: 'male', label: 'Male' },
                                { value: 'intersex', label: 'Intersex' },
                                { value: 'prefer_not_to_say', label: 'Prefer not to say' },
                            ]}
                            required
                        />
                        <InputField
                            id="reg-mobile"
                            label="Mobile Number (E.164 Normalized)"
                            type="tel"
                            value={mobileNumber}
                            onChange={(e) => setMobileNumber(e.target.value)}
                            hint="Normalized via PhoneNormalizationService (+639XXXXXXXXX)."
                            required
                        />
                    </div>

                    <div className="border-t border-slate-200 pt-4 space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Pediatric / Dependent Guardian Link (Optional)
                        </h3>
                        <InputField
                            id="reg-guardian-name"
                            label="Legal Guardian Full Name"
                            value={guardianName}
                            onChange={(e) => setGuardianName(e.target.value)}
                            placeholder="Required for minor or dependent patients"
                        />
                    </div>

                    <div className="border-t border-slate-200 pt-4 space-y-4">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            RA 10173 Sensitive Personal Information (SPI) — Encrypted at Rest
                        </h3>
                        <InputField
                            id="reg-allergies"
                            label="Allergies & Contraindications Summary"
                            value={allergiesInput}
                            onChange={(e) => setAllergiesInput(e.target.value)}
                            placeholder="e.g., Penicillin, Latex, Local Anesthetics..."
                            hint="Encrypted via PatientCryptoService (AES-256-GCM)."
                        />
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
                    <div className="flex justify-between items-center">
                        <span className="text-xs text-slate-500">
                            Synthetic Profile Shell · No PHI Persisted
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

                        {/* Profile Module Tabs (S1-06 through S1-09 Shell) */}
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
                                title={`Scheduled for Subsequent Legacy-Parity Sprint (${activeProfileTab.toUpperCase()})`}
                            >
                                This tab slot is reserved in the S1-05 Patient Profile Drawer shell for
                                seamless integration in S1-07 (Appointments & Queue), S1-08 (Clinical
                                Records & Odontogram), and S1-09 (Billing & Ledger).
                            </AlertBanner>
                        )}
                    </div>
                )}
            </Drawer>
        </AppShellLayout>
    );
}

