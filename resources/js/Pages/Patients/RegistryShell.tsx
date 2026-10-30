import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import type {
    DirectoryPatientRecord,
    PaginatedResponse,
    PatientProfileRecord,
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
    patients?: PaginatedResponse<DirectoryPatientRecord>;
    filters?: {
        search?: string;
    };
}

/**
 * Synthetic Demonstration Dataset for Patient Registry Display (Fallback / PoC).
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

type TablePatientRow = (DirectoryPatientRecord & { __type: 'live' }) | (SyntheticPatientRecord & { __type: 'synthetic' });

export default function RegistryShell({
    auth,
    tenant,
    branch,
    navigation,
    shellMetadata,
    permissions,
    patients,
    filters,
    flash: directFlash,
}: RegistryShellPageProps) {
    const page = usePage<RegistryShellPageProps>();
    const flash = directFlash ?? page?.props?.flash;

    const isLiveMode = Boolean(patients && !shellMetadata?.isSyntheticShell);

    const [searchQuery, setSearchQuery] = useState(filters?.search ?? '');
    const [viewMode, setViewMode] = useState<ViewMode>('normal');
    const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>('overview');
    const [registrationDrawerOpen, setRegistrationDrawerOpen] = useState(false);

    // Profile Drawer State
    const [selectedLiveProfile, setSelectedLiveProfile] = useState<PatientProfileRecord | null>(null);
    const [selectedSyntheticPatient, setSelectedSyntheticPatient] = useState<SyntheticPatientRecord | null>(null);
    const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
    const [isProfileLoading, setIsProfileLoading] = useState(false);
    const [profileError, setProfileError] = useState<string | null>(null);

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

    // Debounced search for live mode
    const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const isFirstRender = useRef(true);

    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }

        if (!isLiveMode) {
            return;
        }

        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
        }

        searchTimeoutRef.current = setTimeout(() => {
            router.get(
                '/app/patients',
                { search: searchQuery || undefined },
                {
                    preserveState: true,
                    replace: true,
                    only: ['patients', 'filters'],
                }
            );
        }, 350);

        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }
        };
    }, [searchQuery, isLiveMode]);

    // Format rows for the table
    const tableData: TablePatientRow[] = useMemo(() => {
        if (viewMode === 'empty') {
            return [];
        }

        if (isLiveMode && patients) {
            return patients.data.map((pt) => ({
                ...pt,
                __type: 'live' as const,
            }));
        }

        // Fallback synthetic filtering
        const q = searchQuery.trim().toLowerCase();
        if (!q) {
            return SYNTHETIC_PATIENTS.map((pt) => ({ ...pt, __type: 'synthetic' as const }));
        }

        return SYNTHETIC_PATIENTS.filter(
            (pt) =>
                pt.fullNameFormatted.toLowerCase().includes(q) ||
                pt.chartNumber.toLowerCase().includes(q) ||
                pt.maskedMobile.toLowerCase().includes(q)
        ).map((pt) => ({ ...pt, __type: 'synthetic' as const }));
    }, [isLiveMode, patients, searchQuery, viewMode]);

    // Open Profile Handler
    const handleOpenProfile = async (row: TablePatientRow) => {
        setActiveProfileTab('overview');
        setIsProfileDrawerOpen(true);

        if (row.__type === 'synthetic') {
            setSelectedLiveProfile(null);
            setSelectedSyntheticPatient(row);
            setIsProfileLoading(false);
            setProfileError(null);
            return;
        }

        // Live Mode: fetch profile from /app/patients/{id}
        setSelectedSyntheticPatient(null);
        setSelectedLiveProfile(null);
        setIsProfileLoading(true);
        setProfileError(null);

        try {
            const response = await fetch(`/app/patients/${row.id}`, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            if (!response.ok) {
                const errJson = await response.json().catch(() => ({}));
                throw new Error(errJson.message || `Unable to load patient profile (HTTP ${response.status})`);
            }

            const resData = await response.json();
            setSelectedLiveProfile(resData.patient);
        } catch (err: unknown) {
            setProfileError(err instanceof Error ? err.message : 'Error fetching patient profile.');
        } finally {
            setIsProfileLoading(false);
        }
    };

    const handleCloseProfile = () => {
        setIsProfileDrawerOpen(false);
        setSelectedLiveProfile(null);
        setSelectedSyntheticPatient(null);
        setProfileError(null);
    };

    const columns: DataTableColumn<TablePatientRow>[] = [
        {
            key: 'chartNumber',
            header: 'Chart No.',
            render: (pt) => (
                <span className="font-mono text-xs font-semibold text-teal-800">
                    {pt.__type === 'live' ? pt.chart_number : pt.chartNumber}
                </span>
            ),
        },
        {
            key: 'fullNameFormatted',
            header: 'Patient Full Name',
            render: (pt) => {
                const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
                const isPediatric = pt.__type === 'live' ? pt.is_pediatric : pt.isPediatric;
                return (
                    <div>
                        <span className="font-semibold text-slate-900">{name}</span>
                        {isPediatric && (
                            <span className="ml-2 inline-flex items-center rounded-sm bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                Pediatric
                            </span>
                        )}
                    </div>
                );
            },
        },
        {
            key: 'dateOfBirth',
            header: 'DOB / Age',
            render: (pt) => {
                const dob = pt.__type === 'live' ? pt.date_of_birth : pt.dateOfBirth;
                const age = pt.__type === 'live' ? pt.age_years : pt.ageYears;
                return (
                    <span className="text-slate-600">
                        {dob} ({age !== null ? `${age}y` : 'N/A'})
                    </span>
                );
            },
        },
        {
            key: 'gender',
            header: 'Sex / Gender',
            render: (pt) => {
                const gender = pt.__type === 'live' ? pt.gender : pt.sexAtBirth;
                return <span className="capitalize text-slate-700">{gender}</span>;
            },
        },
        {
            key: 'contact',
            header: 'Contact Mobile (Masked)',
            render: (pt) => {
                const mobile = pt.__type === 'live' ? pt.masked_phone : pt.maskedMobile;
                return <span className="font-mono text-xs text-slate-600">{mobile}</span>;
            },
        },
        {
            key: 'branch',
            header: 'Home Branch',
            render: (pt) => {
                const branchCode = pt.__type === 'live' ? pt.branch_code : pt.branchCode;
                return (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {branchCode}
                    </span>
                );
            },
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
                        handleOpenProfile(pt);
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
                if (isLiveMode) {
                    router.reload({ only: ['patients'] });
                }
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
            <Head title={`Patient Directory & Profile (${shellMetadata.phase})`} />

            <PageHeader
                eyebrow={`${shellMetadata.phase} · Primary Branch: ${branch?.name ?? 'Clinic Branch'}`}
                title="Patient Registry"
                subtitle="Authorized front-desk patient intake and secure directory indexed via B-tree & HMAC blind indexes with masked contact privacy."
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
                            ? `REAL PERSISTENCE ACTIVE — ${shellMetadata.phase}`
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
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <p className="text-xs text-emerald-800">
                                Patient <strong>{flash.registeredPatient.display_name}</strong> has been allocated atomic chart number{' '}
                                <strong className="font-mono">{flash.registeredPatient.chart_number}</strong> with primary branch assignment to{' '}
                                <strong>{branch?.name ?? 'Current Branch'}</strong>. Encrypted record and security audit logged.
                            </p>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    const chart = flash?.registeredPatient?.chart_number ?? '';
                                    setSearchQuery(chart);
                                    if (isLiveMode) {
                                        router.get('/app/patients', { search: chart }, { preserveState: true, replace: true });
                                    }
                                }}
                                data-testid="search-registered-patient-button"
                            >
                                Search this patient
                            </Button>
                        </div>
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
                            helperText="Searches execute indexed B-tree prefix matches and deterministic HMAC-SHA256 blind-index lookups."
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
                    data={tableData}
                    getRowKey={(pt) => (pt.__type === 'live' ? `live-${pt.id}` : `synth-${pt.id}`)}
                    onRowClick={(pt) => handleOpenProfile(pt)}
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
                    footerSummary={
                        <div className="space-y-3">
                            <p>
                                Displaying {tableData.length}{' '}
                                {isLiveMode && patients ? `of ${patients.total}` : ''} patient directory entries · Masked contact fields enforced for list views.
                            </p>

                            {/* Bounded Pagination Controls (Live Mode) */}
                            {isLiveMode && patients && patients.links && patients.links.length > 3 && (
                                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-200">
                                    <span className="text-xs text-slate-600">
                                        Page {patients.current_page} of {patients.last_page} ({patients.total} total patients)
                                    </span>
                                    <div className="flex items-center gap-1">
                                        {patients.links.map((link, idx) => {
                                            const isPrev = link.label.includes('Previous') || link.label.includes('&laquo;');
                                            const isNext = link.label.includes('Next') || link.label.includes('&raquo;');
                                            const displayLabel = isPrev ? '« Prev' : isNext ? 'Next »' : link.label;

                                            return (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    disabled={!link.url || link.active}
                                                    onClick={() => {
                                                        if (link.url) {
                                                            router.get(link.url, {}, { preserveState: true, replace: true });
                                                        }
                                                    }}
                                                    className={[
                                                        'px-2.5 py-1 text-xs rounded-md border font-medium transition-colors',
                                                        link.active
                                                            ? 'bg-teal-700 text-white border-teal-700 font-bold'
                                                            : link.url
                                                            ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                                            : 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed',
                                                    ].join(' ')}
                                                >
                                                    {displayLabel}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    }
                />
            </div>

            {/* 1. Patient Registration Slide-Over Drawer (Real S1-06.1 Persistence) */}
            <Drawer
                isOpen={registrationDrawerOpen}
                onClose={() => setRegistrationDrawerOpen(false)}
                title={
                    shellMetadata.isSyntheticShell
                        ? 'Register New Patient (S1-06 UI Shell)'
                        : `Register New Patient (${shellMetadata.phase})`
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
                isOpen={isProfileDrawerOpen}
                onClose={handleCloseProfile}
                title={
                    selectedLiveProfile
                        ? selectedLiveProfile.full_name_formatted
                        : selectedSyntheticPatient?.fullNameFormatted ?? 'Patient Profile'
                }
                subtitle={
                    selectedLiveProfile
                        ? `Chart ${selectedLiveProfile.chart_number} · ${selectedLiveProfile.primary_branch?.name ?? 'Assigned Branch'}`
                        : selectedSyntheticPatient
                        ? `Chart ${selectedSyntheticPatient.chartNumber} · ${selectedSyntheticPatient.branchName}`
                        : undefined
                }
                widthClass="max-w-2xl"
                footer={
                    <div className="flex justify-between items-center w-full">
                        <span className="text-xs text-slate-500">
                            Patient Profile Details · Encrypted Storage
                        </span>
                        <Button variant="outline" onClick={handleCloseProfile}>
                            Close Profile
                        </Button>
                    </div>
                }
            >
                {isProfileLoading && (
                    <div className="py-12 text-center text-sm text-slate-500">
                        <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-teal-700 border-t-transparent mb-2"></div>
                        <p>Loading decrypted patient profile...</p>
                    </div>
                )}

                {profileError && (
                    <AlertBanner tone="danger" title="Unable to Load Profile">
                        {profileError}
                    </AlertBanner>
                )}

                {!isProfileLoading && !profileError && (selectedLiveProfile || selectedSyntheticPatient) && (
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
                                    Allergies: {selectedSyntheticPatient?.allergiesSummary ?? 'Recorded in Clinical Chart'}
                                </p>
                                <p className="text-xs text-rose-900">
                                    Medical Alert: {selectedSyntheticPatient?.medicalAlertsSummary ?? 'Controlled clinical chart data under S1-08.'}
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
                            selectedLiveProfile ? (
                                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Immutable Chart Number</dt>
                                        <dd className="mt-1 font-mono font-semibold text-slate-900">
                                            {selectedLiveProfile.chart_number}
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Date of Birth / Age</dt>
                                        <dd className="mt-1 font-semibold text-slate-900">
                                            {selectedLiveProfile.date_of_birth} ({selectedLiveProfile.age_years ?? 'N/A'} years)
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Decrypted Contact Mobile</dt>
                                        <dd className="mt-1 font-mono font-semibold text-slate-900" data-testid="profile-decrypted-phone">
                                            {selectedLiveProfile.phone}
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Decrypted Email</dt>
                                        <dd className="mt-1 font-mono text-slate-900" data-testid="profile-decrypted-email">
                                            {selectedLiveProfile.email ?? '—'}
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Residential Address</dt>
                                        <dd className="mt-1 text-slate-900">
                                            {selectedLiveProfile.address || '—'}
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Primary Home Branch</dt>
                                        <dd className="mt-1 font-semibold text-slate-900">
                                            {selectedLiveProfile.primary_branch?.name ?? 'Unassigned'} ({selectedLiveProfile.primary_branch?.slug ?? 'N/A'})
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3 sm:col-span-2">
                                        <dt className="text-slate-500">Emergency Contact</dt>
                                        <dd className="mt-1 text-slate-900">
                                            {selectedLiveProfile.emergency_contact_name
                                                ? `${selectedLiveProfile.emergency_contact_name} · ${selectedLiveProfile.emergency_contact_phone ?? 'No phone'}`
                                                : 'None recorded'}
                                        </dd>
                                    </div>
                                    {selectedLiveProfile.branches && selectedLiveProfile.branches.length > 0 && (
                                        <div className="rounded-lg border border-slate-200 p-3 sm:col-span-2">
                                            <dt className="text-slate-500 font-semibold mb-1.5">Branch Assignments</dt>
                                            <dd className="space-y-1">
                                                {selectedLiveProfile.branches.map((b) => (
                                                    <div key={b.id} className="flex items-center justify-between text-xs py-0.5 border-b border-slate-100 last:border-b-0">
                                                        <span className="font-medium text-slate-800">{b.name} ({b.slug})</span>
                                                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600 capitalize">
                                                            {b.assignment_type}
                                                        </span>
                                                    </div>
                                                ))}
                                            </dd>
                                        </div>
                                    )}
                                </dl>
                            ) : selectedSyntheticPatient ? (
                                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Immutable Chart Number</dt>
                                        <dd className="mt-1 font-mono font-semibold text-slate-900">
                                            {selectedSyntheticPatient.chartNumber}
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Date of Birth / Age</dt>
                                        <dd className="mt-1 font-semibold text-slate-900">
                                            {selectedSyntheticPatient.dateOfBirth} ({selectedSyntheticPatient.ageYears} years)
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Masked Mobile / Email</dt>
                                        <dd className="mt-1 font-mono text-slate-900">
                                            {selectedSyntheticPatient.maskedMobile} · {selectedSyntheticPatient.maskedEmail}
                                        </dd>
                                    </div>
                                    <div className="rounded-lg border border-slate-200 p-3">
                                        <dt className="text-slate-500">Assigned Home Branch</dt>
                                        <dd className="mt-1 font-semibold text-slate-900">
                                            {selectedSyntheticPatient.branchName} ({selectedSyntheticPatient.branchCode})
                                        </dd>
                                    </div>
                                    {selectedSyntheticPatient.guardianSummary && (
                                        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 sm:col-span-2">
                                            <dt className="text-amber-800 font-semibold">
                                                Guardian / Dependent Relationship
                                            </dt>
                                            <dd className="mt-1 text-amber-950">
                                                {selectedSyntheticPatient.guardianSummary}
                                            </dd>
                                        </div>
                                    )}
                                </dl>
                            ) : null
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
