import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { BottomSheet } from '@/Components/mobile/BottomSheet';
import { Head, router, usePage } from '@inertiajs/react';
import type {
    EligibleDoctorOption,
    PatientProfileRecord,
    PatientRegistryPermissions,
    SharedInertiaProps,
} from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Modal } from '@/Components/ui/Modal';
import { PersistentPatientHeader } from '@/Pages/Patients/Components/PersistentPatientHeader';
import { EditPatientDrawer } from '@/Pages/Patients/Components/EditPatientDrawer';
import { OverviewTab } from '@/Pages/Patients/Components/Tabs/OverviewTab';
import { AppointmentsTab } from '@/Pages/Patients/Components/Tabs/AppointmentsTab';
import { PackageTab } from '@/Pages/Patients/Components/Tabs/PackageTab';
import { LedgerTab } from '@/Pages/Patients/Components/Tabs/LedgerTab';
import { BillingTab } from '@/Pages/Patients/Components/Tabs/BillingTab';
import { TimelineTab } from '@/Pages/Patients/Components/Tabs/TimelineTab';
import { ClinicalNotesAndDocsHistory } from '@/Components/Clinical/ClinicalNotesAndDocsHistory';
import { CreateAppointmentModal } from '@/Pages/Appointments/CreateAppointmentModal';
import type { TreatmentLedgerHandle } from '@/Components/Clinical/TreatmentLedger';
import type { NotesAndDocsHandle } from '@/Components/Clinical/NotesAndDocsPanel';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';

export type WorkspaceTabId =
    | 'overview'
    | 'appointments'
    | 'package'
    | 'ledger'
    | 'billing'
    | 'timeline';

export interface WorkspacePageProps extends SharedInertiaProps {
    patient: PatientProfileRecord;
    activeTab?: string;
    permissions?: PatientRegistryPermissions;
    eligibleDoctors?: EligibleDoctorOption[];
}

