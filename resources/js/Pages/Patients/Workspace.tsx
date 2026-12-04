import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { PatientSectionSelector, type PatientSectionItem } from '@/Components/mobile/PatientSectionSelector';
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
import { ClinicalActionToolbar } from '@/Components/Clinical/ClinicalActionToolbar';
import { CompleteVisitModal } from '@/Components/Clinical/CompleteVisitModal';
import { VisitReceiptModal, type VisitReceiptModalProps } from '@/Components/Clinical/VisitReceiptModal';
import type { TreatmentLedgerHandle, TreatmentLedgerRow } from '@/Components/Clinical/TreatmentLedger';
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
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only
        || (effectiveAccess != null && !effectiveAccess.is_operational)
        || (page.props.subscriptionSummary?.status && ['expired', 'suspended', 'cancelled'].includes(page.props.subscriptionSummary.status))
    );

    // Dynamic state for patient record
    const [patient, setPatient] = useState<PatientProfileRecord>(initialPatient);
    const [isCompleteModalOpen, setIsCompleteModalOpen] = useState(false);
    const [activeReceipt, setActiveReceipt] = useState<VisitReceiptModalProps['receipt']>(null);
    const [activeFollowUpInfo, setActiveFollowUpInfo] = useState<VisitReceiptModalProps['followUpInfo']>(null);

    // Keep state in sync if prop changes from Inertia visit
    useEffect(() => {
        setPatient(initialPatient);
    }, [initialPatient]);

    // Active tab state synced with URL query parameter
    const [activeTab, setActiveTab] = useState<WorkspaceTabId>(() => {
        const urlParams = new URLSearchParams(window.location.search);
        let tabParam = urlParams.get('tab') as string | null;
        if (tabParam === 'treatment') tabParam = 'ledger';
        if (tabParam === 'documents') tabParam = 'timeline';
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
        if (initTab === 'documents') initTab = 'timeline';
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
            if (tabParam === 'documents') tabParam = 'timeline';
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
    const [isSavingToolbar, setIsSavingToolbar] = useState(false);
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

    // Tab configurations (6 canonical patient profile sections: Overview, Appointments, Workspace, Packages, Invoices, Clinical Notes & Files)
    const tabs: Array<{ id: WorkspaceTabId; label: string; icon: string; count?: number }> = [
        { id: 'overview', label: 'Overview', icon: 'bi-grid-1x2' },
        { id: 'appointments', label: 'Appointments', icon: 'bi-calendar-event', count: patient.appointments?.length },
        { id: 'ledger', label: 'Workspace', icon: 'bi-activity', count: patient.index_card?.length },
        { id: 'package', label: 'Packages', icon: 'bi-box-seam' },
        { id: 'billing', label: 'Invoices', icon: 'bi-receipt', count: patient.billing?.length },
        { id: 'timeline', label: 'Clinical Notes & Files', icon: 'bi-journal-medical', count: patient.documents?.length },
    ];

    // Mobile Section Configurations grouped by category
    const mobileSections: Array<PatientSectionItem<WorkspaceTabId>> = [
        {
            id: 'overview',
            label: 'Overview',
            category: 'Patient',
            description: 'Patient clinical summary & vital KPIs',
            icon: 'bi-grid-1x2',
        },
        {
            id: 'appointments',
            label: 'Appointments',
            category: 'Patient',
            description: 'Scheduled visits, confirmations & history',
            icon: 'bi-calendar-event',
            count: patient.appointments?.length,
        },
        {
            id: 'ledger',
            label: 'Workspace',
            category: 'Clinical',
            description: 'Treatment ledger, index card & procedures',
            icon: 'bi-activity',
            count: patient.index_card?.length,
        },
        {
            id: 'timeline',
            label: 'Clinical Notes & Files',
            category: 'Clinical',
            description: 'Unified SOAP notes, clinical files & timeline',
            icon: 'bi-journal-medical',
            count: patient.documents?.length,
        },
        {
            id: 'billing',
            label: 'Invoices',
            category: 'Financial',
            description: 'Patient invoices, balances & payment records',
            icon: 'bi-receipt',
            count: patient.billing?.length,
        },
        {
            id: 'package',
            label: 'Packages',
            category: 'Financial',
            description: 'Treatment packages, installments & progress',
            icon: 'bi-box-seam',
        },
    ];

    return (
        <AppShellLayout>
            <Head title={`${patient.full_name_formatted} (${patient.chart_number}) · Patient Workspace`} />

            <div className="min-h-screen bg-slate-50/50 pb-28">
                <div id="main-patient-workspace" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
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

                    {/* Navigation Bar — Mobile: Compact section selector with native BottomSheet categorized navigation */}
                    <div className="md:hidden mb-4">
                        <PatientSectionSelector
                            sections={mobileSections}
                            activeId={activeTab}
                            onSelect={handleSwitchTab}
                            pinnedIds={['overview', 'ledger']}
                            patientName={patient.full_name_formatted}
                            chartNumber={patient.chart_number}
                        />
                    </div>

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
                                onOpenHistory={() => handleSwitchTab('timeline')}
                                onPaymentReceipt={(receipt) => {
                                    if (receipt) {
                                        setActiveReceipt(receipt);
                                        setActiveFollowUpInfo(null);
                                    }
                                }}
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

            {/* Notes & Docs Modal (Access to Documents History) */}
            <Modal
                isOpen={isNotesDocsModalOpen}
                onClose={() => setIsNotesDocsModalOpen(false)}
                title="Documents History"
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

            {/* Floating Persistent Action Toolbar (Active across ALL tabs in Patient Records) */}
            <ClinicalActionToolbar
                id="patientWorkspaceStickyToolbar"
                testId="patient-workspace-sticky-toolbar"
                isReadOnly={isReadOnly}
                isEncounterLocked={!patient.active_visit_id}
                isSaving={isSavingToolbar}
                activePackage={patient.active_package}
                canUsePackages={true}
                hasAssignedDoctor={Boolean(patient.assigned_doctor)}
                context="patient_record"
                onAppointment={() => setIsCreateApptModalOpen(true)}
                onEdit={() => setIsEditDrawerOpen(true)}
                onAddRow={() => {
                    if (!patient.active_visit_id) return;
                    if (activeTab !== 'ledger') {
                        handleSwitchTab('ledger');
                    }
                    setTimeout(() => {
                        ledgerRef.current?.addRowWithTooth('');
                    }, 100);
                }}
                onSave={async () => {
                    if (!patient.active_visit_id) {
                        setGlobalNotice('No active clinical encounter to save.');
                        return;
                    }
                    if (!ledgerRef.current && !notesDocsRef.current) {
                        setGlobalNotice('Switch to the Digital Index Card tab to save clinical ledger or notes changes.');
                        return;
                    }
                    setIsSavingToolbar(true);
                    try {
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
                            setGlobalNotice('Save failed or had validation errors. Please check entries and retry.');
                        }
                    } finally {
                        setIsSavingToolbar(false);
                    }
                }}
                onHistory={() => handleSwitchTab('timeline')}
                onPackageAction={() => handleSwitchTab('package')}
                onRevert={() => handleOpenDoctorAction('transfer')}
                onNoShow={() => handleOpenDoctorAction(patient.assigned_doctor ? 'release' : 'assign')}
                onComplete={async () => {
                    if (!patient.active_visit_id) {
                        setGlobalNotice('No active clinical encounter to finalize.');
                        return;
                    }
                    setIsSavingToolbar(true);
                    try {
                        let ledgerOk = true;
                        if (ledgerRef.current) {
                            ledgerOk = await ledgerRef.current.saveLedger();
                        }
                        let notesOk = true;
                        if (notesDocsRef.current) {
                            notesOk = await notesDocsRef.current.saveNotes();
                        }
                        if (!ledgerOk || !notesOk) {
                            setGlobalNotice('Please resolve ledger or notes errors before finalizing.');
                            return;
                        }
                        await handleRefreshPatient();
                        setIsCompleteModalOpen(true);
                    } finally {
                        setIsSavingToolbar(false);
                    }
                }}
            />

            {patient.active_visit_id && (() => {
                const allPatientLedgerRows: TreatmentLedgerRow[] = (patient.index_card ?? [])
                    .map((ic): TreatmentLedgerRow => {
                        const fee = Number(ic.fee) || 0;
                        const discount = Math.min(fee, Math.max(0, Number(ic.discount_amount) || 0));
                        const netFee = Math.max(0, fee - discount);
                        const paid = Number(ic.paid_amount) || 0;
                        return {
                            id: ic.id,
                            visit_id: ic.visit_id ?? undefined,
                            ledger_date: ic.ledger_date,
                            tooth_number: ic.tooth_number || '',
                            finding: ic.finding,
                            fee,
                            discount_amount: discount,
                            net_fee: netFee,
                            paid_amount: paid,
                            balance: Math.max(0, netFee - paid),
                            status: (ic.status as TreatmentLedgerRow['status']) || 'in_progress',
                            doctor_id: patient.assigned_doctor?.id,
                            doctor_name: ic.doctor_name,
                        };
                    });

                const activeVisitRows = allPatientLedgerRows.filter(
                    (ic) => ic.visit_id === patient.active_visit_id
                );
                const unpaidPriorRows = allPatientLedgerRows.filter(
                    (ic) =>
                        ic.visit_id !== patient.active_visit_id
                        && String(ic.status || '').toLowerCase() !== 'cancelled'
                        && (ic.balance ?? 0) > 0.001
                );
                const finalizeRows = [...activeVisitRows, ...unpaidPriorRows];

                const finalizeTotals = finalizeRows.reduce(
                    (acc, r) => ({
                        fee: acc.fee + r.fee,
                        discount: acc.discount + (r.discount_amount || 0),
                        net: acc.net + (r.net_fee || 0),
                        paid: acc.paid + (r.paid_amount || 0),
                        balance: acc.balance + (r.balance || 0),
                    }),
                    { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 }
                );

                return (
                    <CompleteVisitModal
                        isOpen={isCompleteModalOpen}
                        onClose={() => setIsCompleteModalOpen(false)}
                        visitId={patient.active_visit_id}
                        patient={{
                            id: patient.id,
                            name: patient.full_name_formatted,
                            chart_number: patient.chart_number ?? null,
                        }}
                        currentDoctor={{
                            id: patient.assigned_doctor?.id ?? 0,
                            name: patient.assigned_doctor?.name ?? 'Attending Doctor',
                        }}
                        ledgerRows={finalizeRows}
                        patientLedgerRows={allPatientLedgerRows}
                        visitTotals={finalizeTotals}
                        showFollowUpDecision={false}
                        activePackage={patient.active_package}
                        onCompleteSuccess={(result) => {
                            setIsCompleteModalOpen(false);
                            setGlobalNotice(result.message || 'Clinical transaction finalized and saved to patient record.');
                            if (result.show_receipt && result.receipt) {
                                setActiveReceipt(result.receipt);
                                setActiveFollowUpInfo(result.follow_up_appointment || null);
                            }
                            void handleRefreshPatient();
                        }}
                    />
                );
            })()}

            <VisitReceiptModal
                isOpen={Boolean(activeReceipt)}
                onClose={() => {
                    setActiveReceipt(null);
                    setActiveFollowUpInfo(null);
                }}
                visitId={patient.active_visit_id ?? undefined}
                clinicName={page.props.tenant?.name}
                receipt={activeReceipt}
                followUpInfo={activeFollowUpInfo}
            />
        </AppShellLayout>
    );
}
