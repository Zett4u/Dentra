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
type AssignmentTab = 'all' | 'assigned' | 'unassigned' | 'my_patients';
type ProfileTab = 'overview' | 'appointments' | 'package' | 'clinical' | 'billing' | 'documents' | 'timeline';
type ActivityFilter = 'all' | 'services' | 'transfers' | 'visits';

type TablePatientRow = (DirectoryPatientRecord & { __type: 'live' }) | (SyntheticPatientRecord & { __type: 'synthetic' });

function getCsrfHeaders(): Record<string, string> {
    const csrfMeta = typeof document !== 'undefined' ? (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null) : null;
    const xsrfMatch = typeof document !== 'undefined' ? document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/) : null;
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
    return headers;
}

export default function RegistryShell({
    auth,
    tenant,
    branch,
    navigation,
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

    const isLiveMode = Boolean(patients && !shellMetadata?.isSyntheticShell);
    const effectiveRole = actorRole ?? tenant?.role ?? auth?.user?.role ?? 'staff';
    const currentUserId = auth?.user?.id ?? 0;

    const [searchQuery, setSearchQuery] = useState(filters?.search ?? '');
    const [assignmentTab, setAssignmentTab] = useState<AssignmentTab>(
        (filters?.assignment as AssignmentTab) || 'all'
    );
    const [doctorFilterId, setDoctorFilterId] = useState<string>(
        filters?.doctor_id ? String(filters.doctor_id) : ''
    );
    const [viewMode, setViewMode] = useState<ViewMode>('normal');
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

    // Edit Patient Demographics State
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

    // Quick Package Enrollment State inside Profile Package Tab
    const [enrollPackageId, setEnrollPackageId] = useState<string>('');
    const [enrollPackageNotes, setEnrollPackageNotes] = useState('');
    const [isEnrollingPackage, setIsEnrollingPackage] = useState(false);
    const [enrollPackageError, setEnrollPackageError] = useState<string | null>(null);

    useEffect(() => {
        const hash = (formErrors as Record<string, string | undefined>).duplicate_candidate_hash;
        if (hash && hash !== formData.duplicate_candidate_hash) {
            setFormData('duplicate_candidate_hash', hash);
        }
    }, [formErrors, formData.duplicate_candidate_hash, setFormData]);

    const isReadOnly = navigation?.is_read_only ?? false;
    const canCreatePatient = permissions.canCreatePatient && !isReadOnly;
    const canModifyAssignments = isLiveMode && !isReadOnly && permissions.canEditPatient;
    const canEditMedicalAlerts = Boolean(permissions.canEditMedicalAlerts) && !isReadOnly && isLiveMode;
    const canUsePackagesModule =
        !isReadOnly && (navigation?.effective_access?.modules?.packages ?? true);

    const navigateDirectoryFilters = useCallback(
        (nextSearch: string, nextAssignment: AssignmentTab, nextDoctorId: string) => {
            if (!isLiveMode) return;
            router.get(
                '/app/patients',
                {
                    search: nextSearch || undefined,
                    assignment: nextAssignment !== 'all' ? nextAssignment : undefined,
                    doctor_id: nextDoctorId ? nextDoctorId : undefined,
                },
                {
                    preserveState: true,
                    replace: true,
                    only: ['patients', 'filters', 'tabCounts'],
                }
            );
        },
        [isLiveMode]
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

            if (!response.ok) {
                const errJson = await response.json().catch(() => ({}));
                throw new Error(errJson.message || `Unable to load patient profile (HTTP ${response.status})`);
            }

            const resData = await response.json();
            setSelectedLiveProfile(resData.patient);
            if (resData.patient?.available_packages?.length > 0) {
                setEnrollPackageId(String(resData.patient.available_packages[0].id));
            }
        } catch (err: unknown) {
            setProfileError(err instanceof Error ? err.message : 'Error fetching patient profile.');
        } finally {
            setIsProfileLoading(false);
        }
    }, []);

    // Open Profile Handler
    const handleOpenProfile = async (row: TablePatientRow, initialTab: ProfileTab = 'overview') => {
        setActiveProfileTab(initialTab);
        setIsProfileModalOpen(true);
        setEditSuccessNotice(null);
        setPatientTimeline([]);
        setPatientTimelineError(null);

        if (row.__type === 'synthetic') {
            setSelectedLiveProfile(null);
            setSelectedSyntheticPatient(row);
            setIsProfileLoading(false);
            setProfileError(null);
            return;
        }

        await fetchLiveProfileById(row.id);
    };

    const handleCloseProfile = () => {
        setIsProfileModalOpen(false);
        setSelectedLiveProfile(null);
        setSelectedSyntheticPatient(null);
        setProfileError(null);
        setEditSuccessNotice(null);
        setIsMedicalAlertsModalOpen(false);
        setEnrollPackageError(null);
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
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || `Unable to load patient activity (HTTP ${res.status})`);
            }
            const data = await res.json();
            setPatientTimeline(Array.isArray(data.activity) ? data.activity : []);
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
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || `Unable to load clinic activity feed (HTTP ${res.status})`);
            }
            const data = await res.json();
            setMasterFeedEvents(Array.isArray(data.events) ? data.events : []);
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

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const firstFieldError = data.errors
                    ? (Object.values(data.errors).flat()[0] as string | undefined)
                    : undefined;
                setDoctorActionError(firstFieldError || data.message || `Action failed (HTTP ${res.status}).`);
                return;
            }

            const msg = data.message || 'Doctor assignment updated.';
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
            const res = await fetch(`/app/patients/${selectedLiveProfile.id}`, {
                method: 'PATCH',
                headers: getCsrfHeaders(),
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
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                setMedicalAlertsError(data.message || `Unable to save medical alerts (HTTP ${res.status}).`);
                return;
            }
            if (data.patient) {
                setSelectedLiveProfile(data.patient);
            }
            setEditSuccessNotice(data.message || 'Medical alerts updated cleanly.');
            setIsMedicalAlertsModalOpen(false);
        } catch (err: unknown) {
            setMedicalAlertsError(err instanceof Error ? err.message : 'Network error saving medical alerts.');
        } finally {
            setIsSavingMedicalAlerts(false);
        }
    };

    const handleEnrollPackage = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedLiveProfile || !enrollPackageId) return;

        setIsEnrollingPackage(true);
        setEnrollPackageError(null);

        try {
            const res = await fetch(`/app/patients/${selectedLiveProfile.id}/packages/enroll`, {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: JSON.stringify({
                    package_id: Number(enrollPackageId),
                    notes: enrollPackageNotes || null,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                setEnrollPackageError(data.message || `Unable to enroll patient in package (HTTP ${res.status}).`);
                return;
            }
            setEditSuccessNotice(data.message || 'Patient enrolled in treatment package.');
            setEnrollPackageNotes('');
            await fetchLiveProfileById(selectedLiveProfile.id);
        } catch (err: unknown) {
            setEnrollPackageError(err instanceof Error ? err.message : 'Network error enrolling package.');
        } finally {
            setIsEnrollingPackage(false);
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

    const directoryTabs: Array<{ id: AssignmentTab; label: string; count: number | undefined }> = useMemo(() => {
        const list: Array<{ id: AssignmentTab; label: string; count: number | undefined }> = [
            { id: 'all', label: 'All Patients', count: tabCounts?.all },
        ];
        if (effectiveRole === 'doctor') {
            list.push({ id: 'my_patients', label: 'My Patients', count: tabCounts?.my_patients });
        }
        list.push({ id: 'assigned', label: 'Assigned', count: tabCounts?.assigned });
        list.push({ id: 'unassigned', label: 'Unassigned', count: tabCounts?.unassigned });
        return list;
    }, [effectiveRole, tabCounts]);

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
                                            navigateDirectoryFilters(chart, 'all', '');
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
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-4 pb-4 border-b border-slate-100">
                        <div>
                            <h2 className="text-xl font-bold text-[#122a50] mb-0.5 tracking-tight">
                                Patient Directory & Assignment Center
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 mb-0">
                                Manage assigned and unassigned patients, book appointments, inspect clinical charts, or transfer between doctors.
                            </p>
                        </div>

                        {/* Search Input & Actions Toolbar */}
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex items-center min-w-[210px] max-w-[300px]">
                                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                                    <i className="bi bi-search text-xs" />
                                </span>
                                <input
                                    type="search"
                                    role="searchbox"
                                    aria-label="Search patient directory"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search name, chart #, phone..."
                                    className="block w-full rounded-full border border-[#dfe6e8] bg-white py-1.5 pl-8 pr-3 text-xs text-[#122a50] placeholder:text-slate-400 focus:border-[#2897b3] focus:outline-none focus:ring-2 focus:ring-[#2897b3]/30 transition"
                                />
                            </div>

                            {isLiveMode && eligibleDoctors.length > 0 && (
                                <select
                                    aria-label="Filter by assigned doctor"
                                    data-testid="doctor-filter-select"
                                    value={doctorFilterId}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setDoctorFilterId(val);
                                        if (val && assignmentTab === 'unassigned') {
                                            setAssignmentTab('assigned');
                                        }
                                    }}
                                    className="rounded-full border border-[#dfe6e8] bg-white py-1.5 px-3 text-xs text-[#122a50] focus:border-[#2897b3] focus:outline-none"
                                >
                                    <option value="">All Doctors</option>
                                    {eligibleDoctors.map((doc) => (
                                        <option key={doc.id} value={String(doc.id)}>
                                            {doc.name}
                                        </option>
                                    ))}
                                </select>
                            )}

                            <button
                                type="button"
                                onClick={() => {
                                    if (isLiveMode) {
                                        navigateDirectoryFilters(searchQuery, assignmentTab, doctorFilterId);
                                    }
                                }}
                                className="inline-flex items-center justify-center rounded-full bg-[#354a78] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#122a50] transition shadow-xs cursor-pointer"
                            >
                                Filter
                            </button>

                            {(searchQuery !== '' || doctorFilterId !== '' || assignmentTab !== 'all') && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setDoctorFilterId('');
                                        setAssignmentTab('all');
                                        if (isLiveMode) {
                                            navigateDirectoryFilters('', 'all', '');
                                        }
                                    }}
                                    className="inline-flex items-center justify-center rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                                >
                                    Clear
                                </button>
                            )}

                            {isLiveMode && (
                                <button
                                    type="button"
                                    data-testid="open-master-activity-feed-button"
                                    onClick={() => setIsActivityModalOpen(true)}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-[#354a78] bg-white px-3.5 py-1.5 text-xs font-bold text-[#354a78] hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                                >
                                    <i className="bi bi-clock-history" />
                                    <span>All Activity Logs</span>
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

                    {/* Legacy Directory Tabs (All | My Patients | Assigned | Unassigned) */}
                    {isLiveMode && (
                        <div
                            role="tablist"
                            aria-label="Patient assignment status filter"
                            className="flex flex-wrap items-center gap-2 mb-4"
                        >
                            {directoryTabs.map((tab) => {
                                const active = assignmentTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={active}
                                        data-testid={`directory-tab-${tab.id}`}
                                        onClick={() => {
                                            setAssignmentTab(tab.id);
                                            if (tab.id === 'unassigned') {
                                                setDoctorFilterId('');
                                            }
                                        }}
                                        className={[
                                            'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer border',
                                            active
                                                ? 'bg-[#122a50] text-white border-[#122a50] shadow-xs'
                                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100',
                                        ].join(' ')}
                                    >
                                        <span>{tab.label}</span>
                                        {typeof tab.count === 'number' && (
                                            <span
                                                className={[
                                                    'rounded-full px-1.5 py-0.2 text-[10px] font-mono',
                                                    active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700',
                                                ].join(' ')}
                                            >
                                                {tab.count}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    )}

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

                    {/* RESPONSIVE PATIENT DIRECTORY TABLE */}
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
                                            Contact & Visits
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
                                                No patient records found matching the active filter.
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
                                            const assignedDocId = pt.__type === 'live' ? (pt.assigned_doctor_id ?? null) : null;
                                            const assignedDocName = pt.__type === 'live' ? (pt.assigned_doctor_name ?? null) : null;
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
                                                <tr key={id} className="hover:bg-slate-50/70 transition-colors">
                                                    {/* Name Column */}
                                                    <td className="px-4 py-3.5 align-middle">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="font-semibold text-slate-900">{name}</span>
                                                            <span className="inline-flex items-center rounded-sm bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                                                                {chart}
                                                            </span>
                                                            {isPediatric && (
                                                                <span className="inline-flex items-center rounded-sm bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                                                    Pediatric
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-xs text-slate-500 sm:hidden mt-1 space-y-0.5">
                                                            <div>
                                                                <i className="bi bi-geo-alt me-1" />
                                                                {branchName} &middot; {assignedDocName ?? 'Unassigned'}
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* Assigned Doctor / Branch Column */}
                                                    <td className="hidden md:table-cell px-4 py-3.5 align-middle text-xs">
                                                        <div className="flex flex-col items-start gap-1">
                                                            {pt.__type === 'live' ? (
                                                                assignedDocName ? (
                                                                    <span
                                                                        data-testid={`assigned-doctor-badge-${pt.id}`}
                                                                        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-900"
                                                                    >
                                                                        <i className="bi bi-person-check-fill text-emerald-600" />
                                                                        <span>{assignedDocName}</span>
                                                                    </span>
                                                                ) : (
                                                                    <span
                                                                        data-testid={`unassigned-doctor-badge-${pt.id}`}
                                                                        className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800"
                                                                    >
                                                                        <i className="bi bi-person-dash text-amber-600" />
                                                                        <span>Unassigned</span>
                                                                    </span>
                                                                )
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs text-slate-700">
                                                                    <i className="bi bi-person-badge text-slate-500" />
                                                                    <span>Dr. Assigned ({branchName})</span>
                                                                </span>
                                                            )}
                                                            <span className="text-[11px] text-slate-400 font-mono inline-flex items-center gap-1">
                                                                <span>Branch:</span>
                                                                <span className="font-semibold text-slate-500">{branchName}</span>
                                                            </span>
                                                        </div>
                                                    </td>

                                                    {/* Contact Info & Visit History Column */}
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
                                                            <div className="text-[11px] text-slate-400">
                                                                {visitsCount} {visitsCount === 1 ? 'visit' : 'visits'} &middot; {lastVisitDisplay}
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* Actions Column */}
                                                    <td className="text-end px-4 py-3.5 align-middle whitespace-nowrap">
                                                        <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                                            {/* 1. Patient Record */}
                                                            <button
                                                                type="button"
                                                                aria-label="Open Drawer"
                                                                title="Patient Record"
                                                                data-testid={`patient-record-btn-${id}`}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleOpenProfile(pt);
                                                                }}
                                                                className="rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
                                                            >
                                                                <i className="bi bi-person-lines-fill" />
                                                                <span>Patient Record</span>
                                                            </button>

                                                            {/* 2. Workspace */}
                                                            <button
                                                                type="button"
                                                                disabled={!isLiveMode}
                                                                title={
                                                                    isLiveMode
                                                                        ? pt.__type === 'live' && pt.latest_visit_id
                                                                            ? `Open Clinical Encounter #${pt.latest_visit_id}`
                                                                            : 'Open Treatment Ledger & Chart'
                                                                        : 'Workspace inactive in synthetic preview'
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
                                                                    'rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-cyan-300 text-cyan-700',
                                                                    isLiveMode
                                                                        ? 'hover:bg-cyan-50 hover:text-cyan-900 transition cursor-pointer'
                                                                        : 'opacity-55 cursor-not-allowed',
                                                                ].join(' ')}
                                                            >
                                                                <i className="bi bi-journal-medical" />
                                                                <span>Workspace</span>
                                                            </button>

                                                            {/* 3. Appt. */}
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
                                                                    'rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-[#354a78] text-[#354a78]',
                                                                    isLiveMode && !isReadOnly
                                                                        ? 'hover:bg-[#354a78]/10 transition cursor-pointer'
                                                                        : 'opacity-55 cursor-not-allowed',
                                                                ].join(' ')}
                                                            >
                                                                <i className="bi bi-calendar-plus" />
                                                                <span>Appt.</span>
                                                            </button>

                                                            {/* 4. Assign (when unassigned and authorized in operational mode) */}
                                                            {pt.__type === 'live' && canAssignThisRow && (
                                                                <button
                                                                    type="button"
                                                                    data-testid={`assign-patient-btn-${pt.id}`}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        openDoctorActionModal('assign', {
                                                                            id: pt.id,
                                                                            name,
                                                                            chart_number: chart,
                                                                            assigned_doctor_id: null,
                                                                            assigned_doctor_name: null,
                                                                        });
                                                                    }}
                                                                    className="rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 transition cursor-pointer"
                                                                >
                                                                    <i className="bi bi-person-plus" />
                                                                    <span>{effectiveRole === 'doctor' ? 'Assign to Me' : 'Assign'}</span>
                                                                </button>
                                                            )}

                                                            {/* 5. Transfer & Release (when assigned and authorized in operational mode) */}
                                                            {pt.__type === 'live' && canTransferOrReleaseThisRow && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        data-testid={`transfer-patient-btn-${pt.id}`}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            openDoctorActionModal('transfer', {
                                                                                id: pt.id,
                                                                                name,
                                                                                chart_number: chart,
                                                                                assigned_doctor_id: assignedDocId,
                                                                                assigned_doctor_name: assignedDocName,
                                                                            });
                                                                        }}
                                                                        className="rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-[#354a78] text-[#354a78] hover:bg-[#354a78]/10 transition cursor-pointer"
                                                                    >
                                                                        <i className="bi bi-arrow-left-right" />
                                                                        <span>Transfer</span>
                                                                    </button>

                                                                    <button
                                                                        type="button"
                                                                        data-testid={`release-patient-btn-${pt.id}`}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            openDoctorActionModal('release', {
                                                                                id: pt.id,
                                                                                name,
                                                                                chart_number: chart,
                                                                                assigned_doctor_id: assignedDocId,
                                                                                assigned_doctor_name: assignedDocName,
                                                                            });
                                                                        }}
                                                                        className="rounded-full font-semibold shadow-2xs inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 border border-red-300 text-red-700 hover:bg-red-50 transition cursor-pointer"
                                                                    >
                                                                        <i className="bi bi-person-dash" />
                                                                        <span>Release</span>
                                                                    </button>
                                                                </>
                                                            )}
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

                    {/* Pagination Footer */}
                    <div className="flex flex-wrap justify-between items-center mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 gap-2">
                        <span>
                            Showing {tableData.length} records{' '}
                            {isLiveMode && patients ? `of ${patients.total} records · Page ${patients.current_page}` : '· Page 1'}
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
                 PATIENT REGISTRATION MODAL
            ═══════════════════════════════════════════ */}
            {registrationModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
                    role="dialog"
                    aria-modal="true"
                    aria-label={shellMetadata.isSyntheticShell ? 'Register New Patient (S1-06 UI Shell)' : `Register New Patient (${shellMetadata.phase})`}
                >
                    <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border-0 overflow-hidden flex flex-col max-h-[92vh]">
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
                                {selectedLiveProfile && !isReadOnly && (
                                    <>
                                        <a
                                            href={`/app/calendar?patient_id=${selectedLiveProfile.id}`}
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
                                                    <span>Avail Package</span>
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
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-white font-bold text-lg shadow-xs">
                                                {selectedLiveProfile?.full_name_formatted?.charAt(0) ??
                                                    selectedSyntheticPatient?.fullNameFormatted?.charAt(0) ??
                                                    'P'}
                                            </div>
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
                                                        {selectedLiveProfile?.age_years ?? selectedSyntheticPatient?.ageYears ?? 'N/A'} yrs old
                                                    </span>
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
                                                                Transfer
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
                                                                Release
                                                            </button>
                                                        </>
                                                    )}
                                            </div>
                                        )}
                                    </div>

                                    {/* 7 Clean Section Navigation Tabs (Legacy Parity) */}
                                    <div className="flex flex-wrap border-b border-slate-200 gap-3 text-xs font-semibold">
                                        {[
                                            { id: 'overview' as ProfileTab, label: 'Overview' },
                                            { id: 'appointments' as ProfileTab, label: 'Appointments' },
                                            { id: 'package' as ProfileTab, label: 'Package' },
                                            { id: 'clinical' as ProfileTab, label: 'Treatment Ledger' },
                                            { id: 'billing' as ProfileTab, label: 'Billing' },
                                            {
                                                id: 'documents' as ProfileTab,
                                                label: `Documents (${selectedLiveProfile?.documents?.length ?? 0})`,
                                            },
                                            { id: 'timeline' as ProfileTab, label: 'Timeline & Activity' },
                                        ].map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                data-testid={`profile-tab-${tab.id}`}
                                                onClick={() => setActiveProfileTab(tab.id)}
                                                className={[
                                                    'pb-2 px-1 transition-all border-b-2 cursor-pointer',
                                                    activeProfileTab === tab.id
                                                        ? 'border-[#354a78] text-[#354a78] font-bold'
                                                        : 'border-transparent text-slate-400 hover:text-slate-600',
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
                                                            ₱{(selectedLiveProfile.total_outstanding ?? 0).toFixed(2)}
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

                                    {/* Tab 3: Treatment Package */}
                                    {activeProfileTab === 'package' && (
                                        <div className="space-y-4 text-xs" data-testid="profile-package-tab">
                                            {selectedLiveProfile?.active_package ? (
                                                <div className="space-y-3">
                                                    <div className="p-4 rounded-xl border border-cyan-200 bg-cyan-50/50 space-y-2">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div>
                                                                <span className="text-[10px] uppercase font-bold text-cyan-800 block">
                                                                    Active Treatment Package ({selectedLiveProfile.active_package.payment_type})
                                                                </span>
                                                                <h5 className="text-sm font-extrabold text-[#122a50]">
                                                                    {selectedLiveProfile.active_package.package_name}
                                                                </h5>
                                                            </div>
                                                            <span className="rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-900">
                                                                {selectedLiveProfile.active_package.status}
                                                            </span>
                                                        </div>

                                                        <div className="grid grid-cols-3 gap-2 pt-2">
                                                            <div className="p-2 bg-white rounded-lg border border-slate-200">
                                                                <span className="text-[10px] text-slate-400 uppercase block">Contract Total</span>
                                                                <span className="font-mono font-bold text-[#122a50]">
                                                                    ₱{selectedLiveProfile.active_package.total_payable.toFixed(2)}
                                                                </span>
                                                            </div>
                                                            <div className="p-2 bg-white rounded-lg border border-emerald-200">
                                                                <span className="text-[10px] text-emerald-700 uppercase block">Paid</span>
                                                                <span className="font-mono font-bold text-emerald-800">
                                                                    ₱{selectedLiveProfile.active_package.amount_paid.toFixed(2)}
                                                                </span>
                                                            </div>
                                                            <div className="p-2 bg-white rounded-lg border border-rose-200">
                                                                <span className="text-[10px] text-rose-700 uppercase block">Remaining</span>
                                                                <span className="font-mono font-bold text-rose-800">
                                                                    ₱{selectedLiveProfile.active_package.remaining_balance.toFixed(2)}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        {selectedLiveProfile.active_package.total_payable > 0 && (
                                                            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden mt-1">
                                                                <div
                                                                    className="h-full bg-emerald-600 transition-all"
                                                                    style={{
                                                                        width: `${Math.min(
                                                                            100,
                                                                            Math.round(
                                                                                (selectedLiveProfile.active_package.amount_paid /
                                                                                    selectedLiveProfile.active_package.total_payable) *
                                                                                    100
                                                                            )
                                                                        )}%`,
                                                                    }}
                                                                />
                                                            </div>
                                                        )}
                                                    </div>

                                                    {selectedLiveProfile.active_package.payments.length > 0 ? (
                                                        <div className="overflow-x-auto rounded-xl border border-slate-200">
                                                            <table className="w-full text-left border-collapse text-[11px]">
                                                                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                                                                    <tr>
                                                                        <th className="p-2">Date</th>
                                                                        <th className="p-2">Installment Remarks</th>
                                                                        <th className="p-2">Method</th>
                                                                        <th className="p-2 text-right">Amount</th>
                                                                        <th className="p-2 text-right">New Balance</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y divide-slate-100">
                                                                    {selectedLiveProfile.active_package.payments.map((pay) => (
                                                                        <tr key={pay.id}>
                                                                            <td className="p-2">{pay.payment_date ?? 'N/A'}</td>
                                                                            <td className="p-2 font-medium text-slate-800">{pay.remarks}</td>
                                                                            <td className="p-2 uppercase">{pay.payment_method}</td>
                                                                            <td className="p-2 text-right font-mono text-emerald-700">
                                                                                ₱{pay.amount_paid.toFixed(2)}
                                                                            </td>
                                                                            <td className="p-2 text-right font-mono font-bold text-[#122a50]">
                                                                                ₱{pay.new_balance.toFixed(2)}
                                                                            </td>
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                    ) : (
                                                        <p className="text-[11px] text-slate-500">
                                                            No installment payments recorded yet for this package.
                                                        </p>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="space-y-3">
                                                    <div className="p-5 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                                                        No active treatment package enrolled for this patient.
                                                    </div>

                                                    {selectedLiveProfile &&
                                                        canUsePackagesModule &&
                                                        (selectedLiveProfile.available_packages?.length ?? 0) > 0 && (
                                                            <form
                                                                onSubmit={handleEnrollPackage}
                                                                className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3"
                                                            >
                                                                <h6 className="font-bold text-[#122a50]">Enroll in Clinic Treatment Package</h6>
                                                                {enrollPackageError && (
                                                                    <p className="text-red-700 font-semibold">{enrollPackageError}</p>
                                                                )}
                                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                                    <div>
                                                                        <label htmlFor="enrollPkgSelect" className="block text-[11px] font-semibold text-slate-600 mb-1">
                                                                            Package
                                                                        </label>
                                                                        <select
                                                                            id="enrollPkgSelect"
                                                                            value={enrollPackageId}
                                                                            onChange={(e) => setEnrollPackageId(e.target.value)}
                                                                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                                                                        >
                                                                            {selectedLiveProfile.available_packages?.map((pkg) => (
                                                                                <option key={pkg.id} value={String(pkg.id)}>
                                                                                    {pkg.package_name} — ₱{pkg.contract_amount.toFixed(2)}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                    </div>
                                                                    <div>
                                                                        <label htmlFor="enrollPkgNotes" className="block text-[11px] font-semibold text-slate-600 mb-1">
                                                                            Enrollment Notes (Optional)
                                                                        </label>
                                                                        <input
                                                                            id="enrollPkgNotes"
                                                                            type="text"
                                                                            value={enrollPackageNotes}
                                                                            onChange={(e) => setEnrollPackageNotes(e.target.value)}
                                                                            placeholder="Agreement or installment notes..."
                                                                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                                                                        />
                                                                    </div>
                                                                </div>
                                                                <div className="flex justify-end">
                                                                    <button
                                                                        type="submit"
                                                                        disabled={isEnrollingPackage}
                                                                        data-testid="submit-enroll-package-btn"
                                                                        className="rounded-full bg-[#354a78] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#122a50] disabled:opacity-50 cursor-pointer"
                                                                    >
                                                                        {isEnrollingPackage ? 'Enrolling...' : 'Confirm Package Enrollment'}
                                                                    </button>
                                                                </div>
                                                            </form>
                                                        )}
                                                </div>
                                            )}

                                            {selectedLiveProfile?.package_history && selectedLiveProfile.package_history.length > 0 && (
                                                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                                                    <h6 className="font-bold text-slate-600 uppercase text-[10px]">
                                                        Previous / Completed Packages
                                                    </h6>
                                                    {selectedLiveProfile.package_history.map((hist) => (
                                                        <div
                                                            key={hist.id}
                                                            className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50"
                                                        >
                                                            <span className="font-semibold text-[#122a50]">{hist.package_name}</span>
                                                            <span className="font-mono text-slate-600">
                                                                Paid ₱{hist.amount_paid.toFixed(2)} / ₱{hist.total_payable.toFixed(2)} &middot; {hist.status}
                                                            </span>
                                                        </div>
                                                    ))}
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

                                    {/* Tab 5: Billing & Invoices */}
                                    {activeProfileTab === 'billing' && (
                                        <div className="space-y-3 text-xs" data-testid="profile-billing-tab">
                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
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
                                                <div className="p-2.5 rounded-xl border border-amber-200 bg-amber-50/60">
                                                    <span className="text-[10px] uppercase text-amber-800 block">Package Balance</span>
                                                    <span className="font-bold text-sm text-amber-900 font-mono">
                                                        ₱{(selectedLiveProfile?.package_remaining_balance ?? 0).toFixed(2)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50/60">
                                                    <span className="text-[10px] uppercase text-rose-700 block">Total Outstanding</span>
                                                    <span className="font-bold text-sm text-rose-800 font-mono">
                                                        ₱{(selectedLiveProfile?.total_outstanding ?? selectedLiveProfile?.billing_totals?.balance_due ?? 0).toFixed(2)}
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
                                                            <a
                                                                href={doc.view_url}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="rounded-full border border-[#354a78] bg-white px-3 py-1 text-[11px] font-bold text-[#354a78] hover:bg-slate-100"
                                                            >
                                                                View File
                                                            </a>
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
                 PATIENT DEMOGRAPHICS EDIT MODAL
            ═══════════════════════════════════════════ */}
            {isEditModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs transition-opacity"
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
                                            required
                                            placeholder="09XXXXXXXXX or +63..."
                                        />
                                    </div>
                                </div>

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
                                        <span>Save Changes</span>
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
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto bg-slate-950/60 backdrop-blur-xs"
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
                                    <select
                                        id="doctorTargetSelect"
                                        data-testid="doctor-action-select"
                                        required
                                        disabled={doctorModalMode === 'assign' && effectiveRole === 'doctor'}
                                        value={selectedDoctorId}
                                        onChange={(e) => setSelectedDoctorId(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#122a50]"
                                    >
                                        <option value="">Select verified doctor...</option>
                                        {eligibleDoctors
                                            .filter((d) =>
                                                doctorModalMode === 'transfer' ? d.id !== doctorActionTarget.assigned_doctor_id : true
                                            )
                                            .map((doc) => (
                                                <option key={doc.id} value={String(doc.id)}>
                                                    {doc.name} — {doc.specialization}
                                                </option>
                                            ))}
                                    </select>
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
                                type="search"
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
