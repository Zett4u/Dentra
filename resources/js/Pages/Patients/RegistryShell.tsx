import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import type {
    DirectoryPatientRecord,
    DirectoryTabCounts,
    EligibleDoctorOption,
    MasterActivityFeedEvent,
    PaginatedResponse,
    PatientActivityTimelineEvent,
    PatientProfileRecord,
    PatientRegistryPermissions,
    SharedInertiaProps,
    SyntheticPatientRecord,
} from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Button } from '@/Components/ui/Button';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import type { SortingState } from '@tanstack/react-table';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { MobileCardsSkeleton } from '@/Components/ui/ModuleSkeletons';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar, type TableToolbarFilterBadge, type TableToolbarSelectFilter } from '@/Components/ui/TableToolbar';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';
import { MobilePatientCard } from '@/Pages/Patients/Components/MobilePatientCard';
import { useIsMobile } from '@/hooks/useIsMobile';
import { getCsrfToken } from '@/lib/csrf';
import { formatPeso } from '@/lib/formatPeso';
import { safeJson } from '@/lib/httpErrors';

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
        assignment?: string;
        doctor_id?: number | null;
    };
    tabCounts?: DirectoryTabCounts;
    eligibleDoctors?: EligibleDoctorOption[];
    actorRole?: string;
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
type DirectoryDisplayMode = 'card' | 'list';
type AssignmentTab = 'all' | 'assigned' | 'unassigned' | 'my_patients';
const DIRECTORY_DISPLAY_MODE_KEY = 'dentra.patients.directory.displayMode';
type ProfileTab = 'overview' | 'appointments' | 'package' | 'clinical' | 'billing' | 'documents' | 'timeline';
type ActivityFilter = 'all' | 'services' | 'transfers' | 'visits';

type TablePatientRow = (DirectoryPatientRecord & { __type: 'live' }) | (SyntheticPatientRecord & { __type: 'synthetic' });

function getCsrfHeaders(): Record<string, string> {
    const token = getCsrfToken();
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    };
    if (token) {
        headers['X-CSRF-TOKEN'] = token;
        headers['X-XSRF-TOKEN'] = token;
    }
    return headers;
}