export default function Workspace({
    patient: initialPatient,
    activeTab: initialActiveTab = 'overview',
    permissions: initialPermissions,
    eligibleDoctors = [],
}: WorkspacePageProps) {
    const page = usePage<WorkspacePageProps>();
    const effectiveAccess = page.props.effectiveAccess;
    const isReadOnly = Boolean(page.props.subscriptionSummary?.status && ['expired', 'suspended'].includes(page.props.subscriptionSummary.status));

    // Dynamic state for patient record
    const [patient, setPatient] = useState<PatientProfileRecord>(initialPatient);

    // Keep state in sync if prop changes from Inertia visit
    useEffect(() => {
        setPatient(initialPatient);
    }, [initialPatient]);

    // Active tab state synced with URL query parameter
    const [activeTab, setActiveTab] = useState<WorkspaceTabId>(() => {
        const urlParams = new URLSearchParams(window.location.search);
        let tabParam = urlParams.get('tab') as string | null;
        if (tabParam === 'treatment') tabParam = 'ledger';
        const validTabs: WorkspaceTabId[] = [
            'overview',
            'appointments',
            'package',
            'ledger',
            'billing',
            'timeline',
        ];
        if (tabParam && validTabs.includes(tabParam as WorkspaceTabId)) {
            return tabParam as WorkspaceTabId;
        }
        let initTab = initialActiveTab;
        if (initTab === 'treatment') initTab = 'ledger';
        if (initTab && validTabs.includes(initTab as WorkspaceTabId)) {
            return initTab as WorkspaceTabId;
        }
        return 'overview';
    });

    const handleSwitchTab = useCallback((newTab: WorkspaceTabId) => {
        setActiveTab(newTab);
        const url = new URL(window.location.href);
        url.searchParams.set('tab', newTab);
        window.history.replaceState({}, '', url.toString());
    }, []);

    // Listen for browser back / forward navigation
    useEffect(() => {
        const handlePopState = () => {
            const urlParams = new URLSearchParams(window.location.search);
            let tabParam = urlParams.get('tab') as string | null;
            if (tabParam === 'treatment') tabParam = 'ledger';
            const validTabs: WorkspaceTabId[] = [
                'overview',
                'appointments',
                'package',
                'ledger',
                'billing',
                'timeline',
            ];
            if (tabParam && validTabs.includes(tabParam as WorkspaceTabId)) {
                setActiveTab(tabParam as WorkspaceTabId);
            }
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    // Canonical Treatment Ledger ref for direct toolbar commands
    const ledgerRef = useRef<TreatmentLedgerHandle>(null);
    const notesDocsRef = useRef<NotesAndDocsHandle>(null);

    // Notes & Docs Modal State
    const [isNotesDocsModalOpen, setIsNotesDocsModalOpen] = useState(false);
    const [isTabSheetOpen, setIsTabSheetOpen] = useState(false);

    // Compute permissions if not passed explicitly
    const permissions: PatientRegistryPermissions = useMemo(() => {
        if (initialPermissions) return initialPermissions;
        const caps = page.props.capabilities || {};
        const act = (effectiveAccess?.actions || {}) as Record<string, boolean | undefined>;
        const isSoloPracticeAdmin = Boolean(
            (effectiveAccess?.is_admin || page.props.tenant?.role === 'admin' || page.props.tenant?.role === 'org_owner') &&
            (effectiveAccess?.operations_mode === 'solo_practice' || page.props.tenant?.operations_mode === 'solo_practice')
        );
        return {
            canViewPatients: Boolean(caps['patients.view'] || act.patients_view),
            canCreatePatient: Boolean(caps['patients.create'] || act.patients_create),
            canEditPatient: Boolean(caps['patients.edit'] || act.patients_edit),
            canViewMedicalAlerts: Boolean(caps['clinical_records.read_limited'] || caps['clinical_records.read'] || act.clinical_read || isSoloPracticeAdmin),
            canEditMedicalAlerts: Boolean(caps['clinical_records.write'] || act.clinical_write || isSoloPracticeAdmin),
        };
    }, [initialPermissions, page.props.capabilities, effectiveAccess, page.props.tenant]);

    // Modals & Drawer States
    const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
    const [isCreateApptModalOpen, setIsCreateApptModalOpen] = useState(false);

    // Doctor Action Modal State
    const [doctorModalMode, setDoctorModalMode] = useState<'assign' | 'transfer' | 'release' | null>(null);
    const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
    const [doctorActionReason, setDoctorActionReason] = useState<string>('');
    const [isDoctorSubmitting, setIsDoctorSubmitting] = useState(false);
    const [doctorActionError, setDoctorActionError] = useState<string | null>(null);

    // Medical Alerts Modal State
    const [isMedicalAlertsModalOpen, setIsMedicalAlertsModalOpen] = useState(false);
    const [allergiesInput, setAllergiesInput] = useState('');
    const [medicalAlertsInput, setMedicalAlertsInput] = useState('');
    const [isSavingAlerts, setIsSavingAlerts] = useState(false);
    const [alertsError, setAlertsError] = useState<string | null>(null);

    // Notification toast
    const [globalNotice, setGlobalNotice] = useState<string | null>(null);

    const getCsrfHeaders = (): Record<string, string> => {
        const token = getCsrfToken();
        return {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { 'X-CSRF-TOKEN': token } : {}),
        };
    };

    // Refresh patient payload from server
    const handleRefreshPatient = useCallback(async () => {
        try {
            const res = await fetch(`/app/patients/${patient.id}`, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });
            const parsed = await safeJson<{ success: boolean; patient: PatientProfileRecord }>(res);
            if (parsed.ok && parsed.data?.patient) {
                setPatient(parsed.data.patient);
            }
        } catch {
            // Fallback to Inertia reload
            router.reload({ only: ['patient'] });
        }
    }, [patient.id]);

    // Doctor Action Handlers
    const handleOpenDoctorAction = (mode: 'assign' | 'transfer' | 'release') => {
        setDoctorModalMode(mode);
        setDoctorActionReason('');
        setDoctorActionError(null);

        if (mode === 'assign') {
            setSelectedDoctorId(eligibleDoctors[0] ? String(eligibleDoctors[0].id) : '');
        } else if (mode === 'transfer') {
            const currentDocId = patient.assigned_doctor?.id;
            const otherDoc = eligibleDoctors.find((d) => d.id !== currentDocId);
            setSelectedDoctorId(otherDoc ? String(otherDoc.id) : '');
        } else {
            setSelectedDoctorId('');
        }
    };

    const handleSubmitDoctorAction = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!doctorModalMode) return;
        setIsDoctorSubmitting(true);
        setDoctorActionError(null);

        try {
            const endpoint =
                doctorModalMode === 'assign'
                    ? `/app/patients/${patient.id}/assign-doctor`
                    : doctorModalMode === 'transfer'
                        ? `/app/patients/${patient.id}/transfer-doctor`
                        : `/app/patients/${patient.id}/release-doctor`;

            const payload =
                doctorModalMode === 'release'
                    ? { reason: doctorActionReason }
                    : { doctor_id: Number(selectedDoctorId), reason: doctorActionReason || undefined };

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: JSON.stringify(payload),
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed doctor action (${parsed.status})`);
            }

            const msg = parsed.data?.message || 'Doctor assignment updated successfully.';
            setGlobalNotice(msg);
            setDoctorModalMode(null);
            await handleRefreshPatient();
        } catch (err: unknown) {
            setDoctorActionError(err instanceof Error ? err.message : 'Error submitting doctor assignment change.');
        } finally {
            setIsDoctorSubmitting(false);
        }
    };

    // Medical Alerts Handlers
    const handleOpenMedicalAlerts = () => {
        setAllergiesInput(patient.allergies_summary || '');
        setMedicalAlertsInput(patient.medical_alerts_summary || '');
        setAlertsError(null);
        setIsMedicalAlertsModalOpen(true);
    };

    const handleSaveMedicalAlerts = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSavingAlerts(true);
        setAlertsError(null);

        try {
            const res = await fetch(`/app/patients/${patient.id}/medical-alerts`, {
                method: 'PATCH',
                headers: getCsrfHeaders(),
                body: JSON.stringify({
                    allergies_summary: allergiesInput,
                    medical_alerts_summary: medicalAlertsInput,
                }),
            });

            const parsed = await safeJson<{ message?: string; patient?: PatientProfileRecord }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed to update medical alerts (${parsed.status})`);
            }

            setGlobalNotice(parsed.data?.message || 'Medical & allergy alerts updated chairside.');
            setIsMedicalAlertsModalOpen(false);
            if (parsed.data?.patient) {
                setPatient(parsed.data.patient);
            } else {
                await handleRefreshPatient();
            }
        } catch (err: unknown) {
            setAlertsError(err instanceof Error ? err.message : 'Error saving medical alerts.');
        } finally {
            setIsSavingAlerts(false);
        }
    };

    // Tab configurations
    const tabs: Array<{ id: WorkspaceTabId; label: string; icon: string; count?: number }> = [
        { id: 'overview', label: 'Overview', icon: 'bi-grid-1x2' },
        { id: 'appointments', label: 'Appointments', icon: 'bi-calendar-week', count: patient.appointments?.length },
        { id: 'package', label: 'Packages', icon: 'bi-box-seam' },
        { id: 'ledger', label: 'Workspace', icon: 'bi-activity', count: patient.index_card?.length },
        { id: 'billing', label: 'Billing', icon: 'bi-receipt', count: patient.billing?.length },
        { id: 'timeline', label: 'History', icon: 'bi-clock-history' },
    ];

    // Mobile selector: first tab + active tab always visible; the rest live in the More sheet.
    const mobileVisibleTabs = (() => {
        const ids = new Set<WorkspaceTabId>([tabs[0]!.id, activeTab]);
        if (ids.size < 2 && tabs[1]) ids.add(tabs[1].id);
        return tabs.filter((t) => ids.has(t.id));
    })();

    return (
        <AppShellLayout>
            <Head title={`${patient.full_name_formatted} (${patient.chart_number}) · Patient Workspace`} />

            <div className="min-h-screen bg-slate-50/50 pb-20">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
                    {/* Global Success Notification */}
                    {globalNotice && (
                        <div className="mb-4 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between shadow-2xs">
                            <div className="flex items-center gap-2">
                                <i className="bi bi-check-circle-fill text-emerald-600 text-base" />
                                <span>{globalNotice}</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setGlobalNotice(null)}
                                className="text-emerald-700 hover:text-emerald-900 p-1"
                            >
                                <i className="bi bi-x-lg text-xs" />
                            </button>
                        </div>
                    )}

                    {/* Persistent Patient Identity Header */}
                    <PersistentPatientHeader
                        patient={patient}
                        isReadOnly={isReadOnly}
                        permissions={permissions}
                        eligibleDoctors={eligibleDoctors}
                        onOpenEditDrawer={() => setIsEditDrawerOpen(true)}
                        onBookAppointment={() => setIsCreateApptModalOpen(true)}
                        onDoctorAction={handleOpenDoctorAction}
                        onUpdateMedicalAlerts={handleOpenMedicalAlerts}
                        onViewTimeline={() => handleSwitchTab('timeline')}
                    />

                    {/* Navigation Bar — Desktop (unchanged) */}
                    <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs p-1.5 mb-6 overflow-x-auto" data-testid="patient-tabs-container">
                        <nav className="flex items-center gap-1.5 min-w-max" role="tablist" aria-label="Patient Workspace Sections">
                            {tabs.map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        role="tab"
                                        aria-selected={isActive}
                                        data-testid={`workspace-tab-${tab.id}`}
                                        onClick={() => handleSwitchTab(tab.id)}
                                        className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition cursor-pointer ${isActive
                                            ? 'bg-[#354a78] text-white shadow-xs'
                                            : 'text-slate-600 hover:text-[#122a50] hover:bg-slate-100/80'
                                            }`}
                                    >
                                        <i className={`bi ${tab.icon}`} />
                                        <span>{tab.label}</span>
                                        {tab.count !== undefined && tab.count > 0 && (
                                            <span
                                                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                                                    }`}
                                            >
                                                {tab.count}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </nav>
                    </div>

                    {/* Navigation Bar — Mobile: active tab always visible + More bottom sheet */}
                    <div className="md:hidden bg-slate-100/80 rounded-xl p-1 mb-4" data-testid="patient-tabs-mobile">
                        <div className="flex items-center gap-1" role="tablist" aria-label="Patient Workspace Sections (mobile)">
                            {mobileVisibleTabs.map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        role="tab"
                                        aria-selected={isActive}
                                        data-testid={`workspace-tab-m-${tab.id}`}
                                        onClick={() => handleSwitchTab(tab.id)}
                                        className={`grow shrink-0 inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg font-bold text-xs whitespace-nowrap transition cursor-pointer ${isActive
                                            ? 'bg-[#122a50] text-white shadow-xs'
                                            : 'text-slate-600 hover:bg-white/70'
                                            }`}
                                    >
                                        <span>{tab.label}</span>
                                        {tab.count !== undefined && tab.count > 0 && (
                                            <span className={`px-1.5 rounded-full text-[10px] font-mono ${isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                                                {tab.count}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                            <button
                                type="button"
                                data-testid="patient-tabs-more"
                                aria-haspopup="dialog"
                                aria-expanded={isTabSheetOpen}
                                aria-label={`More sections (${tabs.length - mobileVisibleTabs.length} more)`}
                                onClick={() => setIsTabSheetOpen(true)}
                                className="shrink-0 inline-flex items-center justify-center gap-1 px-2.5 min-h-[40px] rounded-lg border border-slate-300 bg-white text-slate-700 font-bold text-xs cursor-pointer"
                            >
                                <span>More</span>
                                <span className="px-1.5 rounded-full bg-slate-200 text-[10px] font-mono">{tabs.length - mobileVisibleTabs.length}</span>
                                <i className="bi bi-chevron-up text-[10px]" aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    <BottomSheet
                        isOpen={isTabSheetOpen}
                        onClose={() => setIsTabSheetOpen(false)}
                        title="Patient Record Sections"
                        subtitle="Choose a section"
                        testId="patient-tabs-sheet"
                    >
                        <div className="space-y-1.5 py-1" role="menu" aria-label="Patient record sections">
                            {tabs.map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={isActive}
                                        aria-current={isActive ? 'page' : undefined}
                                        data-testid={`patient-sheet-tab-${tab.id}`}
                                        onClick={() => { handleSwitchTab(tab.id); setIsTabSheetOpen(false); }}
                                        className={`w-full flex items-center justify-between gap-3 px-3.5 min-h-[48px] rounded-xl border text-sm font-semibold text-left cursor-pointer transition-colors ${isActive
                                            ? 'border-[#122a50] bg-[#122a50] text-white'
                                            : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                                            }`}
                                    >
                                        <span className="inline-flex items-center gap-2.5 min-w-0">
                                            <i className={`bi ${tab.icon} text-base`} aria-hidden="true" />
                                            <span className="truncate">{tab.label}</span>
                                            {tab.count !== undefined && tab.count > 0 && (
                                                <span className={`px-1.5 rounded-full text-[10px] font-mono ${isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>{tab.count}</span>
                                            )}
                                        </span>
                                        {isActive && <i className="bi bi-check2 text-base" aria-hidden="true" />}
                                    </button>
                                );
                            })}
                        </div>
                    </BottomSheet>

                    {/* Tab Panels */}
                    <main role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`workspace-tab-${activeTab}`}>
                        {activeTab === 'overview' && (
                            <OverviewTab
                                patient={patient}
                                isReadOnly={isReadOnly}
                                onNavigateTab={handleSwitchTab}
                                onBookAppointment={() => setIsCreateApptModalOpen(true)}
                            />
                        )}

                        {activeTab === 'appointments' && (
                            <AppointmentsTab
                                patient={patient}
                                isReadOnly={isReadOnly}
                                onBookAppointment={() => setIsCreateApptModalOpen(true)}
                                onRefreshPatient={handleRefreshPatient}
                            />
                        )}

                        {activeTab === 'package' && (
                            <PackageTab
                                patient={patient}
                                isReadOnly={isReadOnly}
                                onPaymentRecorded={handleRefreshPatient}
                            />
                        )}

                        {activeTab === 'ledger' && (
                            <LedgerTab
                                patient={patient}
                                isReadOnly={isReadOnly}
                                ledgerRef={ledgerRef}
                                notesDocsRef={notesDocsRef}
                                onRefreshPatient={handleRefreshPatient}
                            />
                        )}

                        {activeTab === 'billing' && (
                            <BillingTab
                                patient={patient}
                                isReadOnly={isReadOnly}
                                onRefreshPatient={handleRefreshPatient}
                            />
                        )}

                        {activeTab === 'timeline' && (
                            <TimelineTab
                                patient={patient}
                                canViewClinical={permissions.canViewMedicalAlerts}
                            />
                        )}
                    </main>
                </div>
            </div>

            {/* Slide-Over Edit Patient Information Drawer */}
            <EditPatientDrawer
                isOpen={isEditDrawerOpen}
                onClose={() => setIsEditDrawerOpen(false)}
                patient={patient}
                onPatientUpdated={(updated, notice) => {
                    setPatient(updated);
                    if (notice) setGlobalNotice(notice);
                }}
            />

            {/* Create Appointment Modal */}
            <CreateAppointmentModal
                isOpen={isCreateApptModalOpen}
                onClose={() => setIsCreateApptModalOpen(false)}
                dentists={eligibleDoctors.map((d) => ({
                    id: d.id,
                    name: d.name,
                    specialization: d.specialization,
                    license_number: d.license_number || '',
                }))}
                patients={[
                    {
                        id: patient.id,
                        chart_number: patient.chart_number,
                        name: patient.full_name_formatted,
                        dob: patient.date_of_birth,
                    },
                ]}
                defaultDentistId={patient.assigned_doctor?.id}
                branchName={patient.primary_branch?.name}
                onAppointmentCreated={() => {
                    setIsCreateApptModalOpen(false);
                    setGlobalNotice('New appointment booked successfully.');
                    handleRefreshPatient();
                }}
            />

            {/* Doctor Assignment / Transfer / Release Modal */}
            <Modal
                isOpen={Boolean(doctorModalMode)}
                onClose={() => setDoctorModalMode(null)}
                title={
                    doctorModalMode === 'assign'
                        ? 'Assign Patient to Doctor'
                        : doctorModalMode === 'transfer'
                            ? 'Transfer Patient to Another Doctor'
                            : 'Release Patient from Assigned Doctor'
                }
                subtitle={`Patient: ${patient.full_name_formatted} &middot; Chart: ${patient.chart_number}`}
                size="md"
            >
                <form id="doctor-action-form" onSubmit={handleSubmitDoctorAction} className="space-y-4">
                    {doctorActionError && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
                            {doctorActionError}
                        </div>
                    )}

                    {doctorModalMode !== 'release' && (
                        <div>
                            <label htmlFor="selectedDoctor" className="block text-xs font-bold text-slate-700 mb-1">
                                Select Verified Doctor *
                            </label>
                            <select
                                id="selectedDoctor"
                                data-testid="doctor-action-select"
                                required
                                value={selectedDoctorId}
                                onChange={(e) => setSelectedDoctorId(e.target.value)}
                                className="w-full rounded-xl border border-slate-300 p-2 text-xs text-slate-800 focus:border-[#354a78] focus:ring-[#354a78]"
                            >
                                <option value="">Select verified clinician...</option>
                                {eligibleDoctors
                                    .filter((d) =>
                                        doctorModalMode === 'transfer' ? d.id !== patient.assigned_doctor?.id : true
                                    )
                                    .map((doc) => (
                                        <option key={doc.id} value={String(doc.id)}>
                                            {doc.name} &mdash; {doc.specialization}
                                        </option>
                                    ))}
                            </select>
                            {doctorModalMode === 'transfer' && (
                                <p className="text-[11px] text-slate-500 mt-1 mb-0">
                                    Upcoming appointments and waiting queue tickets will atomically sync to the selected doctor.
                                </p>
                            )}
                        </div>
                    )}

                    <div>
                        <label htmlFor="doctorReason" className="block text-xs font-bold text-slate-700 mb-1">
                            {doctorModalMode === 'release' ? 'Release Reason (Mandatory) *' : 'Reason / Clinical Handoff Note (Optional)'}
                        </label>
                        <textarea
                            id="doctorReason"
                            data-testid="doctor-action-reason"
                            required={doctorModalMode === 'release'}
                            rows={3}
                            value={doctorActionReason}
                            onChange={(e) => setDoctorActionReason(e.target.value)}
                            placeholder={
                                doctorModalMode === 'release'
                                    ? 'Explain reason for releasing patient back to unassigned queue...'
                                    : 'Clinical handoff notes for doctor assignment...'
                            }
                            className="w-full rounded-xl border border-slate-300 p-2 text-xs text-slate-800 focus:border-[#354a78] focus:ring-[#354a78]"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setDoctorModalMode(null)}
                            disabled={isDoctorSubmitting}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isDoctorSubmitting || (doctorModalMode !== 'release' && !selectedDoctorId)}
                            data-testid="submit-doctor-action-btn"
                            className={`px-4 py-2 rounded-xl font-bold text-xs text-white shadow-xs transition disabled:opacity-50 cursor-pointer ${doctorModalMode === 'release'
                                ? 'bg-rose-600 hover:bg-rose-700'
                                : 'bg-[#354a78] hover:bg-[#122a50]'
                                }`}
                        >
                            {isDoctorSubmitting
                                ? 'Processing...'
                                : doctorModalMode === 'assign'
                                    ? 'Confirm Assignment'
                                    : doctorModalMode === 'transfer'
                                        ? 'Confirm Transfer'
                                        : 'Confirm Release'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Medical Alerts Chairside Modal */}
            <Modal
                isOpen={isMedicalAlertsModalOpen}
                onClose={() => setIsMedicalAlertsModalOpen(false)}
                title="Update Chairside Medical & Allergy Alerts"
                subtitle={`Protected SPI Data under RA 10173 &middot; Patient #${patient.id}`}
                size="md"
            >
                <form id="medical-alerts-form" onSubmit={handleSaveMedicalAlerts} className="space-y-4">
                    {alertsError && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
                            {alertsError}
                        </div>
                    )}

                    <div>
                        <label htmlFor="allergies-input" className="block text-xs font-bold text-amber-900 mb-1">
                            Allergies Summary (Drug, Latex, Food, Anesthetics)
                        </label>
                        <textarea
                            id="allergies-input"
                            data-testid="allergies-input"
                            rows={3}
                            value={allergiesInput}
                            onChange={(e) => setAllergiesInput(e.target.value)}
                            placeholder="e.g. Penicillin (anaphylaxis), Amoxicillin, Latex sensitivity"
                            className="w-full rounded-xl border border-amber-300 p-2.5 text-xs text-slate-800 focus:border-amber-500 focus:ring-amber-500 bg-amber-50/30"
                        />
                    </div>

                    <div>
                        <label htmlFor="medical-alerts-input" className="block text-xs font-bold text-amber-900 mb-1">
                            Medical Conditions & Systemic Alerts
                        </label>
                        <textarea
                            id="medical-alerts-input"
                            data-testid="medical-alerts-input"
                            rows={3}
                            value={medicalAlertsInput}
                            onChange={(e) => setMedicalAlertsInput(e.target.value)}
                            placeholder="e.g. Hypertension Stage 1, Type 2 Diabetes, Bleeding disorder, Pacemaker"
                            className="w-full rounded-xl border border-amber-300 p-2.5 text-xs text-slate-800 focus:border-amber-500 focus:ring-amber-500 bg-amber-50/30"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setIsMedicalAlertsModalOpen(false)}
                            disabled={isSavingAlerts}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSavingAlerts}
                            className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs shadow-xs transition cursor-pointer"
                        >
                            {isSavingAlerts ? 'Encrypting & Saving...' : 'Save Medical Alerts'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Notes & Docs Modal (Access to Documents & Clinical Notes History) */}
            <Modal
                isOpen={isNotesDocsModalOpen}
                onClose={() => setIsNotesDocsModalOpen(false)}
                title="Patient Documents & Clinical Notes History"
                subtitle={`Patient: ${patient.full_name_formatted} · Chart: #${patient.chart_number}`}
                size="xl"
            >
                <ClinicalNotesAndDocsHistory
                    encounters={patient.encounters || []}
                    documents={patient.documents || []}
                    patientId={patient.id}
                    patientName={patient.full_name_formatted}
                    isReadOnly={isReadOnly}
                    onRefresh={handleRefreshPatient}
                />
            </Modal>

            {/* Floating Action Toolbar Dock (Matching Legacy Clinic Image 4) */}
            <aside
                id="patientWorkspaceStickyToolbar"
                data-testid="patient-workspace-sticky-toolbar"
                aria-label="Patient Workspace Actions"
                style={{
                    left: 'var(--app-sidebar-width, 0px)',
                    right: '0px',
                }}
                className="fixed bottom-3 sm:bottom-4 z-40 transition-[left] duration-200 flex items-center justify-center px-2 sm:px-4 pointer-events-none"
            >
                <div className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-full border border-slate-200/90 shadow-xl p-1.5 px-3 sm:px-4 flex items-center justify-start sm:justify-center gap-1.5 sm:gap-2 max-w-full overflow-x-auto dentra-scrollbar-hidden mx-auto">
                    {/* 1. + Appointment */}
                    <button
                        type="button"
                        id="dockAppointmentBtn"
                        data-testid="dock-btn-appointment"
                        disabled={isReadOnly}
                        onClick={() => setIsCreateApptModalOpen(true)}
                        className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full border border-sky-400 bg-white hover:bg-sky-50 text-sky-600 text-xs font-semibold shadow-2xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                        title="Book new appointment"
                    >
                        <i className="bi bi-calendar-plus text-xs" aria-hidden="true" />
                        <span>Appointment</span>
                    </button>

                    {/* 2. Package Action: Add Package if no active package, Enter Payment if active package exists */}
                    {!patient.active_package ? (
                        <button
                            type="button"
                            id="dockAddPackageBtn"
                            data-testid="dock-btn-add-package"
                            disabled={isReadOnly}
                            onClick={() => handleSwitchTab('package')}
                            className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                            title="Add clinic treatment package"
                        >
                            <i className="bi bi-box-seam text-xs" aria-hidden="true" />
                            <span>Add Package</span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            id="dockEnterPaymentBtn"
                            data-testid="dock-btn-enter-payment"
                            disabled={isReadOnly}
                            onClick={() => handleSwitchTab('package')}
                            className="inline-flex h-8.5 items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                            title="Enter payment for treatment package installment"
                        >
                            <i className="bi bi-cash-stack text-xs" aria-hidden="true" />
                            <span>Enter Payment</span>
                        </button>
                    )}

                    {/* 3. Edit */}
                    <button
                        type="button"
                        id="dockEditBtn"
                        data-testid="dock-btn-edit"
                        disabled={isReadOnly}
                        onClick={() => setIsEditDrawerOpen(true)}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                        title="Edit patient demographic and contact details"
                    >
                        <i className="bi bi-pencil text-xs" aria-hidden="true" />
                        <span>Edit</span>
                    </button>

                    {/* Separator */}
                    <div className="h-4.5 w-px bg-slate-300 mx-0.5 hidden md:block shrink-0" aria-hidden="true" />

                    {/* 4. Transfer */}
                    <button
                        type="button"
                        id="dockTransferBtn"
                        data-testid="dock-btn-transfer"
                        disabled={isReadOnly || !patient.assigned_doctor}
                        onClick={() => handleOpenDoctorAction('transfer')}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-amber-400 bg-white text-amber-700 hover:bg-amber-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                        title={patient.assigned_doctor ? `Transfer patient from ${patient.assigned_doctor.name} to another doctor` : "No assigned doctor to transfer"}
                    >
                        <i className="bi bi-arrow-left-right text-xs" aria-hidden="true" />
                        <span>Transfer</span>
                    </button>

                    {/* 5. Assign / Release */}
                    {patient.assigned_doctor ? (
                        <button
                            type="button"
                            id="dockReleaseBtn"
                            data-testid="dock-btn-release"
                            disabled={isReadOnly}
                            onClick={() => handleOpenDoctorAction('release')}
                            className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-rose-400 bg-white text-rose-600 hover:bg-rose-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                            title={`Release patient from assigned doctor (${patient.assigned_doctor.name})`}
                        >
                            <i className="bi bi-person-x text-xs" aria-hidden="true" />
                            <span>Release</span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            id="dockReleaseBtn"
                            data-testid="dock-btn-release"
                            disabled={isReadOnly}
                            onClick={() => handleOpenDoctorAction('assign')}
                            className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                            title="Assign a doctor to this patient"
                        >
                            <i className="bi bi-person-plus text-xs" aria-hidden="true" />
                            <span>Assign</span>
                        </button>
                    )}

                    {/* 6. Notes & Docs */}
                    <button
                        type="button"
                        id="dockNotesDocsBtn"
                        data-testid="dock-btn-notes-docs"
                        onClick={() => {
                            setIsNotesDocsModalOpen(true);
                        }}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-2.5 sm:px-3 rounded-full border border-cyan-500 bg-white text-cyan-700 hover:bg-cyan-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer"
                        title="Open Clinical Notes & Documents History"
                    >
                        <i className="bi bi-journal-text text-xs" aria-hidden="true" />
                        <span>Notes & Docs</span>
                    </button>

                    {/* 7. + Add Row */}
                    <button
                        type="button"
                        id="dockAddRowBtn"
                        data-testid="dock-btn-add-row"
                        disabled={isReadOnly}
                        onClick={() => {
                            if (activeTab !== 'ledger') {
                                handleSwitchTab('ledger');
                            }
                            setTimeout(() => {
                                ledgerRef.current?.addRowWithTooth('');
                            }, 80);
                        }}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-3 sm:px-3.5 rounded-full border border-blue-500 bg-white text-blue-600 hover:bg-blue-50 text-xs font-semibold shrink-0 transition-colors shadow-2xs cursor-pointer disabled:opacity-40"
                        title="Add procedure row to treatment ledger"
                    >
                        <i className="bi bi-plus-lg text-xs font-bold" aria-hidden="true" />
                        <span>Add Row</span>
                    </button>

                    {/* 8. Save */}
                    <button
                        type="button"
                        id="dockSaveBtn"
                        data-testid="dock-btn-save"
                        disabled={isReadOnly}
                        onClick={async () => {
                            let ledgerOk = true;
                            if (ledgerRef.current) {
                                ledgerOk = await ledgerRef.current.saveLedger();
                            }
                            let notesOk = true;
                            if (notesDocsRef.current) {
                                notesOk = await notesDocsRef.current.saveNotes();
                            }
                            if (ledgerOk && notesOk) {
                                setGlobalNotice('Treatment ledger and clinical notes saved successfully.');
                                void handleRefreshPatient();
                            } else {
                                setGlobalNotice('Saved with notices. Please check entries and retry if needed.');
                            }
                        }}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-3.5 sm:px-4 rounded-full bg-amber-400 hover:bg-amber-500 text-amber-950 text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                        title="Save treatment ledger and clinical notes"
                    >
                        <i className="bi bi-floppy text-xs mr-1" aria-hidden="true" />
                        <span>Save</span>
                    </button>

                    {/* 9. Finalize Transaction */}
                    <button
                        type="button"
                        id="dockFinalizeBtn"
                        data-testid="dock-btn-finalize"
                        disabled={isReadOnly}
                        onClick={async () => {
                            if (ledgerRef.current) {
                                await ledgerRef.current.saveLedger();
                            }
                            if (notesDocsRef.current) {
                                await notesDocsRef.current.saveNotes();
                            }
                            setGlobalNotice('Clinical transaction finalized and saved to patient record.');
                            void handleRefreshPatient();
                        }}
                        className="inline-flex h-8.5 items-center justify-center gap-1 px-3.5 sm:px-4 rounded-full bg-[#1e293b] hover:bg-slate-900 text-white text-xs font-bold shadow-xs shrink-0 transition-colors cursor-pointer disabled:opacity-40"
                        title="Finalize transaction and post to records"
                    >
                        <i className="bi bi-check2-circle text-xs mr-1" aria-hidden="true" />
                        <span>Finalize Transaction</span>
                    </button>
                </div>
            </aside>
        </AppShellLayout>
    );
}
