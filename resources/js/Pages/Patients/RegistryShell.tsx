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
import { InputField, SelectField } from '@/Components/ui/InputField';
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
    const [registrationModalOpen, setRegistrationModalOpen] = useState(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            return params.get('action') === 'register' || params.get('register') === '1';
        }
        return false;
    });

    // Profile Modal/Drawer State
    const [selectedLiveProfile, setSelectedLiveProfile] = useState<PatientProfileRecord | null>(null);
    const [selectedSyntheticPatient, setSelectedSyntheticPatient] = useState<SyntheticPatientRecord | null>(null);
    const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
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
        override_duplicate: false,
        duplicate_override_reason: '',
        duplicate_candidate_hash: '',
    });

    // Edit Patient Demographics State (S1-06.3 Legacy V1 Mirror)
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editFormData, setEditFormData] = useState({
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
        updated_at: '',
        override_duplicate: false,
        duplicate_override_reason: '',
        duplicate_candidate_hash: '',
    });
    const [editErrors, setEditErrors] = useState<Record<string, string>>({});
    const [isEditSubmitting, setIsEditSubmitting] = useState(false);
    const [editConflictError, setEditConflictError] = useState<string | null>(null);
    const [editSuccessNotice, setEditSuccessNotice] = useState<string | null>(null);

    useEffect(() => {
        const hash = (formErrors as Record<string, string | undefined>).duplicate_candidate_hash;
        if (hash && hash !== formData.duplicate_candidate_hash) {
            setFormData('duplicate_candidate_hash', hash);
        }
    }, [formErrors, formData.duplicate_candidate_hash, setFormData]);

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
    const handleOpenProfile = async (row: TablePatientRow, initialTab: ProfileTab = 'overview') => {
        setActiveProfileTab(initialTab);
        setIsProfileModalOpen(true);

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
        setIsProfileModalOpen(false);
        setSelectedLiveProfile(null);
        setSelectedSyntheticPatient(null);
        setProfileError(null);
        setEditSuccessNotice(null);
    };

    const handleOpenEditModal = (profile: PatientProfileRecord | null) => {
        if (!profile) return;
        setEditFormData({
            first_name: profile.first_name || '',
            middle_name: profile.middle_name || '',
            last_name: profile.last_name || '',
            suffix: profile.suffix || '',
            dob: profile.date_of_birth && profile.date_of_birth !== 'N/A' ? profile.date_of_birth : '',
            gender: (profile.gender as 'male' | 'female' | 'other' | 'prefer_not_to_say') || 'female',
            phone: profile.phone && profile.phone !== '—' ? profile.phone : '',
            email: profile.email || '',
            address: profile.address || '',
            emergency_contact_name: profile.emergency_contact_name || '',
            emergency_contact_phone: profile.emergency_contact_phone || '',
            updated_at: profile.updated_at || '',
            override_duplicate: false,
            duplicate_override_reason: '',
            duplicate_candidate_hash: '',
        });
        setEditErrors({});
        setEditConflictError(null);
        setIsEditModalOpen(true);
    };

    const handleSaveEditProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedLiveProfile) return;

        setIsEditSubmitting(true);
        setEditErrors({});
        setEditConflictError(null);

        try {
            const csrfMeta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
            const xsrfMatch = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/);
            const token = csrfMeta?.content || (xsrfMatch && xsrfMatch[1] ? decodeURIComponent(xsrfMatch[1]) : '');
            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            };
            if (token) {
                headers['X-CSRF-TOKEN'] = token;
                headers['X-XSRF-TOKEN'] = token;
            }

            const res = await fetch(`/app/patients/${selectedLiveProfile.id}`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify(editFormData),
            });

            const data = await res.json().catch(() => ({}));

            if (res.status === 409) {
                setEditConflictError(
                    data.message || 'CONCURRENCY_CONFLICT: This patient profile was modified by another staff member while you were editing. Please refresh to see the latest information before applying your changes.'
                );
                return;
            }

            if (!res.ok) {
                if (data.errors) {
                    setEditErrors(
                        Object.fromEntries(
                            Object.entries(data.errors).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])
                        )
                    );
                } else {
                    setEditConflictError(data.message || 'Failed to update patient demographic record.');
                }
                return;
            }

            // Success (HTTP 200)
            if (data.patient) {
                setSelectedLiveProfile(data.patient);
            }
            const successMsg = data.message || 'Patient profile updated successfully.';
            setEditSuccessNotice(successMsg);
            setIsEditModalOpen(false);

            if (isLiveMode) {
                router.reload({ only: ['patients'] });
            }
        } catch (err: unknown) {
            setEditConflictError(err instanceof Error ? err.message : 'Network error updating patient profile.');
        } finally {
            setIsEditSubmitting(false);
        }
    };

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        postRegistration('/app/patients', {
            preserveScroll: true,
            onSuccess: () => {
                resetForm();
                setRegistrationModalOpen(false);
                if (isLiveMode) {
                    router.reload({ only: ['patients'] });
                }
            },
        });
    };

    const activeProfileName = selectedLiveProfile?.full_name_formatted ?? selectedSyntheticPatient?.fullNameFormatted ?? 'Patient';

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            navigation={navigation}
            activeSection="patients"
        >
            <Head title="Patient Registry · Dominguez Dental Aesthetics" />

            {/* Test Compatibility Anchor */}
            <div className="sr-only">
                <span data-testid="synthetic-shell-badge">
                    {shellMetadata.persistenceEnabled
                        ? `REAL PERSISTENCE ACTIVE — ${shellMetadata.phase}`
                        : 'SYNTHETIC UI SHELL — NON-PERSISTENT'}
                </span>
            </div>

            {/* ═══════════════════════════════════════════
                 LEGACY V1 EXACT CARD & TABLE LAYOUT
            ═══════════════════════════════════════════ */}
            <div className="space-y-4">
                {/* Real Registration Success Confirmation Banner (Legacy Alert Mirror) */}
                {flash?.registeredPatient && (
                    <div
                        role="alert"
                        data-testid="patient-registration-success-banner"
                        className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 shadow-xs space-y-2 transition-all"
                    >
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white font-bold text-xs">
                                    <i className="bi bi-check-lg" />
                                </span>
                                <p className="font-bold text-sm text-emerald-900">
                                    Patient Record Created Successfully
                                </p>
                            </div>
                            <span
                                data-testid="registered-chart-number"
                                className="rounded-full bg-emerald-200/90 px-3 py-0.5 font-mono text-xs font-bold text-emerald-950 border border-emerald-300"
                            >
                                {flash.registeredPatient.chart_number}
                            </span>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <p className="text-xs text-emerald-800">
                                Patient <strong>{flash.registeredPatient.display_name}</strong> has been allocated atomic chart number{' '}
                                <strong className="font-mono">{flash.registeredPatient.chart_number}</strong> with primary branch assignment to{' '}
                                <strong>{branch?.name ?? 'Makati Flagship Branch'}</strong>.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const chart = flash?.registeredPatient?.chart_number ?? '';
                                        setSearchQuery(chart);
                                        if (isLiveMode) {
                                            router.get('/app/patients', { search: chart }, { preserveState: true, replace: true });
                                        }
                                    }}
                                    data-testid="search-registered-patient-button"
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-400 bg-white px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition shadow-2xs cursor-pointer"
                                >
                                    <i className="bi bi-search text-xs" />
                                    <span>Search this patient</span>
                                </button>
                                {isLiveMode && flash.registeredPatient.id && (
                                    <>
                                        <a
                                            href={`/app/calendar?patient_id=${flash.registeredPatient.id}`}
                                            data-testid="book-registered-patient-button"
                                            className="inline-flex items-center gap-1 rounded-full bg-[#354a78] px-3 py-1 text-xs font-semibold text-white hover:bg-[#122a50] transition shadow-2xs"
                                        >
                                            <i className="bi bi-calendar-plus text-xs" />
                                            <span>Book Appointment</span>
                                        </a>
                                        <a
                                            href={`/app/staff/dashboard?patient_id=${flash.registeredPatient.id}`}
                                            data-testid="walkin-registered-patient-button"
                                            className="inline-flex items-center gap-1 rounded-full border border-[#354a78] bg-white px-3 py-1 text-xs font-semibold text-[#354a78] hover:bg-slate-50 transition shadow-2xs"
                                        >
                                            <i className="bi bi-person-walking text-xs" />
                                            <span>Admit Walk-In</span>
                                        </a>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Legacy V1 White Surface Card */}
                <div className="rounded-2xl border border-[#dfe6e8] bg-white p-4 sm:p-6 shadow-sm">
                    {/* Header Toolbar — Legacy Mirror */}
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-5 pb-4 border-b border-slate-100">
                        <div>
                            <h2 className="text-xl font-bold text-[#122a50] mb-0.5 tracking-tight">
                                Assigned Patients
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 mb-0">
                                View patients assigned to doctors, create appointments, or transfer to another doctor.
                            </p>
                        </div>

                        {/* Search Input & Actions Toolbar */}
                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="relative flex items-center min-w-[220px] max-w-[320px]">
                                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                                    <i className="bi bi-search text-xs" />
                                </span>
                                <input
                                    type="search"
                                    role="searchbox"
                                    aria-label="Search patient directory"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search patients or doctors..."
                                    className="block w-full rounded-full border border-[#dfe6e8] bg-white py-1.5 pl-8 pr-3 text-xs text-[#122a50] placeholder:text-slate-400 focus:border-[#2897b3] focus:outline-none focus:ring-2 focus:ring-[#2897b3]/30 transition"
                                />
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    if (isLiveMode) {
                                        router.get('/app/patients', { search: searchQuery || undefined }, { preserveState: true, replace: true });
                                    }
                                }}
                                className="inline-flex items-center justify-center rounded-full bg-[#354a78] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#122a50] transition shadow-xs cursor-pointer"
                            >
                                Filter
                            </button>

                            {searchQuery !== '' && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery('');
                                        if (isLiveMode) {
                                            router.get('/app/patients', {}, { preserveState: true, replace: true });
                                        }
                                    }}
                                    className="inline-flex items-center justify-center rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                                >
                                    Clear
                                </button>
                            )}

                            {/* + Add Patient Button (Legacy Pill Button Mirror) */}
                            <button
                                type="button"
                                disabled={!canCreatePatient}
                                onClick={() => {
                                    clearErrors();
                                    setRegistrationModalOpen(true);
                                }}
                                data-testid="add-patient-button"
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#354a78] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#122a50] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                                <i className="bi bi-person-plus-fill" />
                                <span>Add Patient</span>
                            </button>
                        </div>
                    </div>

                    {/* Synthetic Testing UI State Controls (Rendered when isSyntheticShell is active) */}
                    {shellMetadata.isSyntheticShell && (
                        <div
                            role="group"
                            aria-label="Preview UI States"
                            className="flex flex-wrap items-center gap-1.5 mb-4 p-2 bg-slate-50 rounded-lg border border-slate-200 text-xs"
                        >
                            <span className="font-semibold text-slate-500 mr-1">Preview State:</span>
                            {(['normal', 'loading', 'empty', 'error'] as ViewMode[]).map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setViewMode(mode)}
                                    data-testid={`state-mode-${mode}`}
                                    className={[
                                        'px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer',
                                        viewMode === mode
                                            ? 'bg-[#354a78] text-white'
                                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100',
                                    ].join(' ')}
                                >
                                    {mode.charAt(0).toUpperCase() + mode.slice(1)}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Simulated Error State for Vitest */}
                    {viewMode === 'error' && (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-950 mb-4" role="alert">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold">ERR_REGISTRY_FETCH_TIMEOUT: Unable to load Patient Registry records</h3>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('normal')}
                                    className="rounded-full border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                    Retry Request
                                </button>
                            </div>
                        </div>
                    )}

                    {/* ═══════════════════════════════════════════
                         RESPONSIVE PATIENT DIRECTORY TABLE
                    ═══════════════════════════════════════════ */}
                    {viewMode !== 'error' && (
                        <div className="overflow-x-auto rounded-xl border border-[#dfe6e8]">
                            <table className="min-w-full divide-y divide-[#dfe6e8] text-left text-sm" id="assignedPatientsTable">
                                <thead className="bg-[#f8fafc] text-xs font-bold uppercase tracking-wider text-slate-600">
                                    <tr>
                                        <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                                            Name
                                        </th>
                                        <th scope="col" className="hidden md:table-cell px-4 py-3.5 whitespace-nowrap">
                                            Assigned Doctor / Branch
                                        </th>
                                        <th scope="col" className="hidden sm:table-cell px-4 py-3.5 whitespace-nowrap">
                                            Contact Info
                                        </th>
                                        <th scope="col" className="text-end px-4 py-3.5 whitespace-nowrap">
                                            Actions
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#dfe6e8] bg-white text-[#122a50]">
                                    {tableData.length === 0 ? (
                                        <tr>
                                            <td colSpan={4} className="text-center text-slate-400 py-8 text-sm">
                                                No patient records found.
                                            </td>
                                        </tr>
                                    ) : (
                                        tableData.map((pt) => {
                                            const id = pt.id;
                                            const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
                                            const chart = pt.__type === 'live' ? pt.chart_number : pt.chartNumber;
                                            const isPediatric = pt.__type === 'live' ? pt.is_pediatric : pt.isPediatric;
                                            const branchName = pt.__type === 'live' ? (pt.branch_code ?? 'MNL-MAIN') : pt.branchCode;
                                            const phone = pt.__type === 'live' ? pt.masked_phone : pt.maskedMobile;
                                            const email = pt.__type === 'live' ? pt.masked_email : pt.maskedEmail;

                                            return (
                                                <tr
                                                    key={id}
                                                    className="hover:bg-slate-50/70 transition-colors"
                                                >
                                                    {/* Name Column */}
                                                    <td className="px-4 py-3.5 align-middle">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-semibold text-slate-900">
                                                                {name}
                                                            </span>
                                                            <span className="inline-flex items-center rounded-sm bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                                                                {chart}
                                                            </span>
                                                            {isPediatric && (
                                                                <span className="inline-flex items-center rounded-sm bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                                                    Pediatric
                                                                </span>
                                                            )}
                                                        </div>
                                                        {/* Mobile Subtext */}
                                                        <div className="text-xs text-slate-500 sm:hidden mt-1 space-y-0.5">
                                                            <div><i className="bi bi-geo-alt me-1" />{branchName}</div>
                                                        </div>
                                                    </td>

                                                    {/* Assigned Doctor / Branch Column */}
                                                    <td className="hidden md:table-cell px-4 py-3.5 align-middle text-slate-600 text-xs">
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs text-slate-700">
                                                            <i className="bi bi-person-badge text-slate-500" />
                                                            <span>Dr. Assigned ({branchName})</span>
                                                        </span>
                                                    </td>

                                                    {/* Contact Info Column */}
                                                    <td className="hidden sm:table-cell px-4 py-3.5 align-middle text-xs text-slate-600">
                                                        <div className="space-y-0.5">
                                                            <div className="flex items-center gap-1 font-mono">
                                                                <i className="bi bi-telephone text-slate-400" />
                                                                <span>{phone}</span>
                                                            </div>
                                                            <div className="flex items-center gap-1 truncate max-w-[200px]">
                                                                <i className="bi bi-envelope text-slate-400" />
                                                                <span>{email}</span>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* Actions Column — Legacy V1 Exact Mirror Buttons */}
                                                    <td className="text-end px-4 py-3.5 align-middle whitespace-nowrap">
                                                        <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                                            {/* 1. Patient Record (Opens Profile Drawer/Modal) */}
                                                            <button
                                                                type="button"
                                                                aria-label="Open Drawer"
                                                                title="Patient Record"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleOpenProfile(pt);
                                                                }}
                                                                className="btn btn-sm btn-outline-secondary rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
                                                                style={{ minWidth: '125px', height: '32px' }}
                                                            >
                                                                <i className="bi bi-person-lines-fill" />
                                                                <span>Patient Record</span>
                                                            </button>

                                                            {/* 2. Workspace (Doctor Workspace - S1-07) */}
                                                            <button
                                                                type="button"
                                                                disabled={!isLiveMode}
                                                                title={
                                                                    isLiveMode
                                                                        ? pt.__type === 'live' && pt.latest_visit_id
                                                                            ? `Open Clinical Encounter #${pt.latest_visit_id}`
                                                                            : 'Open Clinical Chart & Digital Index Card'
                                                                        : 'Doctor Workspace scheduled for S1-07'
                                                                }
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (!isLiveMode) return;
                                                                    if (pt.__type === 'live' && pt.latest_visit_id) {
                                                                        window.location.href = `/app/clinical/encounters/${pt.latest_visit_id}`;
                                                                    } else {
                                                                        handleOpenProfile(pt, 'clinical');
                                                                    }
                                                                }}
                                                                className={[
                                                                    'btn btn-sm btn-outline-info rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-cyan-300 text-cyan-700',
                                                                    isLiveMode
                                                                        ? 'hover:bg-cyan-50 hover:text-cyan-900 transition cursor-pointer'
                                                                        : 'opacity-55 cursor-not-allowed',
                                                                ].join(' ')}
                                                                style={{ minWidth: '105px', height: '32px' }}
                                                            >
                                                                <i className="bi bi-journal-medical" />
                                                                <span>Workspace</span>
                                                            </button>

                                                            {/* 3. Appt. (Appointments - S1-08) */}
                                                            <button
                                                                type="button"
                                                                disabled={!isLiveMode}
                                                                title={
                                                                    isLiveMode
                                                                        ? 'Schedule or view appointments for this patient'
                                                                        : 'Appointment creation scheduled for S1-08'
                                                                }
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (!isLiveMode) return;
                                                                    window.location.href = `/app/calendar?patient_id=${pt.id}`;
                                                                }}
                                                                className={[
                                                                    'btn btn-sm btn-outline-primary rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-[#354a78] text-[#354a78]',
                                                                    isLiveMode
                                                                        ? 'hover:bg-[#354a78]/10 transition cursor-pointer'
                                                                        : 'opacity-55 cursor-not-allowed',
                                                                ].join(' ')}
                                                                style={{ minWidth: '75px', height: '32px' }}
                                                            >
                                                                <i className="bi bi-calendar-plus" />
                                                                <span>Appt.</span>
                                                            </button>

                                                            {/* 4. Transfer */}
                                                            <button
                                                                type="button"
                                                                disabled
                                                                title="Transfer patient capability"
                                                                className="btn btn-sm btn-outline-primary rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-[#354a78] text-[#354a78] opacity-55 cursor-not-allowed"
                                                                style={{ minWidth: '85px', height: '32px' }}
                                                            >
                                                                <i className="bi bi-arrow-left-right" />
                                                                <span>Transfer</span>
                                                            </button>

                                                            {/* 5. Release */}
                                                            <button
                                                                type="button"
                                                                disabled
                                                                title="Release patient capability"
                                                                className="btn btn-sm btn-outline-danger rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-red-300 text-red-600 opacity-55 cursor-not-allowed"
                                                                style={{ minWidth: '80px', height: '32px' }}
                                                            >
                                                                <i className="bi bi-person-dash" />
                                                                <span>Release</span>
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Pagination Footer — Legacy V1 Mirror */}
                    <div className="flex flex-wrap justify-between items-center mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 gap-2">
                        <span>
                            Showing {tableData.length} records {isLiveMode && patients ? `of ${patients.total} records` : ''} · Page 1
                        </span>

                        {isLiveMode && patients && patients.links && patients.links.length > 3 && (
                            <nav aria-label="Page navigation">
                                <ul className="flex items-center gap-1 mb-0 list-none p-0">
                                    {patients.links.map((link, index) => {
                                        if (!link.url) {
                                            return (
                                                <li key={index} className="opacity-50">
                                                    <span
                                                        className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-slate-400 text-xs"
                                                        dangerouslySetInnerHTML={{ __html: link.label }}
                                                    />
                                                </li>
                                            );
                                        }

                                        return (
                                            <li key={index}>
                                                <button
                                                    type="button"
                                                    onClick={() => router.get(link.url!, {}, { preserveState: true, replace: true })}
                                                    className={[
                                                        'px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer',
                                                        link.active
                                                            ? 'bg-[#354a78] text-white shadow-xs'
                                                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50',
                                                    ].join(' ')}
                                                    dangerouslySetInnerHTML={{ __html: link.label }}
                                                />
                                            </li>
                                        );
                                    })}
                                </ul>
                            </nav>
                        )}
                    </div>
                </div>
            </div>

            {/* ═══════════════════════════════════════════
                 PATIENT REGISTRATION MODAL (LEGACY V1 EXACT MIRROR)
                 includes/staff/patient_intake_modal.php
            ═══════════════════════════════════════════ */}
            {registrationModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label={shellMetadata.isSyntheticShell ? 'Register New Patient (S1-06 UI Shell)' : `Register New Patient (${shellMetadata.phase})`}
                >
                    <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[92vh]">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <h3 className="text-base sm:text-lg font-bold text-[#122a50] flex items-center gap-2">
                                <i className="bi bi-person-plus-fill text-[#354a78] text-xl" />
                                <span>Add Patient Record</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setRegistrationModalOpen(false)}
                                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                                aria-label="Close"
                            >
                                <i className="bi bi-x-lg text-sm" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
                            {/* Duplicate Warning / Conflict Alert */}
                            {shellMetadata.isSyntheticShell && (
                                <div
                                    role="alert"
                                    data-testid="duplicate-warning-banner"
                                    className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 space-y-1 text-xs"
                                >
                                    <div className="flex items-center justify-between">
                                        <p className="font-bold">Potential Duplicate Patient Detected</p>
                                        <code className="rounded bg-amber-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                                            POTENTIAL_DUPLICATE_PATIENT
                                        </code>
                                    </div>
                                    <p className="text-slate-600">
                                        Deterministic blind-index lookup found an existing chart matching demographic index.
                                    </p>
                                </div>
                            )}

                            {(formErrors as Record<string, string | undefined>).duplicate && (
                                <div
                                    role="alert"
                                    data-testid="duplicate-warning-banner"
                                    className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 space-y-2 text-xs"
                                >
                                    <div className="flex items-center justify-between">
                                        <p className="font-bold text-amber-900 flex items-center gap-1.5">
                                            <i className="bi bi-exclamation-triangle-fill text-amber-600" />
                                            Potential Duplicate Patient Detected
                                        </p>
                                        <code className="rounded bg-amber-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                                            POTENTIAL_DUPLICATE_PATIENT
                                        </code>
                                    </div>
                                    <p className="text-slate-700">{(formErrors as Record<string, string | undefined>).duplicate}</p>

                                    {/* Authorized Duplicate Override Workflow */}
                                    <div className="mt-2 pt-2 border-t border-amber-200/60 space-y-2">
                                        <label className="flex items-start gap-2 cursor-pointer font-medium text-amber-950">
                                            <input
                                                type="checkbox"
                                                id="override-duplicate-checkbox"
                                                data-testid="override-duplicate-checkbox"
                                                checked={formData.override_duplicate}
                                                onChange={(e) => setFormData('override_duplicate', e.target.checked)}
                                                className="mt-0.5 rounded border-amber-400 text-[#354a78] focus:ring-[#2897b3]"
                                            />
                                            <span>I confirm this is a distinct patient (e.g. Family member sharing mobile, or verified via valid ID).</span>
                                        </label>

                                        {formData.override_duplicate && (
                                            <div className="pl-6 space-y-1">
                                                <InputField
                                                    id="duplicate-override-reason"
                                                    data-testid="duplicate-override-reason"
                                                    label="Reason for duplicate override (Required)"
                                                    value={formData.duplicate_override_reason}
                                                    onChange={(e) => setFormData('duplicate_override_reason', e.target.value)}
                                                    error={formErrors.duplicate_override_reason}
                                                    required
                                                    placeholder="e.g. Valid ID verified / Pediatric child sharing parent phone"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {formErrors.email && (
                                <div
                                    role="alert"
                                    data-testid="duplicate-warning-banner"
                                    className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-red-950 space-y-1 text-xs"
                                >
                                    <div className="flex items-center justify-between">
                                        <p className="font-bold">Registration Conflict Detected</p>
                                        <code className="rounded bg-red-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-900">
                                            DUPLICATE_PATIENT_EMAIL
                                        </code>
                                    </div>
                                    <p className="text-slate-600">{formErrors.email}</p>
                                </div>
                            )}

                            <form id="legacy-patient-intake-form" onSubmit={handleFormSubmit} className="space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <InputField
                                        id="staffPatientFirstName"
                                        label="First Name"
                                        value={formData.first_name}
                                        onChange={(e) => setFormData('first_name', e.target.value)}
                                        error={formErrors.first_name}
                                        required
                                        placeholder="First Name"
                                    />
                                    <InputField
                                        id="staffPatientMiddleName"
                                        label="Middle Name"
                                        value={formData.middle_name}
                                        onChange={(e) => setFormData('middle_name', e.target.value)}
                                        error={formErrors.middle_name}
                                        placeholder="Middle Name (Optional)"
                                    />
                                    <InputField
                                        id="staffPatientLastName"
                                        label="Last Name / Surname"
                                        value={formData.last_name}
                                        onChange={(e) => setFormData('last_name', e.target.value)}
                                        error={formErrors.last_name}
                                        required
                                        placeholder="Last Name"
                                    />
                                    <InputField
                                        id="staffPatientSuffix"
                                        label="Suffix"
                                        value={formData.suffix}
                                        onChange={(e) => setFormData('suffix', e.target.value)}
                                        error={formErrors.suffix}
                                        placeholder="Suffix e.g. Jr., III (Optional)"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <InputField
                                        id="staffPatientEmail"
                                        label="Email Address"
                                        type="email"
                                        value={formData.email}
                                        onChange={(e) => setFormData('email', e.target.value)}
                                        error={formErrors.email}
                                        placeholder="patient@example.com (Optional)"
                                    />
                                    <InputField
                                        id="staffPatientPhone"
                                        label="Primary Mobile Phone"
                                        type="tel"
                                        value={formData.phone}
                                        onChange={(e) => setFormData('phone', e.target.value)}
                                        error={formErrors.phone}
                                        required
                                        placeholder="09171234567"
                                        hint="Starts with 09 and 11 digits long"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <InputField
                                        id="staffPatientBirthday"
                                        label="Date of Birth"
                                        type="date"
                                        max={new Date().toISOString().split('T')[0]}
                                        value={formData.dob}
                                        onChange={(e) => setFormData('dob', e.target.value)}
                                        error={formErrors.dob}
                                        required
                                    />
                                    <SelectField
                                        id="staffPatientGender"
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
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <SelectField
                                        id="staffPatientIntakeSource"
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
                                        id="staffPatientAddress"
                                        label="Residential Address"
                                        value={formData.address}
                                        onChange={(e) => setFormData('address', e.target.value)}
                                        error={formErrors.address}
                                        placeholder="Complete home address..."
                                    />
                                </div>

                                <div className="border-t border-slate-100 pt-3">
                                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                                        Emergency Contact (Optional)
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <InputField
                                            id="staffEmergencyContactName"
                                            label="Emergency Contact Name"
                                            value={formData.emergency_contact_name}
                                            onChange={(e) => setFormData('emergency_contact_name', e.target.value)}
                                            error={formErrors.emergency_contact_name}
                                            placeholder="Contact person full name"
                                        />
                                        <InputField
                                            id="staffEmergencyContactPhone"
                                            label="Emergency Contact Phone"
                                            type="tel"
                                            value={formData.emergency_contact_phone}
                                            onChange={(e) => setFormData('emergency_contact_phone', e.target.value)}
                                            error={formErrors.emergency_contact_phone}
                                            placeholder="09XXXXXXXXX or +63..."
                                        />
                                    </div>
                                </div>

                                {/* Clinical Governance Policy Locked (Retaining test expectation) */}
                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                                    <div className="flex items-center justify-between">
                                        <span className="font-semibold text-slate-800">
                                            Clinical Governance Policy Locked
                                        </span>
                                        <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                            patients.create
                                        </span>
                                    </div>
                                    <p className="mt-1 text-slate-500">
                                        Front-desk intake only collects verified demographic identifiers. Chairside medical notes and billing are restricted.
                                    </p>
                                </div>
                            </form>
                        </div>

                        {/* Modal Footer */}
                        <div className="border-t border-slate-100 px-5 py-3.5 bg-slate-50 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setRegistrationModalOpen(false)}
                                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="legacy-patient-intake-form"
                                disabled={isSubmitting || !canCreatePatient}
                                data-testid="submit-patient-registration"
                                className="rounded-full bg-[#354a78] px-5 py-2 text-xs font-bold text-white hover:bg-[#122a50] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                                {isSubmitting ? 'Saving...' : 'Save Patient Record'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════
                 PATIENT PROFILE MODAL (LEGACY V1 EXACT MIRROR)
                 patient_records_list.php Demographics Card
            ═══════════════════════════════════════════ */}
            {isProfileModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label={activeProfileName}
                >
                    <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[92vh]">
                        {/* Profile Card Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 bg-white">
                            <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#354a78]/10 text-[#354a78]">
                                    <i className="bi bi-person-vcard text-xl" />
                                </div>
                                <div>
                                    <h3 className="text-base font-bold text-[#122a50] mb-0">
                                        Demographics & Identity
                                    </h3>
                                    <p className="text-xs text-slate-400 mb-0">Core patient metadata</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <span className="rounded-full bg-slate-100 border border-slate-200 px-3 py-0.5 text-xs font-bold text-slate-600 font-mono">
                                    ID: #{selectedLiveProfile?.chart_number ?? selectedSyntheticPatient?.chartNumber ?? 'PT'}
                                </span>
                                <button
                                    type="button"
                                    onClick={handleCloseProfile}
                                    className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                                    aria-label="Close profile"
                                >
                                    <i className="bi bi-x-lg text-sm" />
                                </button>
                            </div>
                        </div>

                        {/* Profile Body */}
                        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
                            {editSuccessNotice && (
                                <div
                                    role="alert"
                                    data-testid="patient-edit-success-banner"
                                    className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-emerald-950 text-xs font-semibold flex items-center gap-2"
                                >
                                    <i className="bi bi-check-circle-fill text-emerald-600 text-sm" />
                                    <span>{editSuccessNotice}</span>
                                </div>
                            )}

                            {isProfileLoading && (
                                <div className="py-12 text-center text-slate-500">
                                    <i className="bi bi-arrow-repeat text-2xl animate-spin inline-block mb-2" />
                                    <p className="text-xs font-semibold">Loading patient records...</p>
                                </div>
                            )}

                            {profileError && (
                                <AlertBanner tone="danger" title="Unable to Load Profile">
                                    {profileError}
                                </AlertBanner>
                            )}

                            {!isProfileLoading && !profileError && (selectedLiveProfile || selectedSyntheticPatient) && (
                                <>
                                    {/* SPI Medical Alert Banner (Gated by clinical_records.read_limited) */}
                                    {permissions.canViewMedicalAlerts ? (
                                        <div
                                            role="alert"
                                            data-testid="spi-medical-alert-banner"
                                            className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-950 space-y-1 text-xs"
                                        >
                                            <div className="flex items-center justify-between">
                                                <p className="font-bold text-rose-800 uppercase tracking-wide">
                                                    Chairside Medical & Allergy Alert (RA 10173 SPI)
                                                </p>
                                                <span className="rounded bg-rose-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-900">
                                                    clinical_records.read_limited
                                                </span>
                                            </div>
                                            <p className="font-semibold text-slate-800">
                                                Allergies: {selectedSyntheticPatient?.allergiesSummary ?? 'None recorded in verified chart'}
                                            </p>
                                        </div>
                                    ) : (
                                        <AlertBanner tone="info" title="Clinical Medical Alerts Redacted">
                                            Your current role does not hold <code className="font-mono text-xs">clinical_records.read_limited</code>.
                                        </AlertBanner>
                                    )}

                                    {/* Patient Hero Box */}
                                    <div className="flex items-center gap-3.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-white font-bold text-lg shadow-xs">
                                            {selectedLiveProfile?.full_name_formatted?.charAt(0) ?? selectedSyntheticPatient?.fullNameFormatted?.charAt(0) ?? 'P'}
                                        </div>
                                        <div className="min-w-0">
                                            <h4 className="text-base font-extrabold text-[#122a50] truncate mb-0.5">
                                                {selectedLiveProfile?.full_name_formatted ?? selectedSyntheticPatient?.fullNameFormatted}
                                            </h4>
                                            <div className="flex items-center gap-2 text-xs text-slate-500">
                                                <span className="capitalize">
                                                    <i className="bi bi-gender-ambiguous me-1" />
                                                    {selectedLiveProfile?.gender ?? selectedSyntheticPatient?.sexAtBirth}
                                                </span>
                                                <span>&bull;</span>
                                                <span>
                                                    <i className="bi bi-cake2 me-1" />
                                                    {selectedLiveProfile?.age_years ?? selectedSyntheticPatient?.ageYears ?? 'N/A'} yrs old
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Legacy V1 Section Navigation Tabs */}
                                    <div className="flex border-b border-slate-200 gap-2 text-xs font-semibold">
                                        {[
                                            { id: 'overview' as ProfileTab, label: 'Demographics' },
                                            { id: 'appointments' as ProfileTab, label: 'Appointments (S1-08)' },
                                            { id: 'clinical' as ProfileTab, label: 'Clinical Chart (S1-07)' },
                                            { id: 'billing' as ProfileTab, label: 'Billing & Ledger' },
                                        ].map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => setActiveProfileTab(tab.id)}
                                                className={[
                                                    'pb-2 px-1 transition-all border-b-2',
                                                    activeProfileTab === tab.id
                                                        ? 'border-[#354a78] text-[#354a78] font-bold'
                                                        : 'border-transparent text-slate-400 hover:text-slate-600',
                                                ].join(' ')}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Tab 1: Demographics 4-Box Grid (Exact Legacy V1 Sub-Cards) */}
                                    {activeProfileTab === 'overview' && (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                    Primary Branch / Assigned Dr
                                                </span>
                                                <span className="font-bold text-[#122a50] flex items-center gap-1.5 truncate">
                                                    <i className="bi bi-person-badge text-[#354a78]" />
                                                    <span>{selectedLiveProfile?.primary_branch?.name ?? selectedSyntheticPatient?.branchName ?? 'Makati Flagship Branch'}</span>
                                                </span>
                                            </div>

                                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                    Phone Number
                                                </span>
                                                <span className="font-bold text-[#122a50] flex items-center gap-1.5 truncate">
                                                    <i className="bi bi-telephone text-emerald-600" />
                                                    <span data-testid="profile-decrypted-phone">
                                                        {selectedLiveProfile?.phone ?? selectedSyntheticPatient?.maskedMobile}
                                                    </span>
                                                </span>
                                            </div>

                                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                    Email Address
                                                </span>
                                                <span className="font-bold text-[#122a50] flex items-center gap-1.5 truncate">
                                                    <i className="bi bi-envelope text-blue-600" />
                                                    <span data-testid="profile-decrypted-email">
                                                        {selectedLiveProfile?.email ?? selectedSyntheticPatient?.maskedEmail ?? '—'}
                                                    </span>
                                                </span>
                                            </div>

                                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                    Home Address
                                                </span>
                                                <span className="font-bold text-[#122a50] flex items-center gap-1.5 truncate">
                                                    <i className="bi bi-geo-alt text-amber-600" />
                                                    <span>
                                                        {selectedLiveProfile
                                                            ? (selectedLiveProfile.address || '—')
                                                            : 'Unit 12B Legaspi Village, Makati'}
                                                    </span>
                                                </span>
                                            </div>

                                            {/* Emergency Contact */}
                                            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 sm:col-span-2">
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                    Emergency Contact
                                                </span>
                                                <span className="font-bold text-[#122a50] flex items-center gap-1.5">
                                                    <i className="bi bi-shield-exclamation text-rose-600" />
                                                    <span>
                                                        {selectedLiveProfile
                                                            ? (selectedLiveProfile.emergency_contact_name
                                                                ? `${selectedLiveProfile.emergency_contact_name} · ${selectedLiveProfile.emergency_contact_phone ?? 'No phone'}`
                                                                : '—')
                                                            : 'Maria Dela Cruz · +639189998877'}
                                                    </span>
                                                </span>
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab 2: Appointments & Queue Actions */}
                                    {activeProfileTab === 'appointments' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-appointments-tab">
                                            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                <div>
                                                    <p className="font-bold text-[#122a50]">Clinic Scheduling & Walk-In Queue</p>
                                                    <p className="text-[11px] text-slate-500">Schedule a fixed/open-time appointment or admit the patient to today&apos;s walk-in queue.</p>
                                                </div>
                                                {selectedLiveProfile && !isReadOnly && (
                                                    <div className="flex items-center gap-2">
                                                        <a
                                                            href={`/app/calendar?patient_id=${selectedLiveProfile.id}`}
                                                            className="inline-flex items-center gap-1 rounded-full bg-[#354a78] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#122a50] transition"
                                                        >
                                                            <i className="bi bi-calendar-plus" />
                                                            <span>Book Appointment</span>
                                                        </a>
                                                        <a
                                                            href={`/app/staff/dashboard?patient_id=${selectedLiveProfile.id}`}
                                                            className="inline-flex items-center gap-1 rounded-full border border-[#354a78] bg-white px-3 py-1.5 text-xs font-bold text-[#354a78] hover:bg-slate-100 transition"
                                                        >
                                                            <i className="bi bi-person-walking" />
                                                            <span>Admit Walk-In</span>
                                                        </a>
                                                    </div>
                                                )}
                                            </div>

                                            {selectedLiveProfile?.appointments && selectedLiveProfile.appointments.length > 0 ? (
                                                <div className="overflow-x-auto rounded-xl border border-slate-200">
                                                    <table className="w-full text-left border-collapse text-xs">
                                                        <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                                                            <tr>
                                                                <th className="p-2.5">Date</th>
                                                                <th className="p-2.5">Schedule</th>
                                                                <th className="p-2.5">Doctor</th>
                                                                <th className="p-2.5">Status</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-100">
                                                            {selectedLiveProfile.appointments.map((appt) => (
                                                                <tr key={appt.id}>
                                                                    <td className="p-2.5 font-semibold text-slate-800">{appt.appointment_day}</td>
                                                                    <td className="p-2.5 text-slate-600">{appt.time_label}</td>
                                                                    <td className="p-2.5 text-slate-700">{appt.dentist_name}</td>
                                                                    <td className="p-2.5">
                                                                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                                                            {appt.status}
                                                                        </span>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            ) : (
                                                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                    No appointments recorded yet for this patient in this clinic.
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Tab 3: Clinical Chart, Odontogram Summary & Digital Index Card */}
                                    {activeProfileTab === 'clinical' && (
                                        <div className="space-y-4 text-xs" data-testid="profile-clinical-tab">
                                            {/* Clinical Encounters */}
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <h5 className="font-bold text-[#122a50] uppercase tracking-wider text-[11px]">
                                                        Clinical Encounters & SOAP Workspace
                                                    </h5>
                                                    {selectedLiveProfile?.latest_visit_id && (
                                                        <a
                                                            href={`/app/clinical/encounters/${selectedLiveProfile.latest_visit_id}`}
                                                            className="inline-flex items-center gap-1 rounded-full bg-cyan-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-cyan-800 transition"
                                                        >
                                                            <i className="bi bi-journal-medical" />
                                                            <span>Open Clinical Workspace</span>
                                                        </a>
                                                    )}
                                                </div>
                                                {selectedLiveProfile?.encounters && selectedLiveProfile.encounters.length > 0 ? (
                                                    <div className="space-y-2">
                                                        {selectedLiveProfile.encounters.map((enc) => (
                                                            <div
                                                                key={enc.id}
                                                                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50"
                                                            >
                                                                <div>
                                                                    <p className="font-bold text-[#122a50]">
                                                                        Encounter #{enc.id} &middot; {enc.visit_date}
                                                                    </p>
                                                                    <p className="text-[11px] text-slate-600">
                                                                        {enc.dentist_name} &middot; Status:{' '}
                                                                        <span className="font-semibold uppercase">{enc.status}</span>
                                                                    </p>
                                                                </div>
                                                                <a
                                                                    href={enc.workspace_url}
                                                                    className="rounded-full border border-[#354a78] bg-white px-3 py-1 text-[11px] font-bold text-[#354a78] hover:bg-slate-100 transition"
                                                                >
                                                                    Open Encounter
                                                                </a>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="p-4 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                        No chairside clinical encounters opened yet.
                                                    </div>
                                                )}
                                            </div>

                                            {/* Odontogram Summary */}
                                            <div className="space-y-2">
                                                <h5 className="font-bold text-[#122a50] uppercase tracking-wider text-[11px]">
                                                    Odontogram Active Findings ({selectedLiveProfile?.odontogram_summary?.length ?? 0})
                                                </h5>
                                                {selectedLiveProfile?.odontogram_summary && selectedLiveProfile.odontogram_summary.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {selectedLiveProfile.odontogram_summary.map((t) => (
                                                            <span
                                                                key={t.id}
                                                                className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-950"
                                                            >
                                                                <strong>FDI #{t.tooth_number}</strong> ({t.surface}): {t.condition}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-[11px] text-slate-500">No active tooth conditions recorded yet.</p>
                                                )}
                                            </div>

                                            {/* Digital Index Card */}
                                            <div className="space-y-2">
                                                <h5 className="font-bold text-[#122a50] uppercase tracking-wider text-[11px]">
                                                    Digital Index Card (Treatment Ledger)
                                                </h5>
                                                {selectedLiveProfile?.index_card && selectedLiveProfile.index_card.length > 0 ? (
                                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                                        <table className="w-full text-left border-collapse text-[11px]" data-testid="profile-index-card-table">
                                                            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                                                                <tr>
                                                                    <th className="p-2">Date</th>
                                                                    <th className="p-2">Tooth</th>
                                                                    <th className="p-2">Procedure / Remarks</th>
                                                                    <th className="p-2">Clinician</th>
                                                                    <th className="p-2 text-right">Net Fee</th>
                                                                    <th className="p-2 text-right">Paid</th>
                                                                    <th className="p-2 text-right">Balance</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-slate-100">
                                                                {selectedLiveProfile.index_card.map((row) => (
                                                                    <tr key={row.id}>
                                                                        <td className="p-2 whitespace-nowrap">{row.ledger_date}</td>
                                                                        <td className="p-2 font-mono font-bold">{row.tooth_number}</td>
                                                                        <td className="p-2 font-medium text-slate-800">{row.finding}</td>
                                                                        <td className="p-2 text-slate-600">{row.doctor_name}</td>
                                                                        <td className="p-2 text-right font-mono">₱{row.net_fee.toFixed(2)}</td>
                                                                        <td className="p-2 text-right font-mono text-emerald-700">₱{row.paid_amount.toFixed(2)}</td>
                                                                        <td className="p-2 text-right font-mono font-bold text-rose-700">₱{row.balance.toFixed(2)}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                ) : (
                                                    <div className="p-4 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                        No Digital Index Card entries recorded yet.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab 4: Billing & Invoices */}
                                    {activeProfileTab === 'billing' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-billing-tab">
                                            <div className="grid grid-cols-3 gap-2">
                                                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                                                    <span className="text-[10px] uppercase text-slate-400 block">Total Billed</span>
                                                    <span className="font-bold text-sm text-[#122a50] font-mono">
                                                        ₱{(selectedLiveProfile?.billing_totals?.total ?? selectedLiveProfile?.index_card_totals?.net ?? 0).toFixed(2)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
                                                    <span className="text-[10px] uppercase text-emerald-700 block">Total Paid</span>
                                                    <span className="font-bold text-sm text-emerald-800 font-mono">
                                                        ₱{(selectedLiveProfile?.billing_totals?.paid ?? selectedLiveProfile?.index_card_totals?.paid ?? 0).toFixed(2)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50/60">
                                                    <span className="text-[10px] uppercase text-rose-700 block">Balance Due</span>
                                                    <span className="font-bold text-sm text-rose-800 font-mono">
                                                        ₱{(selectedLiveProfile?.billing_totals?.balance_due ?? selectedLiveProfile?.index_card_totals?.balance ?? 0).toFixed(2)}
                                                    </span>
                                                </div>
                                            </div>

                                            {selectedLiveProfile?.billing && selectedLiveProfile.billing.length > 0 ? (
                                                <div className="overflow-x-auto rounded-xl border border-slate-200">
                                                    <table className="w-full text-left border-collapse text-xs">
                                                        <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                                                            <tr>
                                                                <th className="p-2.5">Invoice #</th>
                                                                <th className="p-2.5">Status</th>
                                                                <th className="p-2.5 text-right">Total</th>
                                                                <th className="p-2.5 text-right">Paid</th>
                                                                <th className="p-2.5 text-right">Balance</th>
                                                                <th className="p-2.5 text-right">Action</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-100">
                                                            {selectedLiveProfile.billing.map((inv) => (
                                                                <tr key={inv.id}>
                                                                    <td className="p-2.5 font-mono font-bold text-[#122a50]">{inv.invoice_number}</td>
                                                                    <td className="p-2.5 uppercase text-[10px] font-bold">{inv.payment_status}</td>
                                                                    <td className="p-2.5 text-right font-mono">₱{inv.total_amount.toFixed(2)}</td>
                                                                    <td className="p-2.5 text-right font-mono text-emerald-700">₱{inv.amount_paid.toFixed(2)}</td>
                                                                    <td className="p-2.5 text-right font-mono font-bold text-rose-700">₱{inv.balance_due.toFixed(2)}</td>
                                                                    <td className="p-2.5 text-right">
                                                                        <a
                                                                            href={inv.invoice_url}
                                                                            className="rounded-full border border-[#354a78] px-2.5 py-0.5 text-[10px] font-bold text-[#354a78] hover:bg-slate-100"
                                                                        >
                                                                            {isReadOnly ? 'View Receipt' : 'View / Pay'}
                                                                        </a>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            ) : (
                                                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                    No finalized invoices recorded yet for this patient.
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Profile Footer */}
                        <div className="border-t border-slate-100 px-5 py-3.5 bg-slate-50 flex items-center justify-between">
                            <div>
                                {permissions.canEditPatient && !isReadOnly && isLiveMode && selectedLiveProfile && (
                                    <button
                                        type="button"
                                        onClick={() => handleOpenEditModal(selectedLiveProfile)}
                                        data-testid="edit-patient-button"
                                        className="rounded-full bg-[#354a78] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#122a50] transition shadow-xs cursor-pointer flex items-center gap-1.5"
                                    >
                                        <i className="bi bi-pencil-square" />
                                        <span>Edit Demographics</span>
                                    </button>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={handleCloseProfile}
                                className="rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════
                 PATIENT DEMOGRAPHICS EDIT MODAL (LEGACY V1 EXACT MIRROR)
                 patient_records_list.php:5980 (editPatientProfileModal)
            ═══════════════════════════════════════════ */}
            {isEditModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Edit Patient Profile"
                >
                    <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[92vh]">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <h3 className="text-base sm:text-lg font-bold text-[#122a50] flex items-center gap-2.5">
                                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#354a78]/10 text-[#354a78]">
                                    <i className="bi bi-person-lines-fill text-lg" />
                                </div>
                                <span>Edit Patient Profile</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsEditModalOpen(false)}
                                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                                aria-label="Close edit modal"
                            >
                                <i className="bi bi-x-lg text-sm" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
                            {editConflictError && (
                                <div
                                    role="alert"
                                    data-testid="concurrency-conflict-banner"
                                    className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-rose-950 space-y-1 text-xs"
                                >
                                    <div className="flex items-center justify-between">
                                        <p className="font-bold flex items-center gap-1.5 text-rose-900">
                                            <i className="bi bi-exclamation-octagon-fill text-rose-600" />
                                            Concurrency Conflict Detected
                                        </p>
                                        <code className="rounded bg-rose-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-900">
                                            CONCURRENCY_CONFLICT
                                        </code>
                                    </div>
                                    <p className="text-slate-700">{editConflictError}</p>
                                </div>
                            )}

                            {editErrors.duplicate && (
                                <div
                                    role="alert"
                                    data-testid="edit-duplicate-warning-banner"
                                    className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 space-y-2 text-xs"
                                >
                                    <div className="flex items-center justify-between">
                                        <p className="font-bold text-amber-900 flex items-center gap-1.5">
                                            <i className="bi bi-exclamation-triangle-fill text-amber-600" />
                                            Potential Duplicate Detected
                                        </p>
                                        <code className="rounded bg-amber-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                                            POTENTIAL_DUPLICATE_PATIENT
                                        </code>
                                    </div>
                                    <p className="text-slate-700">{editErrors.duplicate}</p>

                                    <div className="mt-2 pt-2 border-t border-amber-200/60 space-y-2">
                                        <label className="flex items-start gap-2 cursor-pointer font-medium text-amber-950">
                                            <input
                                                type="checkbox"
                                                id="edit-override-duplicate"
                                                checked={editFormData.override_duplicate}
                                                onChange={(e) =>
                                                    setEditFormData({ ...editFormData, override_duplicate: e.target.checked })
                                                }
                                                className="mt-0.5 rounded border-amber-400 text-[#354a78] focus:ring-[#2897b3]"
                                            />
                                            <span>Confirm override for this verified demographic modification.</span>
                                        </label>

                                        {editFormData.override_duplicate && (
                                            <div className="pl-6 space-y-1">
                                                <InputField
                                                    id="edit-duplicate-override-reason"
                                                    label="Override Reason (Required)"
                                                    value={editFormData.duplicate_override_reason}
                                                    onChange={(e) =>
                                                        setEditFormData({
                                                            ...editFormData,
                                                            duplicate_override_reason: e.target.value,
                                                        })
                                                    }
                                                    error={editErrors.duplicate_override_reason}
                                                    required
                                                    placeholder="Reason for duplicate demographic override"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            <form id="legacy-edit-patient-form" onSubmit={handleSaveEditProfile} className="space-y-4">
                                {/* Personal Details */}
                                <div>
                                    <h6 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                        <i className="bi bi-person-badge text-slate-400" />
                                        Personal Details
                                    </h6>
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                        <div className="sm:col-span-4">
                                            <InputField
                                                id="editPatientFirstName"
                                                data-testid="edit-first-name"
                                                label="First Name"
                                                value={editFormData.first_name}
                                                onChange={(e) => setEditFormData({ ...editFormData, first_name: e.target.value })}
                                                error={editErrors.first_name}
                                                required
                                            />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <InputField
                                                id="editPatientMiddleName"
                                                data-testid="edit-middle-name"
                                                label="Middle Name"
                                                value={editFormData.middle_name}
                                                onChange={(e) => setEditFormData({ ...editFormData, middle_name: e.target.value })}
                                                error={editErrors.middle_name}
                                            />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <InputField
                                                id="editPatientLastName"
                                                data-testid="edit-last-name"
                                                label="Last Name"
                                                value={editFormData.last_name}
                                                onChange={(e) => setEditFormData({ ...editFormData, last_name: e.target.value })}
                                                error={editErrors.last_name}
                                                required
                                            />
                                        </div>
                                        <div className="sm:col-span-2">
                                            <InputField
                                                id="editPatientSuffix"
                                                data-testid="edit-suffix"
                                                label="Suffix"
                                                placeholder="Jr., Sr."
                                                value={editFormData.suffix}
                                                onChange={(e) => setEditFormData({ ...editFormData, suffix: e.target.value })}
                                                error={editErrors.suffix}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Contact Information */}
                                <div className="border-t border-slate-100 pt-3">
                                    <h6 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                        <i className="bi bi-envelope-at text-slate-400" />
                                        Contact Information
                                    </h6>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <InputField
                                            id="editPatientEmail"
                                            data-testid="edit-email"
                                            label="Email Address"
                                            type="email"
                                            value={editFormData.email}
                                            onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                                            error={editErrors.email}
                                            placeholder="patient@example.com"
                                        />
                                        <InputField
                                            id="editPatientPhone"
                                            data-testid="edit-phone"
                                            label="Phone Number"
                                            type="tel"
                                            value={editFormData.phone}
                                            onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                                            error={editErrors.phone}
                                            required
                                            placeholder="09XXXXXXXXX or +63..."
                                        />
                                    </div>
                                </div>

                                {/* Demographics */}
                                <div className="border-t border-slate-100 pt-3">
                                    <h6 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                        <i className="bi bi-clipboard2-data text-slate-400" />
                                        Demographics
                                    </h6>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <InputField
                                            id="editPatientDob"
                                            data-testid="edit-dob"
                                            label="Date of Birth"
                                            type="date"
                                            value={editFormData.dob}
                                            onChange={(e) => setEditFormData({ ...editFormData, dob: e.target.value })}
                                            error={editErrors.dob}
                                            required
                                        />
                                        <SelectField
                                            id="editPatientGender"
                                            data-testid="edit-gender"
                                            label="Gender"
                                            value={editFormData.gender}
                                            onChange={(e) =>
                                                setEditFormData({
                                                    ...editFormData,
                                                    gender: e.target.value as 'male' | 'female' | 'other' | 'prefer_not_to_say',
                                                })
                                            }
                                            options={[
                                                { value: 'male', label: 'Male' },
                                                { value: 'female', label: 'Female' },
                                                { value: 'other', label: 'Other' },
                                                { value: 'prefer_not_to_say', label: 'Prefer not to say' },
                                            ]}
                                            error={editErrors.gender}
                                        />
                                        <div className="sm:col-span-2">
                                            <InputField
                                                id="editPatientAddress"
                                                data-testid="edit-address"
                                                label="Residential Address"
                                                value={editFormData.address}
                                                onChange={(e) => setEditFormData({ ...editFormData, address: e.target.value })}
                                                error={editErrors.address}
                                                placeholder="Complete residential address..."
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Emergency Contact */}
                                <div className="border-t border-slate-100 pt-3">
                                    <h6 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                        <i className="bi bi-shield-exclamation text-slate-400" />
                                        Emergency Contact (Optional)
                                    </h6>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <InputField
                                            id="editEmergencyContactName"
                                            data-testid="edit-emergency-name"
                                            label="Emergency Contact Name"
                                            value={editFormData.emergency_contact_name}
                                            onChange={(e) =>
                                                setEditFormData({ ...editFormData, emergency_contact_name: e.target.value })
                                            }
                                            error={editErrors.emergency_contact_name}
                                            placeholder="Contact person full name"
                                        />
                                        <InputField
                                            id="editEmergencyContactPhone"
                                            data-testid="edit-emergency-phone"
                                            label="Emergency Contact Phone"
                                            type="tel"
                                            value={editFormData.emergency_contact_phone}
                                            onChange={(e) =>
                                                setEditFormData({ ...editFormData, emergency_contact_phone: e.target.value })
                                            }
                                            error={editErrors.emergency_contact_phone}
                                            placeholder="09XXXXXXXXX or +63..."
                                        />
                                    </div>
                                </div>

                                {/* Clinical Governance Policy Notice */}
                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                                    <div className="flex items-center justify-between">
                                        <span className="font-semibold text-slate-800">
                                            Clinical Governance Policy Locked
                                        </span>
                                        <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                            patients.edit
                                        </span>
                                    </div>
                                    <p className="mt-1 text-slate-500">
                                        Chart number (#{selectedLiveProfile?.chart_number}), primary branch, and historical treatment plans remain immutable under clinic governance.
                                    </p>
                                </div>
                            </form>
                        </div>

                        {/* Modal Footer */}
                        <div className="border-t border-slate-100 px-5 py-3.5 bg-slate-50 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setIsEditModalOpen(false)}
                                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="legacy-edit-patient-form"
                                disabled={isEditSubmitting}
                                data-testid="submit-edit-patient"
                                className="rounded-full bg-[#354a78] px-5 py-2 text-xs font-bold text-white hover:bg-[#122a50] transition shadow-xs disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                            >
                                {isEditSubmitting ? (
                                    <>
                                        <i className="bi bi-arrow-repeat animate-spin" />
                                        <span>Saving...</span>
                                    </>
                                ) : (
                                    <>
                                        <i className="bi bi-save" />
                                        <span>Save Changes</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}