export default function RegistryShell({
    auth,
    tenant,
    branch,
    capabilities: directCapabilities,
    navigation,
    effectiveAccess: directEffectiveAccess,
    shellMetadata,
    permissions,
    patients,
    filters,
    tabCounts,
    eligibleDoctors = [],
    actorRole,
    flash: directFlash,
}: RegistryShellPageProps) {
    const page = usePage<RegistryShellPageProps>();
    const flash = directFlash ?? page?.props?.flash;
    const resolvedEffectiveAccess =
        directEffectiveAccess ?? page?.props?.effectiveAccess ?? navigation?.effective_access ?? null;
    const resolvedCapabilities = directCapabilities ?? page?.props?.capabilities ?? {};

    const isLiveMode = Boolean(patients && !shellMetadata?.isSyntheticShell);
    const effectiveRole = actorRole ?? tenant?.role ?? auth?.user?.role ?? 'staff';
    const currentUserId = auth?.user?.id ?? 0;
    const isMobile = useIsMobile(768);

    const [searchQuery, setSearchQuery] = useState(filters?.search ?? '');
    const [assignmentTab, setAssignmentTab] = useState<AssignmentTab>(
        (filters?.assignment as AssignmentTab) || 'all'
    );
    const [doctorFilterId, setDoctorFilterId] = useState<string>(
        filters?.doctor_id ? String(filters.doctor_id) : ''
    );
    const [viewMode, setViewMode] = useState<ViewMode>('normal');
    const [displayMode, setDisplayMode] = useState<DirectoryDisplayMode>(() => {
        if (typeof window === 'undefined') return 'card';
        try {
            const saved = window.localStorage.getItem(DIRECTORY_DISPLAY_MODE_KEY);
            return saved === 'list' ? 'list' : 'card';
        } catch {
            return 'card';
        }
    });
    const [directorySorting, setDirectorySorting] = useState<SortingState>([]);
    const handleDisplayModeChange = useCallback((nextMode: DirectoryDisplayMode) => {
        setDisplayMode(nextMode);
        if (typeof window !== 'undefined') {
            try {
                window.localStorage.setItem(DIRECTORY_DISPLAY_MODE_KEY, nextMode);
            } catch {
                // Ignore storage errors in restricted environments
            }
        }
    }, []);
    const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>('overview');
    const [directoryActionNotice, setDirectoryActionNotice] = useState<string | null>(null);

    const [registrationModalOpen, setRegistrationModalOpen] = useState(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            return params.get('action') === 'register' || params.get('register') === '1';
        }
        return false;
    });

    // Profile Modal State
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
        birth_year: '',
        gender: 'female' as 'male' | 'female' | 'other' | 'prefer_not_to_say',
        occupation: '',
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

    // Edit Patient Demographics State
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editFormData, setEditFormData] = useState({
        first_name: '',
        middle_name: '',
        last_name: '',
        suffix: '',
        dob: '',
        birth_year: '',
        gender: 'female' as 'male' | 'female' | 'other' | 'prefer_not_to_say',
        occupation: '',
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

    // Assign / Transfer / Release Modal State
    type DoctorActionMode = 'assign' | 'transfer' | 'release';
    const [doctorModalMode, setDoctorModalMode] = useState<DoctorActionMode | null>(null);
    const [doctorActionTarget, setDoctorActionTarget] = useState<{
        id: number;
        name: string;
        chart_number: string;
        assigned_doctor_id: number | null;
        assigned_doctor_name: string | null;
    } | null>(null);
    const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
    const [doctorActionReason, setDoctorActionReason] = useState('');
    const [doctorActionError, setDoctorActionError] = useState<string | null>(null);
    const [isDoctorActionSubmitting, setIsDoctorActionSubmitting] = useState(false);

    // Master Activity Feed Modal State
    const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
    const [masterFeedEvents, setMasterFeedEvents] = useState<MasterActivityFeedEvent[]>([]);
    const [masterFeedFilter, setMasterFeedFilter] = useState<ActivityFilter>('all');
    const [masterFeedSearch, setMasterFeedSearch] = useState('');
    const [isMasterFeedLoading, setIsMasterFeedLoading] = useState(false);
    const [masterFeedError, setMasterFeedError] = useState<string | null>(null);

    // Per-Patient Timeline State
    const [patientTimeline, setPatientTimeline] = useState<PatientActivityTimelineEvent[]>([]);
    const [patientTimelineFilter, setPatientTimelineFilter] = useState<ActivityFilter>('all');
    const [isPatientTimelineLoading, setIsPatientTimelineLoading] = useState(false);
    const [patientTimelineError, setPatientTimelineError] = useState<string | null>(null);

    // Medical Alerts Inline Editor State
    const [isMedicalAlertsModalOpen, setIsMedicalAlertsModalOpen] = useState(false);
    const [medicalAlertsForm, setMedicalAlertsForm] = useState({
        allergies_summary: '',
        medical_alerts_summary: '',
    });
    const [isSavingMedicalAlerts, setIsSavingMedicalAlerts] = useState(false);
    const [medicalAlertsError, setMedicalAlertsError] = useState<string | null>(null);

    useEffect(() => {
        const hash = (formErrors as Record<string, string | undefined>).duplicate_candidate_hash;
        if (hash && hash !== formData.duplicate_candidate_hash) {
            setFormData('duplicate_candidate_hash', hash);
        }
    }, [formErrors, formData.duplicate_candidate_hash, setFormData]);

    const isReadOnly = Boolean(
        resolvedEffectiveAccess?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canCreatePatient = permissions.canCreatePatient && !isReadOnly;
    const canModifyAssignments = isLiveMode && !isReadOnly && permissions.canEditPatient;
    const canEditMedicalAlerts = Boolean(permissions.canEditMedicalAlerts) && !isReadOnly && isLiveMode;
    const hasPackagesModuleAccess = resolvedEffectiveAccess?.modules?.packages ?? true;
    const canUsePackagesModule = !isReadOnly && hasPackagesModuleAccess;
    const isSoloPracticeAdmin = Boolean(
        (resolvedEffectiveAccess?.is_admin || tenant?.role === 'admin' || tenant?.role === 'org_owner') &&
        (resolvedEffectiveAccess?.operations_mode === 'solo_practice' || tenant?.operations_mode === 'solo_practice')
    );
    const canAccessClinical = isSoloPracticeAdmin || (resolvedEffectiveAccess
        ? Boolean(resolvedEffectiveAccess.modules?.dcc && resolvedEffectiveAccess.actions?.clinical_read)
        : Boolean(resolvedCapabilities['clinical_records.read']));
    const canAccessBilling = resolvedEffectiveAccess
        ? Boolean(resolvedEffectiveAccess.modules?.billing)
        : Object.keys(resolvedCapabilities).length > 0
            ? Boolean(
                resolvedCapabilities['billing.view'] ||
                resolvedCapabilities['billing.write'] ||
                resolvedCapabilities['billing.process_payment']
            )
            : true;

    const navigateDirectoryFilters = useCallback(
        (nextSearch: string, nextAssignment: AssignmentTab, nextDoctorId: string) => {
            if (!isLiveMode) return;
            router.get(
                '/app/patients',
                {
                    search: nextSearch || undefined,
                    assignment: nextAssignment !== 'all' ? nextAssignment : undefined,
                    doctor_id: nextDoctorId ? nextDoctorId : undefined,
                    per_page: patients?.per_page || undefined,
                },
                {
                    preserveState: true,
                    preserveScroll: true,
                    replace: true,
                    only: ['patients', 'filters', 'tabCounts'],
                }
            );
        },
        [isLiveMode, patients?.per_page]
    );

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
            navigateDirectoryFilters(searchQuery, assignmentTab, doctorFilterId);
        }, 350);

        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }
        };
    }, [searchQuery, assignmentTab, doctorFilterId, isLiveMode, navigateDirectoryFilters]);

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

        if (!shellMetadata?.isSyntheticShell) {
            return [];
        }

        // Explicit synthetic UI demonstration fallback only when isSyntheticShell is true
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

    const fetchLiveProfileById = useCallback(async (patientId: number) => {
        setSelectedSyntheticPatient(null);
        setSelectedLiveProfile(null);
        setIsProfileLoading(true);
        setProfileError(null);

        try {
            const response = await fetch(`/app/patients/${patientId}`, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            const parsed = await safeJson<{ patient?: PatientProfileRecord; message?: string }>(response);
            if (!parsed.ok || !parsed.data?.patient) {
                throw new Error(parsed.errorMessage || `Unable to load patient profile (HTTP ${parsed.status})`);
            }

            setSelectedLiveProfile(parsed.data.patient);
        } catch (err: unknown) {
            setProfileError(err instanceof Error ? err.message : 'Error fetching patient profile.');
        } finally {
            setIsProfileLoading(false);
        }
    }, []);

    // Auto-open Patient Profile modal when deep-linked via ?patient_id=X&tab=Y
    const hasAutoOpenedFromQuery = useRef(false);
    useEffect(() => {
        if (!isLiveMode || hasAutoOpenedFromQuery.current || typeof window === 'undefined') {
            return;
        }
        const params = new URLSearchParams(window.location.search);
        const patientIdParam = params.get('patient_id');
        if (!patientIdParam) return;
        const parsedId = Number(patientIdParam);
        if (!Number.isFinite(parsedId) || parsedId <= 0) return;

        hasAutoOpenedFromQuery.current = true;
        const rawTab = (params.get('tab') || 'overview').toLowerCase();
        const tabMap: Record<string, string> = {
            overview: 'overview',
            appointments: 'appointments',
            package: 'package',
            packages: 'package',
            clinical: 'ledger',
            ledger: 'ledger',
            billing: 'billing',
            invoices: 'billing',
            documents: 'documents',
            timeline: 'timeline',
            activity: 'timeline',
        };
        const targetTab = tabMap[rawTab] ?? 'overview';
        if (typeof router?.visit === 'function') {
            router.visit(`/app/patients/${parsedId}?tab=${targetTab}`);
        }
    }, [isLiveMode]);

    // Open Profile Handler
    const handleOpenProfile = async (row: TablePatientRow, initialTab: ProfileTab = 'overview') => {
        const tabMap: Record<string, string> = {
            overview: 'overview',
            appointments: 'appointments',
            package: 'package',
            packages: 'package',
            clinical: 'ledger',
            ledger: 'ledger',
            billing: 'billing',
            invoices: 'billing',
            documents: 'documents',
            timeline: 'timeline',
            activity: 'timeline',
        };
        const targetTab = tabMap[initialTab] ?? 'overview';

        if (row.__type === 'live') {
            if (typeof router?.visit === 'function') {
                router.visit(`/app/patients/${row.id}?tab=${targetTab}`);
                return;
            }
            // Fallback for test environments without Inertia router.visit
            void fetchLiveProfileById(row.id);
            setActiveProfileTab(initialTab);
            setIsProfileModalOpen(true);
            return;
        }

        setActiveProfileTab(initialTab);
        setIsProfileModalOpen(true);
        setEditSuccessNotice(null);
        setPatientTimeline([]);
        setPatientTimelineError(null);

        setSelectedLiveProfile(null);
        setSelectedSyntheticPatient(row);
        setIsProfileLoading(false);
        setProfileError(null);
    };

    const handleCloseProfile = () => {
        setIsProfileModalOpen(false);
        setSelectedLiveProfile(null);
        setSelectedSyntheticPatient(null);
        setProfileError(null);
        setEditSuccessNotice(null);
        setIsMedicalAlertsModalOpen(false);
    };

    // Load Patient Timeline when Timeline tab is active
    const fetchPatientTimeline = useCallback(async (patientId: number, filter: ActivityFilter) => {
        setIsPatientTimelineLoading(true);
        setPatientTimelineError(null);
        try {
            const params = new URLSearchParams();
            if (filter !== 'all') params.set('filter', filter);
            const qs = params.toString();
            const res = await fetch(`/app/patients/${patientId}/activity${qs ? `?${qs}` : ''}`, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            const parsed = await safeJson<{ activity?: PatientActivityTimelineEvent[]; message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Unable to load patient activity (HTTP ${parsed.status})`);
            }
            setPatientTimeline(Array.isArray(parsed.data?.activity) ? parsed.data.activity : []);
        } catch (err: unknown) {
            setPatientTimelineError(err instanceof Error ? err.message : 'Error loading timeline.');
        } finally {
            setIsPatientTimelineLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isProfileModalOpen && activeProfileTab === 'timeline' && selectedLiveProfile) {
            fetchPatientTimeline(selectedLiveProfile.id, patientTimelineFilter);
        }
    }, [isProfileModalOpen, activeProfileTab, selectedLiveProfile, patientTimelineFilter, fetchPatientTimeline]);

    // Master Clinic Activity Feed loader
    const fetchMasterFeed = useCallback(async (filter: ActivityFilter, search: string) => {
        setIsMasterFeedLoading(true);
        setMasterFeedError(null);
        try {
            const params = new URLSearchParams();
            params.set('filter', filter);
            if (search.trim()) params.set('search', search.trim());
            const res = await fetch(`/app/patients/activity-feed?${params.toString()}`, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            const parsed = await safeJson<{ events?: MasterActivityFeedEvent[]; message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Unable to load clinic activity feed (HTTP ${parsed.status})`);
            }
            setMasterFeedEvents(Array.isArray(parsed.data?.events) ? parsed.data.events : []);
        } catch (err: unknown) {
            setMasterFeedError(err instanceof Error ? err.message : 'Error fetching activity feed.');
        } finally {
            setIsMasterFeedLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isActivityModalOpen && isLiveMode) {
            fetchMasterFeed(masterFeedFilter, masterFeedSearch);
        }
    }, [isActivityModalOpen, isLiveMode, masterFeedFilter, masterFeedSearch, fetchMasterFeed]);

    useEffect(() => {
        const hasOpenModal =
            isMedicalAlertsModalOpen ||
            Boolean(doctorModalMode) ||
            isEditModalOpen ||
            isActivityModalOpen ||
            registrationModalOpen ||
            isProfileModalOpen;
        if (!hasOpenModal) return;

        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (isMedicalAlertsModalOpen) {
                setIsMedicalAlertsModalOpen(false);
                return;
            }
            if (doctorModalMode) {
                setDoctorModalMode(null);
                return;
            }
            if (isEditModalOpen) {
                setIsEditModalOpen(false);
                return;
            }
            if (isActivityModalOpen) {
                setIsActivityModalOpen(false);
                return;
            }
            if (registrationModalOpen) {
                setRegistrationModalOpen(false);
                return;
            }
            if (isProfileModalOpen) {
                handleCloseProfile();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [
        isMedicalAlertsModalOpen,
        doctorModalMode,
        isEditModalOpen,
        isActivityModalOpen,
        registrationModalOpen,
        isProfileModalOpen,
    ]);

    // Doctor Assignment / Transfer / Release Modal Openers
    const openDoctorActionModal = (
        mode: DoctorActionMode,
        target: {
            id: number;
            name: string;
            chart_number: string;
            assigned_doctor_id: number | null;
            assigned_doctor_name: string | null;
        }
    ) => {
        setDoctorModalMode(mode);
        setDoctorActionTarget(target);
        setDoctorActionReason('');
        setDoctorActionError(null);

        if (mode === 'assign') {
            if (effectiveRole === 'doctor') {
                setSelectedDoctorId(String(currentUserId));
            } else {
                setSelectedDoctorId(eligibleDoctors[0] ? String(eligibleDoctors[0].id) : '');
            }
        } else if (mode === 'transfer') {
            const otherDoc = eligibleDoctors.find((d) => d.id !== target.assigned_doctor_id);
            setSelectedDoctorId(otherDoc ? String(otherDoc.id) : '');
        } else {
            setSelectedDoctorId('');
        }
    };

    const handleSubmitDoctorAction = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!doctorActionTarget || !doctorModalMode) return;

        setIsDoctorActionSubmitting(true);
        setDoctorActionError(null);

        try {
            const endpoint =
                doctorModalMode === 'assign'
                    ? `/app/patients/${doctorActionTarget.id}/assign-doctor`
                    : doctorModalMode === 'transfer'
                        ? `/app/patients/${doctorActionTarget.id}/transfer-doctor`
                        : `/app/patients/${doctorActionTarget.id}/release-doctor`;

            const payload =
                doctorModalMode === 'release'
                    ? { reason: doctorActionReason }
                    : { doctor_id: Number(selectedDoctorId), reason: doctorActionReason || undefined };

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: JSON.stringify(payload),
            });

            const parsed = await safeJson<{ message?: string; errors?: Record<string, string[] | string> }>(res);
            if (!parsed.ok) {
                setDoctorActionError(parsed.errorMessage || `Action failed (HTTP ${parsed.status}).`);
                return;
            }

            const msg = parsed.data?.message || 'Doctor assignment updated.';
            setDirectoryActionNotice(msg);
            if (selectedLiveProfile && selectedLiveProfile.id === doctorActionTarget.id) {
                setEditSuccessNotice(msg);
                await fetchLiveProfileById(doctorActionTarget.id);
            }
            setDoctorModalMode(null);
            setDoctorActionTarget(null);
            router.reload({ only: ['patients', 'tabCounts', 'filters'] });
        } catch (err: unknown) {
            setDoctorActionError(err instanceof Error ? err.message : 'Network error submitting request.');
        } finally {
            setIsDoctorActionSubmitting(false);
        }
    };

    const handleOpenEditModal = (profile: PatientProfileRecord | null) => {
        if (!profile) return;
        setEditFormData({
            first_name: profile.first_name || '',
            middle_name: profile.middle_name || '',
            last_name: profile.last_name || '',
            suffix: profile.suffix || '',
            dob: profile.date_of_birth && profile.date_of_birth !== 'N/A' ? profile.date_of_birth : '',
            birth_year: profile.birth_year ? String(profile.birth_year) : '',
            gender: (profile.gender as 'male' | 'female' | 'other' | 'prefer_not_to_say') || 'female',
            occupation: profile.occupation || '',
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
            const res = await fetch(`/app/patients/${selectedLiveProfile.id}`, {
                method: 'PATCH',
                headers: getCsrfHeaders(),
                body: JSON.stringify(editFormData),
            });

            const parsed = await safeJson<{
                patient?: PatientProfileRecord;
                message?: string;
                errors?: Record<string, string[] | string>;
            }>(res);

            if (parsed.status === 409) {
                setEditConflictError(
                    parsed.errorMessage || 'CONCURRENCY_CONFLICT: This patient profile was modified by another staff member while you were editing. Please refresh to see the latest information before applying your changes.'
                );
                return;
            }

            if (!parsed.ok) {
                if (parsed.data?.errors) {
                    const formatted = Object.fromEntries(
                        Object.entries(parsed.data.errors).map(([k, v]) => [k, Array.isArray(v) ? (v[0] ?? '') : String(v)])
                    );
                    setEditErrors(formatted);
                    const candidateHash = formatted.duplicate_candidate_hash ?? '';
                    if (candidateHash) {
                        setEditFormData((prev) => ({
                            ...prev,
                            duplicate_candidate_hash: candidateHash,
                        }));
                    }
                } else {
                    setEditConflictError(parsed.errorMessage || 'Failed to update patient demographic record.');
                }
                return;
            }

            if (parsed.data?.patient) {
                setSelectedLiveProfile(parsed.data.patient);
            }
            const successMsg = parsed.data?.message || 'Patient profile updated successfully.';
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

    const handleSaveMedicalAlerts = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedLiveProfile) return;

        setIsSavingMedicalAlerts(true);
        setMedicalAlertsError(null);

        try {
            const res = await fetch(`/app/patients/${selectedLiveProfile.id}/medical-alerts`, {
                method: 'PATCH',
                headers: getCsrfHeaders(),
                body: JSON.stringify(medicalAlertsForm),
            });
            const parsed = await safeJson<{ patient?: PatientProfileRecord; message?: string }>(res);
            if (!parsed.ok) {
                setMedicalAlertsError(parsed.errorMessage || `Unable to save medical alerts (HTTP ${parsed.status}).`);
                return;
            }
            if (parsed.data?.patient) {
                setSelectedLiveProfile(parsed.data.patient);
            }
            setEditSuccessNotice(parsed.data?.message || 'Medical alerts updated cleanly.');
            setIsMedicalAlertsModalOpen(false);
        } catch (err: unknown) {
            setMedicalAlertsError(err instanceof Error ? err.message : 'Network error saving medical alerts.');
        } finally {
            setIsSavingMedicalAlerts(false);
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
                    router.reload({ only: ['patients', 'tabCounts'] });
                }
            },
        });
    };

    const activeProfileName = selectedLiveProfile?.full_name_formatted ?? selectedSyntheticPatient?.fullNameFormatted ?? 'Patient';

    const directoryTabs: Array<{ id: AssignmentTab; label: React.ReactNode; count: number | undefined; ariaLabel?: string }> = useMemo(() => ([
        { id: 'all', label: 'All', count: tabCounts?.all, ariaLabel: 'All' },
        { id: 'assigned', label: 'Assign', count: tabCounts?.assigned, ariaLabel: 'Assign' },
        { id: 'unassigned', label: 'Unassign', count: tabCounts?.unassigned, ariaLabel: 'Unassign' },
    ]), [tabCounts]);

    const directoryFilterBadges = useMemo<TableToolbarFilterBadge[]>(() => {
        if (!isLiveMode) return [];
        return directoryTabs.map((tab) => ({
            key: tab.id,
            label: tab.label,
            count: tab.count,
            ariaLabel: tab.ariaLabel,
            active: assignmentTab === tab.id,
            testId: `directory-tab-${tab.id}`,
            onClick: () => {
                setAssignmentTab(tab.id);
                if (tab.id === 'unassigned') {
                    setDoctorFilterId('');
                }
            },
        }));
    }, [isLiveMode, directoryTabs, assignmentTab]);

    const doctorToolbarFilters = useMemo<TableToolbarSelectFilter[]>(() => {
        if (!isLiveMode || eligibleDoctors.length === 0) return [];
        return [
            {
                key: 'doctor',
                label: 'Filter by assigned doctor',
                value: doctorFilterId,
                allLabel: 'All Doctors',
                testId: 'doctor-filter-select',
                options: eligibleDoctors.map((doc) => ({
                    value: String(doc.id),
                    label: doc.name,
                })),
                onChange: (val) => {
                    setDoctorFilterId(val);
                    if (val && assignmentTab === 'unassigned') {
                        setAssignmentTab('assigned');
                    }
                },
            },
        ];
    }, [isLiveMode, eligibleDoctors, doctorFilterId, assignmentTab]);

    const registryActionButtons = useMemo(() => (
        <div className="grid grid-cols-2 sm:flex sm:w-auto sm:items-center gap-2 w-full">
            {isLiveMode && (
                <button
                    type="button"
                    data-testid="open-master-activity-feed-button"
                    onClick={() => setIsActivityModalOpen(true)}
                    className="inline-flex min-h-[38px] sm:min-h-9 items-center justify-center gap-1.5 rounded-xl sm:rounded-full border border-[#122a50] bg-white px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold text-[#122a50] hover:bg-slate-50 transition shadow-2xs cursor-pointer whitespace-nowrap w-full sm:w-auto"
                >
                    <i className="bi bi-clock-history shrink-0" />
                    <span>All Activity Logs</span>
                </button>
            )}

            {/* + Patient Registration Button */}
            <button
                type="button"
                disabled={!canCreatePatient}
                title="Add Patient"
                onClick={() => {
                    clearErrors();
                    setRegistrationModalOpen(true);
                }}
                data-testid="add-patient-button"
                className={`inline-flex min-h-[38px] sm:min-h-9 items-center justify-center gap-1.5 rounded-xl sm:rounded-full bg-[#122a50] px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold text-white hover:bg-[#1a3a6c] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap w-full sm:w-auto ${!isLiveMode ? 'col-span-2 sm:col-span-1' : ''}`}
            >
                <span data-testid="btn-register-patient" className="sr-only">Register Patient</span>
                <i className="bi bi-person-plus-fill shrink-0" />
                <span>Patient Registration</span>
            </button>
        </div>
    ), [isLiveMode, canCreatePatient, clearErrors]);

    const directoryDisplayModeToggle = useMemo(() => (
        <div
            role="group"
            aria-label="Directory display mode"
            data-testid="patients-display-mode-toggle"
            className="inline-flex items-center p-1 bg-slate-100/90 rounded-xl gap-1 shrink-0"
        >
            <button
                type="button"
                data-testid="patients-view-mode-card"
                aria-pressed={displayMode === 'card'}
                onClick={() => handleDisplayModeChange('card')}
                className={`inline-flex items-center justify-center px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${displayMode === 'card'
                    ? 'bg-[#122a50] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
            >
                Card View
            </button>
            <button
                type="button"
                data-testid="patients-view-mode-list"
                aria-pressed={displayMode === 'list'}
                onClick={() => handleDisplayModeChange('list')}
                className={`inline-flex items-center justify-center px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${displayMode === 'list'
                    ? 'bg-[#122a50] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
            >
                List View
            </button>
        </div>
    ), [displayMode, handleDisplayModeChange]);

    const compactListColumns: DataTableColumn<TablePatientRow>[] = [
        {
            key: 'name',
            header: 'Patient',
            kind: 'text',
            className: 'min-w-0',
            sortValue: (pt) => (pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted),
            render: (pt) => {
                const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
                return (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenProfile(pt);
                        }}
                        title={name}
                        className="block w-full truncate text-left text-xs sm:text-sm font-semibold text-slate-900 hover:text-[#122a50] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] rounded-sm cursor-pointer"
                    >
                        {name}
                    </button>
                );
            },
        },
        {
            key: 'chart_number',
            header: 'Chart Number',
            kind: 'text',
            nowrap: true,
            className: 'hidden sm:table-cell sm:w-[130px] md:w-[148px]',
            sortValue: (pt) => (pt.__type === 'live' ? pt.chart_number : pt.chartNumber),
            render: (pt) => {
                const rawChart = pt.__type === 'live' ? pt.chart_number : pt.chartNumber;
                const formattedChart = rawChart ? (rawChart.startsWith('#') ? rawChart : `#${rawChart}`) : '—';
                return (
                    <span className="block truncate font-mono text-xs text-slate-600">
                        {formattedChart}
                    </span>
                );
            },
        },
        {
            key: 'assignment',
            header: (
                <>
                    <span className="sm:hidden">Status</span>
                    <span className="hidden sm:inline">Assignment Status</span>
                </>
            ),
            kind: 'status',
            align: 'center',
            nowrap: true,
            className: 'w-[92px] sm:w-[148px] md:w-[165px]',
            sortValue: (pt) => (pt.__type === 'live' && pt.assigned_doctor_id ? 'Assigned' : 'Unassigned'),
            render: (pt) => {
                const isAssigned = pt.__type === 'live' ? Boolean(pt.assigned_doctor_id) : false;
                return (
                    <span
                        data-testid={`list-assignment-status-${pt.id}`}
                        className={`inline-flex items-center justify-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${isAssigned
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                    >
                        {isAssigned ? 'Assigned' : 'Unassigned'}
                    </span>
                );
            },
        },
        {
            key: 'actions',
            header: 'Action',
            kind: 'actions',
            align: 'center',
            nowrap: true,
            className: 'w-[112px] sm:w-[132px] md:w-[144px]',
            render: (pt) => {
                const id = pt.id;
                const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
                return (
                    <div className="flex items-center justify-center">
                        <button
                            type="button"
                            aria-label={`Open Record for ${name}`}
                            title="Open Patient Record"
                            data-testid={`patient-record-btn-${id}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleOpenProfile(pt);
                            }}
                            className="inline-flex min-h-[34px] sm:min-h-[32px] items-center justify-center whitespace-nowrap rounded-lg bg-[#122a50] px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-white shadow-2xs transition hover:bg-[#1a386b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] cursor-pointer"
                        >
                            Open Record
                        </button>
                    </div>
                );
            },
        },
    ];

    const patientColumns: DataTableColumn<TablePatientRow>[] = [
        {
            key: 'name',
            header: 'Name',
            kind: 'text',
            sortValue: (pt) => (pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted),
            render: (pt) => {
                const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
                const chart = pt.__type === 'live' ? pt.chart_number : pt.chartNumber;
                const isPediatric = pt.__type === 'live' ? pt.is_pediatric : pt.isPediatric;
                const branchName = pt.__type === 'live' ? (pt.branch_code ?? 'MNL-MAIN') : pt.branchCode;
                const assignedDocName = pt.__type === 'live' ? (pt.assigned_doctor_name ?? null) : null;

                return (
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900">{name}</span>
                            <span className="inline-flex items-center rounded-sm bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                                {chart}
                            </span>
                            {isPediatric && (
                                <StatusBadge tone="info" size="sm">
                                    Pediatric
                                </StatusBadge>
                            )}
                        </div>
                        <div className="text-xs text-slate-500 sm:hidden mt-1 space-y-0.5">
                            <div>
                                <i className="bi bi-geo-alt me-1" aria-hidden="true" />
                                {branchName} &middot; {assignedDocName ?? 'Unassigned'}
                            </div>
                        </div>
                    </div>
                );
            },
        },
        {
            key: 'assignment',
            header: 'Assigned Doctor / Branch',
            kind: 'status',
            align: 'center',
            className: 'hidden md:table-cell',
            render: (pt) => {
                const branchName = pt.__type === 'live' ? (pt.branch_code ?? 'MNL-MAIN') : pt.branchCode;
                const assignedDocName = pt.__type === 'live' ? (pt.assigned_doctor_name ?? null) : null;

                return (
                    <div className="inline-flex flex-col items-center gap-1">
                        {pt.__type === 'live' ? (
                            assignedDocName ? (
                                <StatusBadge
                                    tone="success"
                                    size="sm"
                                    icon="bi-person-check-fill"
                                    data-testid={`assigned-doctor-badge-${pt.id}`}
                                >
                                    {assignedDocName}
                                </StatusBadge>
                            ) : (
                                <StatusBadge
                                    tone="warning"
                                    size="sm"
                                    icon="bi-person-dash"
                                    data-testid={`unassigned-doctor-badge-${pt.id}`}
                                >
                                    Unassigned
                                </StatusBadge>
                            )
                        ) : (
                            <StatusBadge tone="neutral" size="sm" icon="bi-person-badge">
                                Dr. Assigned ({branchName})
                            </StatusBadge>
                        )}
                        <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                            <span>Branch:</span>
                            <span className="font-medium text-slate-600">{branchName}</span>
                        </span>
                    </div>
                );
            },
        },
        {
            key: 'contact',
            header: 'Contact & Visits',
            kind: 'text',
            className: 'hidden sm:table-cell',
            render: (pt) => {
                const phone = pt.__type === 'live' ? pt.masked_phone : pt.maskedMobile;
                const email = pt.__type === 'live' ? pt.masked_email : pt.maskedEmail;
                const visitsCount = pt.__type === 'live' ? (pt.visits_count ?? 0) : 1;
                const lastVisitDisplay =
                    pt.__type === 'live'
                        ? pt.last_visit_at
                            ? new Date(pt.last_visit_at).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                            })
                            : 'No visits yet'
                        : pt.lastVisitDate;

                return (
                    <div className="space-y-0.5 text-xs text-slate-600">
                        <div className="flex items-center gap-1 font-sans tabular-nums">
                            <i className="bi bi-telephone text-slate-400" aria-hidden="true" />
                            <span>{phone}</span>
                        </div>
                        <div className="flex items-center gap-1 truncate max-w-[200px]">
                            <i className="bi bi-envelope text-slate-400" aria-hidden="true" />
                            <span className="truncate">{email}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-sans tabular-nums">
                            {visitsCount} {visitsCount === 1 ? 'visit' : 'visits'} &middot; {lastVisitDisplay}
                        </div>
                    </div>
                );
            },
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            render: (pt) => {
                const id = pt.id;
                const name = pt.__type === 'live' ? pt.full_name_formatted : pt.fullNameFormatted;
                const chart = pt.__type === 'live' ? pt.chart_number : pt.chartNumber;
                const assignedDocId = pt.__type === 'live' ? (pt.assigned_doctor_id ?? null) : null;
                const assignedDocName = pt.__type === 'live' ? (pt.assigned_doctor_name ?? null) : null;
                const isOwnPatient = assignedDocId !== null && assignedDocId === currentUserId;

                return (
                    <RowActionsCell>
                        {/* 1. Open Record */}
                        <button
                            type="button"
                            aria-label="Open Drawer"
                            title="Open Patient Record Workspace"
                            data-testid={`patient-record-btn-${id}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleOpenProfile(pt);
                            }}
                            className="rounded-lg font-bold shadow-2xs inline-flex items-center justify-center gap-1.5 text-xs px-3 py-1.5 bg-[#122a50] text-white hover:bg-[#1a386b] transition cursor-pointer whitespace-nowrap"
                        >
                            <i className="bi bi-person-lines-fill" aria-hidden="true" />
                            <span>Open Record</span>
                        </button>

                        {/* 2. Appointment */}
                        <button
                            type="button"
                            disabled={!isLiveMode || isReadOnly}
                            title={
                                isReadOnly
                                    ? 'Scheduling disabled in Read-Only mode'
                                    : isLiveMode
                                        ? 'Schedule an appointment for this patient'
                                        : 'Appointments inactive in synthetic preview'
                            }
                            onClick={(e) => {
                                e.stopPropagation();
                                if (!isLiveMode || isReadOnly) return;
                                window.location.href = `/app/calendar?patient_id=${pt.id}`;
                            }}
                            className={[
                                'rounded-lg font-medium shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-slate-300 text-slate-700 whitespace-nowrap',
                                isLiveMode && !isReadOnly
                                    ? 'hover:bg-slate-50 transition cursor-pointer'
                                    : 'opacity-55 cursor-not-allowed',
                            ].join(' ')}
                        >
                            <i className="bi bi-calendar-plus" aria-hidden="true" />
                            <span>Appointment</span>
                        </button>

                        {/* 3. Transfer */}
                        <button
                            type="button"
                            disabled={!isLiveMode || !canModifyAssignments || (effectiveRole === 'doctor' && assignedDocId !== null && !isOwnPatient)}
                            data-testid={`transfer-patient-btn-${id}`}
                            title={
                                !canModifyAssignments
                                    ? 'No assignment modification permissions'
                                    : assignedDocId
                                        ? 'Transfer patient to another doctor'
                                        : 'Assign or transfer patient to a doctor'
                            }
                            onClick={(e) => {
                                e.stopPropagation();
                                if (!isLiveMode || !canModifyAssignments) return;
                                if (effectiveRole === 'doctor' && assignedDocId !== null && !isOwnPatient) return;
                                if (assignedDocId) {
                                    openDoctorActionModal('transfer', {
                                        id: Number(pt.id),
                                        name,
                                        chart_number: chart,
                                        assigned_doctor_id: assignedDocId,
                                        assigned_doctor_name: assignedDocName,
                                    });
                                } else {
                                    openDoctorActionModal('assign', {
                                        id: Number(pt.id),
                                        name,
                                        chart_number: chart,
                                        assigned_doctor_id: null,
                                        assigned_doctor_name: null,
                                    });
                                }
                            }}
                            className={[
                                'rounded-lg font-medium shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-[#354a78] text-[#354a78] whitespace-nowrap',
                                canModifyAssignments && (effectiveRole !== 'doctor' || assignedDocId === null || isOwnPatient)
                                    ? 'hover:bg-[#354a78]/10 transition cursor-pointer'
                                    : 'opacity-40 cursor-not-allowed',
                            ].join(' ')}
                        >
                            <i className="bi bi-arrow-left-right" aria-hidden="true" />
                            <span>Transfer</span>
                        </button>

                        {/* 4. Release */}
                        <button
                            type="button"
                            disabled={!isLiveMode || !canModifyAssignments || !assignedDocId || (effectiveRole === 'doctor' && !isOwnPatient)}
                            data-testid={`release-patient-btn-${id}`}
                            title={
                                !assignedDocId
                                    ? 'No assigned doctor to release'
                                    : !canModifyAssignments
                                        ? 'No assignment modification permissions'
                                        : 'Release assigned doctor'
                            }
                            onClick={(e) => {
                                e.stopPropagation();
                                if (!isLiveMode || !canModifyAssignments || !assignedDocId) return;
                                if (effectiveRole === 'doctor' && !isOwnPatient) return;
                                openDoctorActionModal('release', {
                                    id: Number(pt.id),
                                    name,
                                    chart_number: chart,
                                    assigned_doctor_id: assignedDocId,
                                    assigned_doctor_name: assignedDocName,
                                });
                            }}
                            className={[
                                'rounded-lg font-medium shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-red-300 text-red-700 whitespace-nowrap',
                                canModifyAssignments && assignedDocId !== null && (effectiveRole !== 'doctor' || isOwnPatient)
                                    ? 'hover:bg-red-50 transition cursor-pointer'
                                    : 'opacity-40 cursor-not-allowed',
                            ].join(' ')}
                        >
                            <i className="bi bi-person-dash" aria-hidden="true" />
                            <span>Release</span>
                        </button>
                    </RowActionsCell>
                );
            },
        },
    ];

    const directoryPaginationMeta = useMemo(
        () =>
            isLiveMode && patients
                ? {
                    current_page: patients.current_page,
                    last_page: patients.last_page,
                    per_page: patients.per_page,
                    total: patients.total,
                    from: patients.from,
                    to: patients.to,
                }
                : {
                    current_page: 1,
                    last_page: 1,
                    per_page: Math.max(10, tableData.length),
                    total: tableData.length,
                    from: tableData.length > 0 ? 1 : 0,
                    to: tableData.length,
                },
        [isLiveMode, patients, tableData.length]
    );

    const directoryPaginationInertia = useMemo(
        () =>
            isLiveMode
                ? {
                    url: '/app/patients',
                    params: {
                        search: searchQuery || undefined,
                        assignment: assignmentTab !== 'all' ? assignmentTab : undefined,
                        doctor_id: doctorFilterId || undefined,
                    },
                    only: ['patients', 'filters', 'tabCounts'],
                    preserveState: true,
                    preserveScroll: true,
                    replace: true,
                }
                : undefined,
        [isLiveMode, searchQuery, assignmentTab, doctorFilterId]
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            navigation={navigation}
            activeSection="patients"
        >
            <Head title={`Patient Registry · ${tenant?.name || 'Dental Clinic'}`} />

            {/* Test Compatibility Anchor */}
            <div className="sr-only">
                <span data-testid="synthetic-shell-badge">
                    {shellMetadata.persistenceEnabled
                        ? `REAL PERSISTENCE ACTIVE — ${shellMetadata.phase}`
                        : 'SYNTHETIC UI SHELL — NON-PERSISTENT'}
                </span>
            </div>

            <div className="space-y-4">
                {directoryActionNotice && (
                    <div
                        role="status"
                        data-testid="directory-action-notice"
                        className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-emerald-950 text-xs font-semibold flex items-center justify-between"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-check-circle-fill text-emerald-600" />
                            <span>{directoryActionNotice}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setDirectoryActionNotice(null)}
                            className="text-emerald-700 hover:text-emerald-900 text-xs font-bold cursor-pointer"
                        >
                            Dismiss
                        </button>
                    </div>
                )}

                {/* Real Registration Success Confirmation Banner (Legacy Alert Mirror) */}
                {flash?.registeredPatient && (
                    <div
                        role="alert"
                        data-testid="patient-registration-success-banner"
                        className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 shadow-xs space-y-2 transition-all"
                    >
                        <div className="flex items-start sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white font-bold text-xs">
                                    <i className="bi bi-check-lg" aria-hidden="true" />
                                </span>
                                <p className="font-bold text-sm text-emerald-900 leading-snug">
                                    Patient Record Created Successfully
                                </p>
                            </div>
                            <span
                                data-testid="registered-chart-number"
                                className="whitespace-nowrap shrink-0 rounded-full bg-emerald-200/90 px-3 py-0.5 font-mono text-xs font-bold text-emerald-950 border border-emerald-300"
                            >
                                {flash.registeredPatient.chart_number}
                            </span>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                            <p className="text-xs text-emerald-800 leading-relaxed">
                                Patient <strong>{flash.registeredPatient.display_name}</strong> has been allocated atomic chart number{' '}
                                <strong className="font-mono whitespace-nowrap">{flash.registeredPatient.chart_number}</strong> with primary branch assignment to{' '}
                                <strong>{branch?.name ?? 'Makati Flagship Branch'}</strong>.
                            </p>
                            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const chart = flash?.registeredPatient?.chart_number ?? '';
                                        setSearchQuery(chart);
                                        if (isLiveMode) {
                                            navigateDirectoryFilters(chart, 'all', '');
                                        }
                                    }}
                                    data-testid="search-registered-patient-button"
                                    className="inline-flex min-h-[38px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-xl border border-emerald-400 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition shadow-2xs cursor-pointer whitespace-nowrap"
                                >
                                    <i className="bi bi-search text-xs" aria-hidden="true" />
                                    <span>Search this patient</span>
                                </button>
                                {isLiveMode && flash.registeredPatient.id && (
                                    <>
                                        <a
                                            href={`/app/calendar?patient_id=${flash.registeredPatient.id}`}
                                            data-testid="book-registered-patient-button"
                                            className="inline-flex min-h-[38px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1a3a6c] transition shadow-2xs no-underline whitespace-nowrap"
                                        >
                                            <i className="bi bi-calendar-plus text-xs" aria-hidden="true" />
                                            <span>Book Appointment</span>
                                        </a>
                                        <a
                                            href={`/app/staff/dashboard?patient_id=${flash.registeredPatient.id}`}
                                            data-testid="walkin-registered-patient-button"
                                            className="inline-flex min-h-[38px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-xl border border-[#122a50] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#122a50] hover:bg-slate-50 transition shadow-2xs no-underline whitespace-nowrap"
                                        >
                                            <i className="bi bi-person-walking text-xs" aria-hidden="true" />
                                            <span>Admit Walk-In</span>
                                        </a>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Patient Directory Master Table and Mobile Cards */}
                <div className="space-y-4">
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

                    {/* Patient Directory: Card View (default) or Compact Single-Row List View */}
                    {(() => {
                        const hasActiveDirectoryFilters =
                            searchQuery !== '' || doctorFilterId !== '' || assignmentTab !== 'all';
                        const resetDirectoryFilters = () => {
                            setSearchQuery('');
                            setDoctorFilterId('');
                            setAssignmentTab('all');
                            if (isLiveMode) {
                                navigateDirectoryFilters('', 'all', '');
                            }
                        };
                        const renderToolbar = (embedded: boolean) => (
                            <TableToolbar
                                embedded={embedded}
                                search={{
                                    value: searchQuery,
                                    onChange: setSearchQuery,
                                    onSubmit: (val) => {
                                        if (isLiveMode) {
                                            navigateDirectoryFilters(val, assignmentTab, doctorFilterId);
                                        }
                                    },
                                    placeholder: 'Search name, chart #, phone...',
                                    label: 'Search patient directory',
                                    testId: 'patient-search-input',
                                }}
                                filters={doctorToolbarFilters}
                                filterBadges={directoryFilterBadges}
                                filterTrailing={directoryDisplayModeToggle}
                                actions={registryActionButtons}
                                showMobileMore={false}
                                hasActiveFilters={hasActiveDirectoryFilters}
                                onResetFilters={resetDirectoryFilters}
                                resetLabel="Clear"
                            />
                        );
                        const renderPagination = (embedded: boolean) => (
                            <TablePagination
                                meta={directoryPaginationMeta}
                                pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                inertia={directoryPaginationInertia}
                                itemLabel="patients"
                                embedded={embedded}
                                testId="patients-registry-pagination"
                            />
                        );
                        const tableStateProps = {
                            data: tableData,
                            getRowKey: (pt: TablePatientRow) => String(pt.id),
                            sorting: directorySorting,
                            onSortingChange: setDirectorySorting,
                            isLoading: viewMode === 'loading',
                            error:
                                viewMode === 'error'
                                    ? {
                                        title: 'Unable to load Patient Registry records',
                                        code: 'ERR_REGISTRY_FETCH_TIMEOUT',
                                        message:
                                            'The Patient Registry directory request did not complete. Retry to reload records.',
                                        retryLabel: 'Retry Request',
                                        onRetry: () => setViewMode('normal'),
                                    }
                                    : null,
                            emptyState: {
                                icon: 'bi-person-x',
                                title: 'No patient records found',
                                description: 'No patient records found matching the active filter.',
                                secondaryActionLabel: hasActiveDirectoryFilters ? 'Clear filters' : undefined,
                                onSecondaryAction: resetDirectoryFilters,
                            },
                            toolbar: renderToolbar(true),
                            pagination: renderPagination(true),
                        };

                        if (isMobile) {
                            return (
                                <div className="space-y-2.5">
                                    {renderToolbar(false)}

                                    {displayMode === 'list' ? (
                                        <div id="assignedPatientsList">
                                            <DataTable
                                                caption="Patient Directory Compact List"
                                                columns={compactListColumns}
                                                getRowTestId={(pt) => `list-patient-row-${pt.id}`}
                                                density="compact"
                                                tableLayout="fixed"
                                                testId="patients-directory-list-table"
                                                data={tableStateProps.data}
                                                getRowKey={tableStateProps.getRowKey}
                                                sorting={tableStateProps.sorting}
                                                onSortingChange={tableStateProps.onSortingChange}
                                                isLoading={tableStateProps.isLoading}
                                                error={tableStateProps.error}
                                                emptyState={tableStateProps.emptyState}
                                                pagination={tableStateProps.pagination}
                                            />
                                        </div>
                                    ) : viewMode === 'error' ? (
                                        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-950" role="alert">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <h3 className="text-sm font-bold">
                                                    ERR_REGISTRY_FETCH_TIMEOUT: Unable to load Patient Registry records
                                                </h3>
                                                <button
                                                    type="button"
                                                    onClick={() => setViewMode('normal')}
                                                    className="rounded-full border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                                                >
                                                    Retry Request
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div
                                                data-testid="mobile-patient-cards-list"
                                                className="flex flex-col gap-2.5"
                                            >
                                                {viewMode === 'loading' ? (
                                                    <MobileCardsSkeleton count={4} label="Loading patient cards..." />
                                                ) : tableData.length === 0 ? (
                                                    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-2xs">
                                                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-2">
                                                            <i className="bi bi-person-x text-2xl" aria-hidden="true" />
                                                        </div>
                                                        <p className="text-sm font-bold text-slate-700">
                                                            No patient records found matching the active filter.
                                                        </p>
                                                    </div>
                                                ) : (
                                                    tableData.map((pt) => {
                                                        const assignedDocId = pt.__type === 'live' ? (pt.assigned_doctor_id ?? null) : null;
                                                        const isOwnPatient = assignedDocId !== null && assignedDocId === currentUserId;
                                                        const canAssignThisRow =
                                                            canModifyAssignments &&
                                                            assignedDocId === null &&
                                                            (effectiveRole !== 'doctor' || eligibleDoctors.some((d) => d.id === currentUserId));
                                                        const canTransferOrReleaseThisRow =
                                                            canModifyAssignments &&
                                                            assignedDocId !== null &&
                                                            (effectiveRole !== 'doctor' || isOwnPatient);

                                                        return (
                                                            <MobilePatientCard
                                                                key={pt.id}
                                                                patient={pt}
                                                                onOpenProfile={handleOpenProfile}
                                                                isLiveMode={isLiveMode}
                                                                isReadOnly={isReadOnly}
                                                                canModifyAssignments={canModifyAssignments}
                                                                canAssignThisRow={canAssignThisRow}
                                                                canTransferOrReleaseThisRow={canTransferOrReleaseThisRow}
                                                                effectiveRole={effectiveRole}
                                                                onOpenDoctorActionModal={openDoctorActionModal}
                                                            />
                                                        );
                                                    })
                                                )}
                                            </div>

                                            {renderPagination(false)}
                                        </>
                                    )}
                                </div>
                            );
                        }

                        if (displayMode === 'list') {
                            return (
                                <div id="assignedPatientsList">
                                    <DataTable
                                        caption="Patient Directory Compact List"
                                        columns={compactListColumns}
                                        getRowTestId={(pt) => `list-patient-row-${pt.id}`}
                                        density="compact"
                                        tableLayout="fixed"
                                        testId="patients-directory-list-table"
                                        {...tableStateProps}
                                    />
                                </div>
                            );
                        }

                        return (
                            /* Desktop Patient Directory Table (>= 768px) */
                            <div id="assignedPatientsTable">
                                <DataTable
                                    caption="Patient Directory and Assignment Center"
                                    columns={patientColumns}
                                    testId="patients-registry-table"
                                    {...tableStateProps}
                                />
                            </div>
                        );
                    })()}
                </div>
            </div>

            {/* ═══════════════════════════════════════════
                 PATIENT REGISTRATION MODAL
            ═══════════════════════════════════════════ */}
            {registrationModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label={shellMetadata.isSyntheticShell ? 'Register New Patient (S1-06 UI Shell)' : `Register New Patient (${shellMetadata.phase})`}
                >
                    <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4">
                            <h3 className="text-base sm:text-lg font-bold text-[#122a50] flex items-center gap-2">
                                <i className="bi bi-person-plus-fill text-[#0d9488] text-xl" aria-hidden="true" />
                                <span>Add Patient Record</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setRegistrationModalOpen(false)}
                                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                                aria-label="Close"
                            >
                                <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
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
                                        placeholder="09171234567 (Optional)"
                                        hint="Optional; may be shared by family members"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <SelectField
                                        id="staffPatientBirthYear"
                                        label="Birth Year"
                                        value={formData.birth_year}
                                        onChange={(e) => setFormData('birth_year', e.target.value)}
                                        error={formErrors.birth_year}
                                        options={[
                                            { value: '', label: 'Select birth year' },
                                            ...Array.from({ length: new Date().getFullYear() - 1899 }, (_, i) => {
                                                const y = String(new Date().getFullYear() - i);
                                                return { value: y, label: y };
                                            }),
                                        ]}
                                        hint={
                                            /^\d{4}$/.test(formData.birth_year)
                                                ? `Estimated age: ${new Date().getFullYear() - Number(formData.birth_year)} yrs`
                                                : 'Select 4-digit birth year'
                                        }
                                        required={!formData.dob}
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

                                <InputField
                                    id="staffPatientOccupation"
                                    label="Work / Occupation"
                                    type="text"
                                    maxLength={150}
                                    value={formData.occupation}
                                    onChange={(e) => setFormData('occupation', e.target.value)}
                                    error={formErrors.occupation}
                                    placeholder="e.g. Public school teacher, Civil engineer, Student (Optional)"
                                />

                                <InputField
                                    id="staffPatientAddress"
                                    label="Residential Address"
                                    value={formData.address}
                                    onChange={(e) => setFormData('address', e.target.value)}
                                    error={formErrors.address}
                                    placeholder="Complete home address..."
                                />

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
                                        Front-desk intake only collects verified demographic identifiers. Chairside medical notes and billing remain doctor/cashier-gated.
                                    </p>
                                </div>
                            </form>
                        </div>

                        <div className="border-t border-slate-100 px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:py-3.5 bg-slate-50 flex items-center justify-end gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setRegistrationModalOpen(false)}
                                className="min-h-[42px] sm:min-h-9 px-4 text-xs"
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                form="legacy-patient-intake-form"
                                variant="primary"
                                size="sm"
                                disabled={isSubmitting || !canCreatePatient}
                                isLoading={isSubmitting}
                                data-testid="submit-patient-registration"
                                className="min-h-[42px] sm:min-h-9 px-5 text-xs"
                            >
                                {isSubmitting ? 'Saving...' : 'Save Patient Record'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════
                 PATIENT PROFILE MODAL (7 LEGACY TABS)
            ═══════════════════════════════════════════ */}
            {isProfileModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label={activeProfileName}
                >
                    <div className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[92vh]">
                        {/* Profile Card Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4 bg-white">
                            <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#354a78]/10 text-[#354a78]">
                                    <i className="bi bi-person-vcard text-xl" />
                                </div>
                                <div>
                                    <h3 className="text-base font-bold text-[#122a50] mb-0">
                                        Patient Medical & Financial Record
                                    </h3>
                                    <p className="text-xs text-slate-400 mb-0">
                                        Demographics, assigned doctor, treatment packages, clinical index card & audit trail
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    onClick={handleCloseProfile}
                                    data-testid="btn-back-to-directory"
                                    className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition inline-flex items-center gap-1 cursor-pointer"
                                >
                                    <i className="bi bi-arrow-left" />
                                    <span>Back</span>
                                </button>
                                {selectedLiveProfile && !isReadOnly && (
                                    <>
                                        <a
                                            href={`/app/calendar?patient_id=${selectedLiveProfile.id}`}
                                            data-testid="profile-create-appointment-btn"
                                            className="rounded-full border border-[#354a78] bg-white px-3 py-1 text-xs font-bold text-[#354a78] hover:bg-slate-50 transition inline-flex items-center gap-1"
                                        >
                                            <i className="bi bi-calendar-plus" />
                                            <span>Create Appointment</span>
                                        </a>
                                        {!selectedLiveProfile.active_package &&
                                            canUsePackagesModule &&
                                            (selectedLiveProfile.available_packages?.length ?? 0) > 0 && (
                                                <button
                                                    type="button"
                                                    data-testid="profile-avail-package-btn"
                                                    onClick={() => setActiveProfileTab('package')}
                                                    className="rounded-full bg-[#2897b3] px-3 py-1 text-xs font-bold text-white hover:bg-[#1e7a90] transition inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                    <i className="bi bi-box-seam" />
                                                    <span>Add Package Now</span>
                                                </button>
                                            )}
                                        {selectedLiveProfile.active_package && canUsePackagesModule && (
                                            <button
                                                type="button"
                                                data-testid="profile-record-package-payment-btn"
                                                onClick={() => setActiveProfileTab('package')}
                                                className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700 transition inline-flex items-center gap-1 cursor-pointer"
                                            >
                                                <i className="bi bi-cash-coin" />
                                                <span>Record Package Payment</span>
                                            </button>
                                        )}
                                    </>
                                )}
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
                                    {/* SPI Medical Alert Banner (Gated by clinical_records.read_limited / clinical_records.read) */}
                                    {permissions.canViewMedicalAlerts ? (
                                        <div
                                            role="alert"
                                            data-testid="spi-medical-alert-banner"
                                            className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-950 space-y-1.5 text-xs"
                                        >
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <p className="font-bold text-rose-800 uppercase tracking-wide flex items-center gap-1.5">
                                                    <i className="bi bi-heart-pulse-fill text-rose-600" />
                                                    <span>Chairside Medical & Allergy Alert (RA 10173 SPI)</span>
                                                </p>
                                                <div className="flex items-center gap-2">
                                                    {canEditMedicalAlerts && selectedLiveProfile && (
                                                        <button
                                                            type="button"
                                                            data-testid="edit-medical-alerts-button"
                                                            onClick={() => {
                                                                setMedicalAlertsForm({
                                                                    allergies_summary: selectedLiveProfile.allergies_summary || '',
                                                                    medical_alerts_summary: selectedLiveProfile.medical_alerts_summary || '',
                                                                });
                                                                setMedicalAlertsError(null);
                                                                setIsMedicalAlertsModalOpen((v) => !v);
                                                            }}
                                                            className="rounded-full bg-rose-700 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-800 transition cursor-pointer"
                                                        >
                                                            {isMedicalAlertsModalOpen ? 'Cancel Edit' : 'Update Medical Alerts'}
                                                        </button>
                                                    )}
                                                    <span className="rounded bg-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                                                        Protected SPI Record
                                                    </span>
                                                </div>
                                            </div>
                                            <p className="font-semibold text-slate-800" data-testid="profile-allergies-text">
                                                Allergies:{' '}
                                                {selectedLiveProfile
                                                    ? selectedLiveProfile.allergies_summary || 'None recorded in verified chart'
                                                    : selectedSyntheticPatient?.allergiesSummary || 'None recorded in verified chart'}
                                            </p>
                                            <p className="text-slate-700" data-testid="profile-medical-alerts-text">
                                                Medical Alerts:{' '}
                                                {selectedLiveProfile
                                                    ? selectedLiveProfile.medical_alerts_summary || 'No active chairside alerts recorded'
                                                    : selectedSyntheticPatient?.medicalAlertsSummary || 'No active chairside alerts'}
                                            </p>
                                            {selectedLiveProfile?.medical_alerts_updated_at && (
                                                <p className="text-[10px] text-rose-700/80">
                                                    Last updated by {selectedLiveProfile.medical_alerts_updated_by_name ?? 'Attending Doctor'} on{' '}
                                                    {new Date(selectedLiveProfile.medical_alerts_updated_at).toLocaleString()}
                                                </p>
                                            )}

                                            {isMedicalAlertsModalOpen && selectedLiveProfile && (
                                                <form
                                                    onSubmit={handleSaveMedicalAlerts}
                                                    data-testid="medical-alerts-form"
                                                    className="mt-2 pt-3 border-t border-rose-200 space-y-2"
                                                >
                                                    {medicalAlertsError && (
                                                        <p className="text-red-700 font-semibold">{medicalAlertsError}</p>
                                                    )}
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                        <div>
                                                            <label htmlFor="allergiesInput" className="block text-[11px] font-bold text-rose-900 mb-1">
                                                                Allergies Summary
                                                            </label>
                                                            <textarea
                                                                id="allergiesInput"
                                                                data-testid="input-allergies-summary"
                                                                rows={2}
                                                                value={medicalAlertsForm.allergies_summary}
                                                                onChange={(e) =>
                                                                    setMedicalAlertsForm((prev) => ({
                                                                        ...prev,
                                                                        allergies_summary: e.target.value,
                                                                    }))
                                                                }
                                                                placeholder="e.g. Penicillin (hives), Lidocaine sensitivity"
                                                                className="w-full rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label htmlFor="medicalAlertsInput" className="block text-[11px] font-bold text-rose-900 mb-1">
                                                                Chairside Medical Alerts
                                                            </label>
                                                            <textarea
                                                                id="medicalAlertsInput"
                                                                data-testid="input-medical-alerts-summary"
                                                                rows={2}
                                                                value={medicalAlertsForm.medical_alerts_summary}
                                                                onChange={(e) =>
                                                                    setMedicalAlertsForm((prev) => ({
                                                                        ...prev,
                                                                        medical_alerts_summary: e.target.value,
                                                                    }))
                                                                }
                                                                placeholder="e.g. Controlled hypertension, monitor BP"
                                                                className="w-full rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="flex justify-end gap-2">
                                                        <button
                                                            type="submit"
                                                            disabled={isSavingMedicalAlerts}
                                                            data-testid="save-medical-alerts-button"
                                                            className="rounded-full bg-rose-700 px-3.5 py-1 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
                                                        >
                                                            {isSavingMedicalAlerts ? 'Saving...' : 'Save Encrypted Alerts'}
                                                        </button>
                                                    </div>
                                                </form>
                                            )}
                                        </div>
                                    ) : (
                                        <AlertBanner tone="info" title="Clinical Medical Alerts Redacted">
                                            Your current role does not hold chairside medical alert viewing access.
                                        </AlertBanner>
                                    )}

                                    {/* Patient Hero Box */}
                                    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                                        <div className="min-w-0">
                                            <h4 className="text-base font-extrabold text-[#122a50] truncate mb-0.5">
                                                {selectedLiveProfile?.full_name_formatted ?? selectedSyntheticPatient?.fullNameFormatted}
                                            </h4>
                                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                                <span className="capitalize">
                                                    <i className="bi bi-gender-ambiguous me-1" />
                                                    {selectedLiveProfile?.gender ?? selectedSyntheticPatient?.sexAtBirth}
                                                </span>
                                                <span>&bull;</span>
                                                <span>
                                                    <i className="bi bi-cake2 me-1" />
                                                    Estimated age: {selectedLiveProfile?.estimated_age ?? selectedLiveProfile?.age_years ?? selectedSyntheticPatient?.ageYears ?? 'N/A'} yrs
                                                </span>
                                                {selectedLiveProfile?.occupation && (
                                                    <>
                                                        <span>&bull;</span>
                                                        <span>{selectedLiveProfile.occupation}</span>
                                                    </>
                                                )}
                                                {selectedLiveProfile && (
                                                    <>
                                                        <span>&bull;</span>
                                                        <span>
                                                            {selectedLiveProfile.visit_count ?? 0} visits
                                                        </span>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        {selectedLiveProfile && (
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <div className="text-right text-xs mr-1">
                                                    <span className="block text-[10px] uppercase text-slate-400">Assigned Doctor</span>
                                                    <span className="font-bold text-[#122a50]">
                                                        {selectedLiveProfile.assigned_doctor?.name ?? 'Unassigned'}
                                                    </span>
                                                </div>
                                                {canModifyAssignments && !selectedLiveProfile.assigned_doctor && (
                                                    <button
                                                        type="button"
                                                        data-testid="profile-assign-doctor-btn"
                                                        onClick={() =>
                                                            openDoctorActionModal('assign', {
                                                                id: selectedLiveProfile.id,
                                                                name: selectedLiveProfile.full_name_formatted,
                                                                chart_number: selectedLiveProfile.chart_number,
                                                                assigned_doctor_id: null,
                                                                assigned_doctor_name: null,
                                                            })
                                                        }
                                                        className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                                    >
                                                        {effectiveRole === 'doctor' ? 'Assign to Me' : 'Assign Doctor'}
                                                    </button>
                                                )}
                                                {canModifyAssignments &&
                                                    selectedLiveProfile.assigned_doctor &&
                                                    (effectiveRole !== 'doctor' ||
                                                        selectedLiveProfile.assigned_doctor.id === currentUserId) && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                data-testid="profile-transfer-doctor-btn"
                                                                onClick={() =>
                                                                    openDoctorActionModal('transfer', {
                                                                        id: selectedLiveProfile.id,
                                                                        name: selectedLiveProfile.full_name_formatted,
                                                                        chart_number: selectedLiveProfile.chart_number,
                                                                        assigned_doctor_id: selectedLiveProfile.assigned_doctor?.id ?? null,
                                                                        assigned_doctor_name: selectedLiveProfile.assigned_doctor?.name ?? null,
                                                                    })
                                                                }
                                                                className="rounded-full border border-[#354a78] px-3 py-1 text-xs font-bold text-[#354a78] hover:bg-slate-100 cursor-pointer"
                                                            >
                                                                Transfer Doctor
                                                            </button>
                                                            <button
                                                                type="button"
                                                                data-testid="profile-release-doctor-btn"
                                                                onClick={() =>
                                                                    openDoctorActionModal('release', {
                                                                        id: selectedLiveProfile.id,
                                                                        name: selectedLiveProfile.full_name_formatted,
                                                                        chart_number: selectedLiveProfile.chart_number,
                                                                        assigned_doctor_id: selectedLiveProfile.assigned_doctor?.id ?? null,
                                                                        assigned_doctor_name: selectedLiveProfile.assigned_doctor?.name ?? null,
                                                                    })
                                                                }
                                                                className="rounded-full border border-red-300 px-3 py-1 text-xs font-bold text-red-700 hover:bg-red-50 cursor-pointer"
                                                            >
                                                                Release Patient
                                                            </button>
                                                        </>
                                                    )}
                                            </div>
                                        )}
                                    </div>

                                    {/* 7 Clean Section Navigation Tabs (Legacy Parity with mobile-friendly horizontal touch rail) */}
                                    <div
                                        role="tablist"
                                        aria-label="Patient Profile Sections"
                                        className="flex items-center overflow-x-auto no-scrollbar border-b border-slate-200 gap-2 sm:gap-3 text-xs font-semibold -mx-5 px-5 sm:mx-0 sm:px-0"
                                    >
                                        {[
                                            { id: 'overview' as ProfileTab, label: 'Overview' },
                                            { id: 'appointments' as ProfileTab, label: 'Appointments' },
                                            { id: 'package' as ProfileTab, label: 'Packages' },
                                            { id: 'clinical' as ProfileTab, label: 'Workspace' },
                                            { id: 'billing' as ProfileTab, label: 'Billing' },
                                            {
                                                id: 'documents' as ProfileTab,
                                                label: `Documents (${selectedLiveProfile?.documents?.length ?? 0})`,
                                            },
                                            { id: 'timeline' as ProfileTab, label: 'History' },
                                        ].map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                role="tab"
                                                aria-selected={activeProfileTab === tab.id}
                                                data-testid={`profile-tab-${tab.id}`}
                                                onClick={() => setActiveProfileTab(tab.id)}
                                                className={[
                                                    'shrink-0 whitespace-nowrap min-h-[44px] inline-flex items-center pb-2 pt-2 px-2.5 transition-all border-b-2 cursor-pointer',
                                                    activeProfileTab === tab.id
                                                        ? 'border-[#354a78] text-[#354a78] font-bold'
                                                        : 'border-transparent text-slate-500 hover:text-slate-800',
                                                ].join(' ')}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Tab 1: Overview */}
                                    {activeProfileTab === 'overview' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-overview-tab">
                                            {selectedLiveProfile && (
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                    <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                                                        <span className="text-[10px] uppercase text-slate-400 block">Visits</span>
                                                        <span className="font-bold text-sm text-[#122a50]">
                                                            {selectedLiveProfile.visit_count ?? 0}
                                                        </span>
                                                    </div>
                                                    <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                                                        <span className="text-[10px] uppercase text-slate-400 block">Last Visit</span>
                                                        <span className="font-bold text-xs text-[#122a50] truncate block">
                                                            {selectedLiveProfile.last_visit_at ?? 'No visits yet'}
                                                        </span>
                                                    </div>
                                                    <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                                                        <span className="text-[10px] uppercase text-slate-400 block">Active Package</span>
                                                        <span className="font-bold text-xs text-[#122a50] truncate block">
                                                            {selectedLiveProfile.active_package?.package_name ?? 'None'}
                                                        </span>
                                                    </div>
                                                    <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50/70">
                                                        <span className="text-[10px] uppercase text-rose-700 block">Total Outstanding</span>
                                                        <span className="font-bold text-sm text-rose-800 font-mono">
                                                            {formatPeso(selectedLiveProfile.total_outstanding ?? 0)}
                                                        </span>
                                                    </div>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                        Primary Branch & Assigned Doctor
                                                    </span>
                                                    <span className="font-bold text-[#122a50] flex items-center gap-1.5 truncate">
                                                        <i className="bi bi-person-badge text-[#354a78]" />
                                                        <span>
                                                            {selectedLiveProfile?.primary_branch?.name ??
                                                                selectedSyntheticPatient?.branchName ??
                                                                'Makati Flagship Branch'}
                                                        </span>
                                                    </span>
                                                    {selectedLiveProfile && (
                                                        <span className="text-[11px] text-slate-500 mt-0.5 block">
                                                            Doctor: {selectedLiveProfile.assigned_doctor?.name ?? 'Unassigned'}
                                                        </span>
                                                    )}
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
                                                                ? selectedLiveProfile.address || '—'
                                                                : 'Unit 12B Legaspi Village, Makati'}
                                                        </span>
                                                    </span>
                                                </div>

                                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 sm:col-span-2">
                                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                                                        Emergency Contact
                                                    </span>
                                                    <span className="font-bold text-[#122a50] flex items-center gap-1.5">
                                                        <i className="bi bi-shield-exclamation text-rose-600" />
                                                        <span>
                                                            {selectedLiveProfile
                                                                ? selectedLiveProfile.emergency_contact_name
                                                                    ? `${selectedLiveProfile.emergency_contact_name} · ${selectedLiveProfile.emergency_contact_phone ?? 'No phone'}`
                                                                    : '—'
                                                                : 'Maria Dela Cruz · +639189998877'}
                                                        </span>
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex justify-end pt-1">
                                                <button
                                                    type="button"
                                                    data-testid="profile-overview-view-timeline-btn"
                                                    onClick={() => setActiveProfileTab('timeline')}
                                                    className="inline-flex items-center gap-1.5 rounded-full border border-[#354a78] bg-white px-3.5 py-1.5 text-xs font-bold text-[#354a78] hover:bg-slate-50 transition cursor-pointer"
                                                >
                                                    <span>View Full Timeline →</span>
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab 2: Appointments & Queue Actions */}
                                    {activeProfileTab === 'appointments' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-appointments-tab">
                                            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
                                                <div>
                                                    <p className="font-bold text-[#122a50]">Clinic Scheduling & Walk-In Queue</p>
                                                    <p className="text-[11px] text-slate-500">
                                                        Schedule a fixed/open-time appointment or admit the patient to today&apos;s walk-in queue.
                                                    </p>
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
                                                <DataTable
                                                    caption="Patient Appointments"
                                                    density="compact"
                                                    data={selectedLiveProfile.appointments}
                                                    getRowKey={(appt) => String(appt.id)}
                                                    columns={[
                                                        {
                                                            key: 'date',
                                                            header: 'Date',
                                                            kind: 'date',
                                                            render: (appt) => (
                                                                <span className="font-semibold text-slate-800">
                                                                    {appt.appointment_day}
                                                                </span>
                                                            ),
                                                        },
                                                        {
                                                            key: 'schedule',
                                                            header: 'Schedule',
                                                            kind: 'datetime',
                                                            render: (appt) => appt.time_label,
                                                        },
                                                        {
                                                            key: 'doctor',
                                                            header: 'Doctor',
                                                            kind: 'text',
                                                            render: (appt) => (
                                                                <span className="text-slate-700">{appt.dentist_name}</span>
                                                            ),
                                                        },
                                                        {
                                                            key: 'status',
                                                            header: 'Status',
                                                            kind: 'status',
                                                            render: (appt) => (
                                                                <StatusBadge status={appt.status} size="sm" />
                                                            ),
                                                        },
                                                    ]}
                                                />
                                            ) : (
                                                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                    No appointments recorded yet for this patient in this clinic.
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Tab 3: Treatment Package */}
                                    {activeProfileTab === 'package' && (
                                        <div className="space-y-4 text-xs" data-testid="profile-package-tab">
                                            {!hasPackagesModuleAccess ? (
                                                <div data-testid="profile-packages-unavailable-banner">
                                                    <AlertBanner
                                                        tone="info"
                                                        title="Treatment Packages Unavailable on Current Plan"
                                                    >
                                                        Clinic package contracts and installment schedules are not enabled for your current subscription plan or role.
                                                    </AlertBanner>
                                                </div>
                                            ) : selectedLiveProfile ? (
                                                <PatientPackageTab
                                                    patientId={selectedLiveProfile.id}
                                                    patientName={selectedLiveProfile.full_name_formatted}
                                                    isReadOnly={isReadOnly || !canUsePackagesModule}
                                                    onPaymentRecorded={() => {
                                                        void fetchLiveProfileById(selectedLiveProfile.id);
                                                    }}
                                                />
                                            ) : (
                                                <div className="p-5 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                    No active treatment package enrolled for this patient.
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Tab 4: Treatment Ledger, Encounters & Odontogram */}
                                    {activeProfileTab === 'clinical' && (
                                        <div className="space-y-4 text-xs" data-testid="profile-clinical-tab">
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <h5 className="font-bold text-[#122a50] uppercase tracking-wider text-[11px]">
                                                        Clinical Encounters & SOAP Workspace
                                                    </h5>
                                                    {canAccessClinical && selectedLiveProfile?.id && (
                                                        <a
                                                            href={`/app/clinical/patients/${selectedLiveProfile.id}/workspace`}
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
                                                                {canAccessClinical && (
                                                                    <a
                                                                        href={enc.workspace_url}
                                                                        className="rounded-full border border-[#354a78] bg-white px-3 py-1 text-[11px] font-bold text-[#354a78] hover:bg-slate-100 transition"
                                                                    >
                                                                        Open Encounter
                                                                    </a>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="p-4 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                        No chairside clinical encounters opened yet.
                                                    </div>
                                                )}
                                            </div>

                                            <div className="space-y-2">
                                                <h5 className="font-bold text-[#122a50] uppercase tracking-wider text-[11px]">
                                                    Digital Index Card (Treatment Ledger)
                                                </h5>
                                                {selectedLiveProfile?.index_card && selectedLiveProfile.index_card.length > 0 ? (
                                                    <DataTable
                                                        caption="Digital Index Card Treatment Ledger"
                                                        density="compact"
                                                        testId="profile-index-card-table"
                                                        data={selectedLiveProfile.index_card}
                                                        getRowKey={(row) => String(row.id)}
                                                        columns={[
                                                            {
                                                                key: 'date',
                                                                header: 'Date',
                                                                kind: 'date',
                                                                render: (row) => row.ledger_date,
                                                            },
                                                            {
                                                                key: 'tooth',
                                                                header: 'Tooth',
                                                                kind: 'text',
                                                                nowrap: true,
                                                                render: (row) => (
                                                                    <span className="font-mono font-bold text-slate-800">
                                                                        {row.tooth_number}
                                                                    </span>
                                                                ),
                                                            },
                                                            {
                                                                key: 'finding',
                                                                header: 'Procedure',
                                                                kind: 'text',
                                                                render: (row) => (
                                                                    <span className="font-medium text-slate-800">
                                                                        {row.finding}
                                                                    </span>
                                                                ),
                                                            },
                                                            {
                                                                key: 'clinician',
                                                                header: 'Clinician',
                                                                kind: 'text',
                                                                render: (row) => (
                                                                    <span className="text-slate-600">{row.doctor_name}</span>
                                                                ),
                                                            },
                                                            {
                                                                key: 'net_fee',
                                                                header: 'Net Fee',
                                                                kind: 'currency',
                                                                render: (row) => formatPeso(row.net_fee),
                                                            },
                                                            {
                                                                key: 'paid',
                                                                header: 'Paid',
                                                                kind: 'currency',
                                                                render: (row) => (
                                                                    <span className="text-emerald-700">
                                                                        {formatPeso(row.paid_amount)}
                                                                    </span>
                                                                ),
                                                            },
                                                            {
                                                                key: 'balance',
                                                                header: 'Balance',
                                                                kind: 'currency',
                                                                render: (row) => (
                                                                    <span className="font-bold text-rose-700">
                                                                        {formatPeso(row.balance)}
                                                                    </span>
                                                                ),
                                                            },
                                                        ]}
                                                    />
                                                ) : (
                                                    <div className="p-4 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                        No Digital Index Card entries recorded yet.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Tab 5: Billing & Invoices */}
                                    {activeProfileTab === 'billing' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-billing-tab">
                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                                                    <span className="text-[10px] uppercase text-slate-400 block">Total Billed</span>
                                                    <span className="font-bold text-sm text-[#122a50] font-mono">
                                                        {formatPeso(selectedLiveProfile?.billing_totals?.total ?? selectedLiveProfile?.index_card_totals?.net ?? 0)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
                                                    <span className="text-[10px] uppercase text-emerald-700 block">Total Paid</span>
                                                    <span className="font-bold text-sm text-emerald-800 font-mono">
                                                        {formatPeso(selectedLiveProfile?.billing_totals?.paid ?? selectedLiveProfile?.index_card_totals?.paid ?? 0)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl border border-amber-200 bg-amber-50/60">
                                                    <span className="text-[10px] uppercase text-amber-800 block">Package Balance</span>
                                                    <span className="font-bold text-sm text-amber-900 font-mono">
                                                        {formatPeso(selectedLiveProfile?.package_remaining_balance ?? 0)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50/60">
                                                    <span className="text-[10px] uppercase text-rose-700 block">Total Outstanding</span>
                                                    <span className="font-bold text-sm text-rose-800 font-mono">
                                                        {formatPeso(selectedLiveProfile?.total_outstanding ?? selectedLiveProfile?.billing_totals?.balance_due ?? 0)}
                                                    </span>
                                                </div>
                                            </div>

                                            {selectedLiveProfile?.billing && selectedLiveProfile.billing.length > 0 ? (
                                                <DataTable
                                                    caption="Patient Invoices"
                                                    density="compact"
                                                    data={selectedLiveProfile.billing}
                                                    getRowKey={(inv) => String(inv.id)}
                                                    columns={[
                                                        {
                                                            key: 'invoice_number',
                                                            header: 'Invoice #',
                                                            kind: 'text',
                                                            nowrap: true,
                                                            render: (inv) => (
                                                                <span className="font-mono font-bold text-[#122a50]">
                                                                    {inv.invoice_number}
                                                                </span>
                                                            ),
                                                        },
                                                        {
                                                            key: 'status',
                                                            header: 'Status',
                                                            kind: 'status',
                                                            render: (inv) => (
                                                                <StatusBadge status={inv.payment_status} size="sm" />
                                                            ),
                                                        },
                                                        {
                                                            key: 'total',
                                                            header: 'Total',
                                                            kind: 'currency',
                                                            render: (inv) => formatPeso(inv.total_amount),
                                                        },
                                                        {
                                                            key: 'paid',
                                                            header: 'Paid',
                                                            kind: 'currency',
                                                            render: (inv) => (
                                                                <span className="text-emerald-700">
                                                                    {formatPeso(inv.amount_paid)}
                                                                </span>
                                                            ),
                                                        },
                                                        {
                                                            key: 'balance',
                                                            header: 'Balance',
                                                            kind: 'currency',
                                                            render: (inv) => (
                                                                <span className="font-bold text-rose-700">
                                                                    {formatPeso(inv.balance_due)}
                                                                </span>
                                                            ),
                                                        },
                                                        {
                                                            key: 'action',
                                                            header: 'Action',
                                                            kind: 'actions',
                                                            render: (inv) => (
                                                                <RowActionsCell>
                                                                    {canAccessBilling ? (
                                                                        <a
                                                                            href={inv.invoice_url}
                                                                            className="rounded-full border border-[#354a78] px-2.5 py-0.5 text-[10px] font-bold text-[#354a78] hover:bg-slate-100"
                                                                        >
                                                                            {isReadOnly ? 'View Receipt' : 'View / Pay'}
                                                                        </a>
                                                                    ) : (
                                                                        <span
                                                                            data-testid={`invoice-restricted-badge-${inv.id}`}
                                                                            className="inline-flex rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-slate-500"
                                                                        >
                                                                            Billing Access Required
                                                                        </span>
                                                                    )}
                                                                </RowActionsCell>
                                                            ),
                                                        },
                                                    ]}
                                                />
                                            ) : (
                                                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                    No finalized invoices recorded yet for this patient.
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Tab 6: Documents & Radiographs */}
                                    {activeProfileTab === 'documents' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-documents-tab">
                                            {selectedLiveProfile?.documents && selectedLiveProfile.documents.length > 0 ? (
                                                <div className="space-y-2">
                                                    {selectedLiveProfile.documents.map((doc) => (
                                                        <div
                                                            key={doc.id}
                                                            className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50"
                                                        >
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                                                        {doc.attachment_type}
                                                                    </span>
                                                                    <span className="font-bold text-[#122a50]">
                                                                        {doc.caption || doc.file_name}
                                                                    </span>
                                                                </div>
                                                                <p className="text-[11px] text-slate-500 mt-0.5">
                                                                    Visit #{doc.visit_id} ({doc.visit_date}) &middot; Uploaded by {doc.uploader_name} &middot;{' '}
                                                                    {Math.max(1, Math.round(doc.file_size / 1024))} KB
                                                                </p>
                                                            </div>
                                                            {canAccessClinical ? (
                                                                <a
                                                                    href={doc.view_url}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="rounded-full border border-[#354a78] bg-white px-3 py-1 text-[11px] font-bold text-[#354a78] hover:bg-slate-100"
                                                                >
                                                                    View File
                                                                </a>
                                                            ) : (
                                                                <span
                                                                    data-testid={`doc-clinician-only-badge-${doc.id}`}
                                                                    className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 border border-slate-300 px-3 py-1 text-[11px] font-semibold text-slate-600"
                                                                >
                                                                    <i className="bi bi-lock-fill text-[10px]" aria-hidden="true" />
                                                                    <span>Clinician Only</span>
                                                                </span>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                    No clinical X-rays, consent scans, or attachments uploaded yet.
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Tab 7: Patient Timeline & Activity */}
                                    {activeProfileTab === 'timeline' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-timeline-tab">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {(
                                                        [
                                                            { id: 'all', label: 'All Events' },
                                                            { id: 'services', label: 'Services' },
                                                            { id: 'transfers', label: 'Transfers & Releases' },
                                                            { id: 'visits', label: 'Visits & Appointments' },
                                                        ] as Array<{ id: ActivityFilter; label: string }>
                                                    ).map((f) => (
                                                        <button
                                                            key={f.id}
                                                            type="button"
                                                            onClick={() => setPatientTimelineFilter(f.id)}
                                                            className={[
                                                                'rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer',
                                                                patientTimelineFilter === f.id
                                                                    ? 'bg-[#354a78] text-white'
                                                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                                                            ].join(' ')}
                                                        >
                                                            {f.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            {isPatientTimelineLoading && (
                                                <div className="py-8 text-center text-slate-400">Loading timeline events...</div>
                                            )}

                                            {patientTimelineError && (
                                                <AlertBanner tone="danger" title="Activity Error">
                                                    {patientTimelineError}
                                                </AlertBanner>
                                            )}

                                            {!isPatientTimelineLoading && !patientTimelineError && (
                                                patientTimeline.length > 0 ? (
                                                    <div className="space-y-2">
                                                        {patientTimeline.map((ev) => (
                                                            <div
                                                                key={ev.id}
                                                                className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2"
                                                            >
                                                                <div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                                                            {ev.category}
                                                                        </span>
                                                                        <span className="font-bold text-[#122a50]">{ev.title}</span>
                                                                    </div>
                                                                    <p className="text-[11px] text-slate-600 mt-1">{ev.description}</p>
                                                                    <p className="text-[10px] text-slate-400 mt-0.5">Actor: {ev.actor_name}</p>
                                                                </div>
                                                                <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                                                                    {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : 'N/A'}
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                        No timeline events found for this filter.
                                                    </div>
                                                )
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
                                        title="Edit Demographics"
                                        onClick={() => handleOpenEditModal(selectedLiveProfile)}
                                        data-testid="edit-patient-button"
                                        className="rounded-full bg-[#354a78] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#122a50] transition shadow-xs cursor-pointer flex items-center gap-1.5"
                                    >
                                        <i className="bi bi-pencil-square" />
                                        <span>Edit</span>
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
                 PATIENT DEMOGRAPHICS EDIT MODAL
            ═══════════════════════════════════════════ */}
            {isEditModalOpen && (
                <div
                    className="fixed inset-0 z-[1120] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Edit Patient Profile"
                >
                    <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[92vh]">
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
                                            placeholder="09XXXXXXXXX (Optional)"
                                        />
                                    </div>
                                </div>

                                <div className="border-t border-slate-100 pt-3">
                                    <h6 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                        <i className="bi bi-clipboard2-data text-slate-400" />
                                        Demographics
                                    </h6>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <SelectField
                                            id="editPatientBirthYear"
                                            data-testid="edit-birth-year"
                                            label="Birth Year"
                                            value={editFormData.birth_year}
                                            onChange={(e) => setEditFormData({ ...editFormData, birth_year: e.target.value })}
                                            error={editErrors.birth_year}
                                            options={[
                                                { value: '', label: 'Select birth year' },
                                                ...Array.from({ length: new Date().getFullYear() - 1899 }, (_, i) => {
                                                    const y = String(new Date().getFullYear() - i);
                                                    return { value: y, label: y };
                                                }),
                                            ]}
                                            hint={
                                                /^\d{4}$/.test(editFormData.birth_year)
                                                    ? `Estimated age: ${new Date().getFullYear() - Number(editFormData.birth_year)} yrs`
                                                    : undefined
                                            }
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
                                                id="editPatientOccupation"
                                                data-testid="edit-occupation"
                                                label="Work / Occupation"
                                                type="text"
                                                maxLength={150}
                                                value={editFormData.occupation}
                                                onChange={(e) => setEditFormData({ ...editFormData, occupation: e.target.value })}
                                                error={editErrors.occupation}
                                                placeholder="Exact job title or work (Optional)"
                                            />
                                        </div>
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
                                        <span>Save</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════
                 ASSIGN / TRANSFER / RELEASE DOCTOR MODAL
            ═══════════════════════════════════════════ */}
            {doctorModalMode && doctorActionTarget && (
                <div
                    className="fixed inset-0 z-[1120] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-label={
                        doctorModalMode === 'assign'
                            ? 'Assign Patient to Doctor'
                            : doctorModalMode === 'transfer'
                                ? 'Transfer Patient to Another Doctor'
                                : 'Release Patient from Doctor'
                    }
                >
                    <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border-0 overflow-hidden">
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <h3 className="text-base font-bold text-[#122a50]">
                                {doctorModalMode === 'assign' && 'Assign Patient to Doctor'}
                                {doctorModalMode === 'transfer' && 'Transfer Patient to Another Doctor'}
                                {doctorModalMode === 'release' && 'Release Patient Back to Unassigned'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setDoctorModalMode(null)}
                                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                                aria-label="Close doctor action modal"
                            >
                                <i className="bi bi-x-lg text-sm" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmitDoctorAction} className="p-5 space-y-4 text-xs">
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                <p className="font-bold text-[#122a50]">
                                    {doctorActionTarget.name}{' '}
                                    <span className="font-mono text-slate-500">({doctorActionTarget.chart_number})</span>
                                </p>
                                <p className="text-slate-500 mt-0.5">
                                    Current Doctor: <strong>{doctorActionTarget.assigned_doctor_name ?? 'Unassigned'}</strong>
                                </p>
                            </div>

                            {doctorActionError && (
                                <div
                                    role="alert"
                                    data-testid="doctor-action-error-banner"
                                    className="rounded-xl border border-red-300 bg-red-50 p-3 text-red-900 font-semibold"
                                >
                                    {doctorActionError}
                                </div>
                            )}

                            {doctorModalMode !== 'release' && (
                                <div>
                                    <label htmlFor="doctorTargetSelect" className="block font-bold text-[#122a50] mb-1">
                                        {doctorModalMode === 'assign' ? 'Select Doctor' : 'Transfer To Doctor'}
                                    </label>
                                    <CustomSelect
                                        id="doctorTargetSelect"
                                        dataTestId="doctor-action-select"
                                        required
                                        disabled={doctorModalMode === 'assign' && effectiveRole === 'doctor'}
                                        value={selectedDoctorId}
                                        onChange={(val) => setSelectedDoctorId(val)}
                                        ariaLabel={doctorModalMode === 'assign' ? 'Select Doctor' : 'Transfer To Doctor'}
                                        sheetTitle={doctorModalMode === 'assign' ? 'Select Verified Doctor' : 'Transfer To Doctor'}
                                        placeholder="Select verified doctor..."
                                        options={[
                                            { value: '', label: 'Select verified doctor...' },
                                            ...eligibleDoctors
                                                .filter((d) =>
                                                    doctorModalMode === 'transfer' ? d.id !== doctorActionTarget.assigned_doctor_id : true
                                                )
                                                .map((doc) => ({
                                                    value: String(doc.id),
                                                    label: `${doc.name} — ${doc.specialization}`,
                                                })),
                                        ]}
                                    />
                                    {doctorModalMode === 'transfer' && (
                                        <p className="text-[11px] text-slate-500 mt-1">
                                            Upcoming appointments and today&apos;s waiting queue tickets for the previous doctor will automatically move to the selected doctor.
                                        </p>
                                    )}
                                </div>
                            )}

                            <div>
                                <label htmlFor="doctorActionReason" className="block font-bold text-[#122a50] mb-1">
                                    {doctorModalMode === 'release' ? 'Release Reason (Required)' : 'Transfer / Assignment Note (Optional)'}
                                </label>
                                <textarea
                                    id="doctorActionReason"
                                    data-testid="doctor-action-reason"
                                    required={doctorModalMode === 'release'}
                                    rows={3}
                                    value={doctorActionReason}
                                    onChange={(e) => setDoctorActionReason(e.target.value)}
                                    placeholder={
                                        doctorModalMode === 'release'
                                            ? 'Explain why the patient is being returned to Unassigned (min. 3 chars)...'
                                            : 'Reason or clinical handoff note...'
                                    }
                                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#122a50]"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setDoctorModalMode(null)}
                                    className="rounded-full border border-slate-300 bg-white px-4 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isDoctorActionSubmitting || (doctorModalMode !== 'release' && !selectedDoctorId)}
                                    data-testid="submit-doctor-action-btn"
                                    className={[
                                        'rounded-full px-4 py-1.5 font-bold text-white cursor-pointer disabled:opacity-50',
                                        doctorModalMode === 'release'
                                            ? 'bg-red-600 hover:bg-red-700'
                                            : 'bg-[#354a78] hover:bg-[#122a50]',
                                    ].join(' ')}
                                >
                                    {isDoctorActionSubmitting
                                        ? 'Processing...'
                                        : doctorModalMode === 'assign'
                                            ? 'Confirm Assignment'
                                            : doctorModalMode === 'transfer'
                                                ? 'Confirm Transfer'
                                                : 'Confirm Release'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════
                 MASTER CLINIC ACTIVITY & TRANSFER FEED MODAL
            ═══════════════════════════════════════════ */}
            {isActivityModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Master Clinic Activity and Transfer Feed"
                >
                    <div className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <div>
                                <h3 className="text-base font-bold text-[#122a50] flex items-center gap-2">
                                    <i className="bi bi-clock-history text-[#354a78]" />
                                    <span>Clinic Patient Activity & Transfer Feed</span>
                                </h3>
                                <p className="text-xs text-slate-400">
                                    {effectiveRole === 'doctor'
                                        ? 'Scoped to clinical services, visits, and handoffs for your assigned patients'
                                        : 'Real-time branch activity across doctor transfers, releases, visits, and delivered services'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsActivityModalOpen(false)}
                                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                                aria-label="Close activity feed"
                            >
                                <i className="bi bi-x-lg text-sm" />
                            </button>
                        </div>

                        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                                {(
                                    [
                                        { id: 'all', label: 'All Events' },
                                        { id: 'transfers', label: 'Transfers & Releases' },
                                        { id: 'services', label: 'Services Delivered' },
                                        { id: 'visits', label: 'Visits & Notes' },
                                    ] as Array<{ id: ActivityFilter; label: string }>
                                ).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        data-testid={`master-feed-filter-${tab.id}`}
                                        onClick={() => setMasterFeedFilter(tab.id)}
                                        className={[
                                            'rounded-full px-3 py-1 font-bold transition cursor-pointer',
                                            masterFeedFilter === tab.id
                                                ? 'bg-[#122a50] text-white'
                                                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100',
                                        ].join(' ')}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>

                            <input
                                type="text"
                                value={masterFeedSearch}
                                onChange={(e) => setMasterFeedSearch(e.target.value)}
                                placeholder="Filter by patient, doctor, or event..."
                                className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs min-w-[260px]"
                            />
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 space-y-2 text-xs">
                            {isMasterFeedLoading && (
                                <div className="py-10 text-center text-slate-400">Loading clinic activity feed...</div>
                            )}

                            {masterFeedError && (
                                <AlertBanner tone="danger" title="Unable to Load Feed">
                                    {masterFeedError}
                                </AlertBanner>
                            )}

                            {!isMasterFeedLoading && !masterFeedError && (
                                masterFeedEvents.length > 0 ? (
                                    masterFeedEvents.map((ev) => (
                                        <div
                                            key={ev.id}
                                            className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                                        >
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#122a50]">
                                                        {ev.chart_number}
                                                    </span>
                                                    <span className="font-bold text-[#122a50]">{ev.patient_name}</span>
                                                    <span className="rounded-full bg-cyan-50 border border-cyan-200 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-800">
                                                        {ev.title}
                                                    </span>
                                                </div>
                                                <p className="text-slate-600">{ev.description}</p>
                                                <p className="text-[10px] text-slate-400">
                                                    Actor: {ev.actor_name} &middot;{' '}
                                                    {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : 'N/A'}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsActivityModalOpen(false);
                                                    setActiveProfileTab('overview');
                                                    setIsProfileModalOpen(true);
                                                    fetchLiveProfileById(ev.patient_id);
                                                }}
                                                className="rounded-full border border-[#354a78] px-3 py-1 text-[11px] font-bold text-[#354a78] hover:bg-slate-100 cursor-pointer"
                                            >
                                                Open Record
                                            </button>
                                        </div>
                                    ))
                                ) : (
                                    <div className="py-10 text-center text-slate-400">
                                        No recent activity matching this filter.
                                    </div>
                                )
                            )}
                        </div>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}
