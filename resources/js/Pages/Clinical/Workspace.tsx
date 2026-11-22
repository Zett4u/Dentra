import { useState, useCallback, useRef, useEffect } from 'react';
import { Head, usePage, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Modal, ConfirmModal } from '@/Components/ui/Modal';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { Activity, User, History, Receipt, Package } from 'lucide-react';
import type { SharedInertiaProps, PatientProfileRecord, PatientProfileBillingRow } from '@/types/inertia';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';
import { PatientEncounterHeader, EncounterPatient, EncounterVisit } from '@/Components/Clinical/PatientEncounterHeader';
import { MobileTabSelector } from '@/Components/mobile/MobileTabSelector';
import { ClinicalActionToolbar } from '@/Components/Clinical/ClinicalActionToolbar';
import { type ClinicalNoteData, type SoapNotesEditorHandle } from '@/Components/Clinical/SoapNotesEditor';
import { type EncounterAttachment } from '@/Components/Clinical/VisitAttachments';
import { NotesAndDocsPanel, type NotesAndDocsHandle } from '@/Components/Clinical/NotesAndDocsPanel';
import { ClinicalNotesAndDocsHistory } from '@/Components/Clinical/ClinicalNotesAndDocsHistory';
import { TreatmentLedger, TreatmentLedgerRow, LedgerTotals, PatientBalanceSummary, TreatmentLedgerHandle, LedgerEditLogItem, ProcedureTemplateItem } from '@/Components/Clinical/TreatmentLedger';
import type { OdontogramPayload } from '@/Components/Clinical/Odontogram/OdontogramChart';
import { CompleteVisitModal } from '@/Components/Clinical/CompleteVisitModal';
import { VisitReceiptModal } from '@/Components/Clinical/VisitReceiptModal';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';
import { BillingTab } from '@/Pages/Patients/Components/Tabs/BillingTab';

interface PatientHistoryPastVisit {
    id: number;
    is_current: boolean;
    visit_type: string;
    status: string;
    started_at: string | null;
    completed_at: string | null;
    chief_complaint: string | null;
    clinical_summary: string | null;
    doctor_name: string;
    branch_name: string;
    soap_summary: {
        subjective: string;
        objective: string;
        assessment: string;
        plan: string;
        is_locked: boolean;
    } | null;
    amendments_count: number;
    procedures: Array<{
        id: number;
        procedure_name: string;
        tooth_numbers: string | null;
        status: string;
        final_price: number;
        paid_amount: number;
    }>;
}

interface PatientHistoryPayload {
    past_visits: PatientHistoryPastVisit[];
    pending_treatment_plans: Array<{
        source: 'ledger' | 'odontogram';
        id: number;
        visit_id: number | null;
        tooth_number: string | null;
        procedure_name: string;
        fee: number | null;
        notes: string | null;
    }>;
    follow_ups: Array<{
        id: number;
        followup_type: string;
        recommended_due_date: string | null;
        interval_label: string | null;
        status: string;
        notes: string | null;
    }>;
    historical_attachments: Array<{
        id: number;
        visit_id: number;
        attachment_type: string;
        caption: string | null;
        description?: string | null;
        file_name: string;
        file_size: number;
        mime_type: string | null;
        view_url: string;
        uploaded_at: string | null;
        visit_date?: string | null;
        uploader_name?: string | null;
    }>;
}

interface EncounterPayload {
    default_clinical_chart?: 'digital_index_card' | 'odontogram' | 'split';
    active_package?: {
        id: number;
        package_name: string;
        payment_type: string;
        total_payable: number;
        amount_paid: number;
        remaining_balance: number;
        status: string;
    } | null;
    visit: EncounterVisit;
    patient: EncounterPatient;
    treating_doctor: {
        id: number;
        name: string;
        email: string;
        license_number?: string | null;
        specialization?: string | null;
        can_prescribe?: boolean;
        verification_status?: string;
        is_verified?: boolean;
    };
    scheduled_doctor: { id: number; name: string; email: string };
    queue_ticket: {
        id: number;
        queue_code: string;
        ticket_number: number;
        status: string;
        is_walk_in: boolean;
        checkin_time: string | null;
    } | null;
    appointment: {
        id: number;
        scheduled_start_at: string | null;
        scheduled_end_at: string | null;
        service_name: string;
    } | null;
    clinical_note: ClinicalNoteData;
    attachments?: EncounterAttachment[];
    ledger?: {
        rows: TreatmentLedgerRow[];
        visit_totals: LedgerTotals;
        patient_history: TreatmentLedgerRow[];
        patient_balance_summary: PatientBalanceSummary;
        edit_logs?: LedgerEditLogItem[];
        procedure_templates?: ProcedureTemplateItem[];
    };
    odontogram?: OdontogramPayload;
    patient_history?: PatientHistoryPayload;
    billing?: PatientProfileBillingRow[];
    billing_totals?: {
        subtotal: number;
        discount: number;
        total: number;
        paid: number;
        balance_due: number;
    };
}

interface WorkspaceProps {
    encounter: EncounterPayload;
}

export default function Workspace({ encounter }: WorkspaceProps) {
    const { visit, patient, treating_doctor, scheduled_doctor, queue_ticket, clinical_note, attachments, ledger } = encounter;

    const billingPatient = {
        ...patient,
        billing: patient.billing || encounter.billing || [],
        billing_totals: patient.billing_totals || encounter.billing_totals || {
            subtotal: 0,
            discount: 0,
            total: 0,
            paid: 0,
            balance_due: 0,
        },
    } as unknown as PatientProfileRecord;
    const initialUrlTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    const resolvedInitialTab = initialUrlTab && ['clinical', 'overview', 'timeline', 'billing', 'packages'].includes(initialUrlTab)
        ? (initialUrlTab as 'clinical' | 'overview' | 'timeline' | 'billing' | 'packages')
        : 'clinical';
    const [activeTab, setActiveTab] = useState<'clinical' | 'overview' | 'timeline' | 'billing' | 'packages'>(resolvedInitialTab);
    // The Digital Index Card is the ONLY supported clinical workspace presentation. Legacy clinic chart-view
    // preferences (digital_index_card | odontogram | split) are ignored so an old value can never open an
    // unsupported view. Historical odontogram-originated entries remain visible inside the ledger history.
    const workspaceViewMode = 'index_card' as const;
    const [currentBalance, setCurrentBalance] = useState<PatientBalanceSummary | undefined>(ledger?.patient_balance_summary);

    // Patient Treatment Package state & external trigger action (Milestone F: part 2.docx)
    const [patientPackage, setPatientPackage] = useState(encounter.active_package || null);
    const [packageTriggerAction, setPackageTriggerAction] = useState<'enroll' | 'payment' | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const handlePackageAction = (action?: 'payment' | 'enroll') => {
        setActiveTab('packages');
        if (action) {
            setPackageTriggerAction(action);
        } else if (patientPackage) {
            setPackageTriggerAction('payment');
        } else {
            setPackageTriggerAction('enroll');
        }
    };

    // Visit Completion & Receipt State (S1-09.4, Manual pp. 89–95)
    const [currentVisit, setCurrentVisit] = useState<EncounterVisit>(visit);
    const [patientState, setPatientState] = useState<EncounterPatient>(patient);
    const [noteLockedState, setNoteLockedState] = useState<boolean>(Boolean(clinical_note.is_locked));
    const [allergiesInput, setAllergiesInput] = useState<string>(patient.allergies_text || (patient.allergies || []).join(', '));
    const [medicalAlertsInput, setMedicalAlertsInput] = useState<string>(patient.medical_alerts_text || (patient.medical_alerts || []).join(', '));
    const [isSavingAlerts, setIsSavingAlerts] = useState<boolean>(false);
    const [alertsFeedback, setAlertsFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [workspaceActionError, setWorkspaceActionError] = useState<string | null>(null);
    const [isCompleteModalOpen, setIsCompleteModalOpen] = useState(false);
    const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
    const [isNotesDocsHistoryOpen, setIsNotesDocsHistoryOpen] = useState(false);
    const [latestLedgerRows, setLatestLedgerRows] = useState<TreatmentLedgerRow[]>(ledger?.rows || []);
    const [latestVisitTotals, setLatestVisitTotals] = useState<LedgerTotals>(ledger?.visit_totals || { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 });
    const [latestEditLogs, setLatestEditLogs] = useState<LedgerEditLogItem[]>(ledger?.edit_logs || []);
    const [completedReceipt, setCompletedReceipt] = useState<any>(null);
    const [followUpInfo, setFollowUpInfo] = useState<any>(null);
    const [isSoapDirty, setIsSoapDirty] = useState(false);
    const [isLedgerDirty, setIsLedgerDirty] = useState(false);
    const hasUnsavedChanges = isSoapDirty || isLedgerDirty;
    const [clinicalNoteDraft, setClinicalNoteDraft] = useState<ClinicalNoteData>(clinical_note);
    const [pendingConfirmAction, setPendingConfirmAction] = useState<'revert' | 'no_show' | null>(null);
    const [isExecutingConfirmAction, setIsExecutingConfirmAction] = useState(false);
    const [pendingAddRowTooth, setPendingAddRowTooth] = useState<string | null>(null);
    const ledgerRef = useRef<TreatmentLedgerHandle>(null);
    const soapNotesRef = useRef<SoapNotesEditorHandle>(null);
    const notesAndDocsRef = useRef<NotesAndDocsHandle>(null);
    const hasUnsavedChangesRef = useRef<boolean>(false);
    const bypassNavGuardRef = useRef<boolean>(false);
    const clinicalNoteDraftRef = useRef<ClinicalNoteData>(clinicalNoteDraft);
    const latestLedgerRowsRef = useRef<TreatmentLedgerRow[]>(latestLedgerRows);

    const overviewNetBilled = currentBalance?.lifetime_net ?? (currentBalance?.lifetime_fee ?? 0);
    const overviewTotalPaid = currentBalance?.lifetime_paid ?? 0;
    const overviewClinicalBalance = currentBalance?.running_balance ?? 0;
    const overviewPackageBalance = patientPackage?.remaining_balance ?? 0;
    const overviewTotalOutstanding = overviewClinicalBalance + overviewPackageBalance;

    const pkgProgressPercent =
        patientPackage && (Number(patientPackage.total_payable) || 0) > 0
            ? Math.min(100, Math.round(((Number(patientPackage.amount_paid) || 0) / Number(patientPackage.total_payable)) * 100))
            : 0;

    hasUnsavedChangesRef.current = hasUnsavedChanges;
    clinicalNoteDraftRef.current = clinicalNoteDraft;
    latestLedgerRowsRef.current = latestLedgerRows;

    useEffect(() => {
        if (!hasUnsavedChanges) return;
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [hasUnsavedChanges]);

    useEffect(() => {
        if (typeof router?.on !== 'function') return;
        const removeListener = router.on('before', (event) => {
            if (event.detail?.visit?.prefetch) {
                return;
            }
            if (bypassNavGuardRef.current || !hasUnsavedChangesRef.current) {
                return;
            }
            if (!window.confirm('You have unsaved clinical changes. Are you sure you want to leave without saving?')) {
                event.preventDefault();
                return false;
            }
        });
        return () => {
            if (typeof removeListener === 'function') {
                removeListener();
            }
        };
    }, []);

    const handleCompleteSuccess = useCallback((result: any) => {
        setCurrentVisit(prev => ({
            ...prev,
            status: 'completed',
            completed_at: new Date().toISOString(),
        }));
        setNoteLockedState(true);
        setIsSoapDirty(false);
        setIsLedgerDirty(false);
        if (result.receipt) {
            setCompletedReceipt(result.receipt);
        }
        if (result.follow_up_appointment) {
            setFollowUpInfo(result.follow_up_appointment);
        }
        setIsCompleteModalOpen(false);
        if (result.show_receipt) {
            setIsReceiptModalOpen(true);
        } else {
            router.visit('/app/dcc?auto_call=1');
        }
    }, []);

    const { props: sharedProps } = usePage<SharedInertiaProps>();
    const isReadOnly = Boolean(
        sharedProps.effectiveAccess?.is_read_only ??
        sharedProps.navigation?.is_read_only ??
        false
    );
    const canUsePackagesModule = sharedProps.effectiveAccess?.modules?.packages ?? true;
    const isEncounterLocked = noteLockedState || currentVisit.status === 'completed';

    const handleLedgerUpdated = useCallback((rows: TreatmentLedgerRow[], totals: LedgerTotals) => {
        setLatestLedgerRows(rows);
        setLatestVisitTotals(totals);
    }, []);

    const requestAddLedgerRow = useCallback((toothStr = '') => {
        if (isReadOnly || isEncounterLocked) return;
        setIsLedgerDirty(true);
        if (activeTab === 'clinical' && ledgerRef.current) {
            ledgerRef.current.addRowWithTooth(toothStr);
            return;
        }
        setActiveTab('clinical');
        setPendingAddRowTooth(toothStr);
    }, [activeTab, isReadOnly, isEncounterLocked]);

    useEffect(() => {
        if (pendingAddRowTooth === null) return;
        if (activeTab === 'clinical' && ledgerRef.current) {
            ledgerRef.current.addRowWithTooth(pendingAddRowTooth);
            setPendingAddRowTooth(null);
        }
    }, [pendingAddRowTooth, activeTab]);

    const splitAlertTokens = (raw: string) =>
        raw
            .split(/[,;\n]+/)
            .map((item) => item.trim())
            .filter(Boolean);

    const handleSaveMedicalAlerts = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly) return;
        setIsSavingAlerts(true);
        setAlertsFeedback(null);

        try {
            const response = await axios.patch(`/app/patients/${patientState.id}/medical-alerts`, {
                allergies_summary: allergiesInput.trim() || null,
                medical_alerts_summary: medicalAlertsInput.trim() || null,
            });
            if (response.data?.success) {
                setPatientState((prev) => ({
                    ...prev,
                    allergies_text: allergiesInput.trim() || null,
                    medical_alerts_text: medicalAlertsInput.trim() || null,
                    allergies: splitAlertTokens(allergiesInput),
                    medical_alerts: splitAlertTokens(medicalAlertsInput),
                    medical_alerts_updated_at: new Date().toISOString(),
                }));
                setAlertsFeedback({ type: 'success', text: 'Clinical safety alerts updated.' });
            } else {
                setAlertsFeedback({
                    type: 'error',
                    text: response.data?.message || 'Unable to update medical alerts.',
                });
            }
        } catch (err: unknown) {
            setAlertsFeedback({
                type: 'error',
                text: extractAxiosError(err, 'Network error saving medical alerts.'),
            });
        } finally {
            setIsSavingAlerts(false);
        }
    };

    const handleRevert = () => {
        setWorkspaceActionError(null);
        if (!queue_ticket?.id) {
            setWorkspaceActionError('No active queue ticket found for this consultation.');
            return;
        }
        setPendingConfirmAction('revert');
    };

    const handleNoShow = () => {
        setWorkspaceActionError(null);
        if (!queue_ticket?.id) {
            setWorkspaceActionError('No active queue ticket found for this consultation.');
            return;
        }
        setPendingConfirmAction('no_show');
    };

    const executeConfirmedWorkspaceAction = async () => {
        if (!pendingConfirmAction || !queue_ticket?.id) return;
        const action = pendingConfirmAction;
        setIsExecutingConfirmAction(true);
        setWorkspaceActionError(null);

        try {
            if (action === 'revert') {
                const res = await axios.post(`/app/queue/tickets/${queue_ticket.id}/revert`, {
                    reason: 'Returned to waiting queue from workspace',
                });
                if (res.data?.success) {
                    setPendingConfirmAction(null);
                    bypassNavGuardRef.current = true;
                    router.visit('/app/dcc', {
                        onFinish: () => {
                            bypassNavGuardRef.current = false;
                        },
                    });
                } else {
                    setWorkspaceActionError(res.data?.error || res.data?.message || 'Failed to revert queue ticket.');
                    setPendingConfirmAction(null);
                }
            } else {
                const res = await axios.post(`/app/queue/tickets/${queue_ticket.id}/no-show`, {
                    reason: 'Marked no show from workspace',
                });
                if (res.data?.success) {
                    setPendingConfirmAction(null);
                    bypassNavGuardRef.current = true;
                    router.visit('/app/dcc', {
                        onFinish: () => {
                            bypassNavGuardRef.current = false;
                        },
                    });
                } else {
                    setWorkspaceActionError(res.data?.error || res.data?.message || 'Failed to mark as no-show.');
                    setPendingConfirmAction(null);
                }
            }
        } catch (err: unknown) {
            setWorkspaceActionError(
                extractAxiosError(
                    err,
                    action === 'revert' ? 'Error reverting queue ticket.' : 'Error marking no-show.'
                )
            );
            setPendingConfirmAction(null);
        } finally {
            setIsExecutingConfirmAction(false);
        }
    };

    const handleSaveWorkspace = async () => {
        if (isReadOnly) return;
        setIsSaving(true);
        setWorkspaceActionError(null);

        try {
            const hasSoapMounted = Boolean(soapNotesRef.current);
            const hasNotesDocsMounted = Boolean(notesAndDocsRef.current);
            const hasLedgerMounted = Boolean(ledgerRef.current);

            let soapSaved = true;
            if (hasNotesDocsMounted) {
                soapSaved = await notesAndDocsRef.current!.saveNotes();
            } else if (hasSoapMounted) {
                soapSaved = await soapNotesRef.current!.saveDraft();
            } else if (isSoapDirty && !isEncounterLocked) {
                try {
                    const draft = clinicalNoteDraftRef.current;
                    const response = await axios.post(`/app/clinical/encounters/${currentVisit.id}/notes`, {
                        subjective: draft.subjective,
                        objective: draft.objective,
                        assessment: draft.assessment,
                        plan: draft.plan,
                        version: draft.version,
                        sign: false,
                    });
                    if (response.data?.success === true) {
                        if (response.data.version) {
                            setClinicalNoteDraft(prev => ({ ...prev, version: response.data.version }));
                        }
                        setIsSoapDirty(false);
                    } else {
                        soapSaved = false;
                    }
                } catch {
                    soapSaved = false;
                }
            }

            let ledgerSaved = true;
            if (hasLedgerMounted) {
                ledgerSaved = await ledgerRef.current!.saveLedger();
            } else if (isLedgerDirty) {
                if (isEncounterLocked) {
                    setActiveTab('clinical');
                    setWorkspaceActionError(
                        'This encounter is locked. Please enter an audit reason in the Treatment Ledger before saving.'
                    );
                    return;
                }
                try {
                    const currentRows = latestLedgerRowsRef.current;
                    const payload = {
                        rows: currentRows.map((r, i) => ({
                            id: r.id,
                            ledger_date: r.ledger_date || new Date().toISOString().split('T')[0],
                            tdy: Boolean(r.tdy),
                            tooth_number: r.tooth_number ? String(r.tooth_number).trim() : null,
                            finding: r.finding ? String(r.finding).trim() : 'Dental Procedure',
                            remarks: r.remarks ? String(r.remarks).trim() : null,
                            status: r.status || 'in_progress',
                            fee: Number(r.fee) || 0,
                            discount_amount: Number(r.discount_amount) || 0,
                            paid_amount: Number(r.paid_amount) || 0,
                            doctor_id: r.doctor_id || treating_doctor.id,
                            sort_order: i,
                        })),
                    };
                    const response = await axios.post(`/app/clinical/encounters/${currentVisit.id}/ledger`, payload);
                    if (response.data?.success === true) {
                        if (Array.isArray(response.data.rows)) {
                            setLatestLedgerRows(response.data.rows);
                        }
                        if (response.data.patient_balance_summary) {
                            setCurrentBalance(response.data.patient_balance_summary);
                        }
                        if (Array.isArray(response.data.edit_logs)) {
                            setLatestEditLogs(response.data.edit_logs);
                        }
                        setIsLedgerDirty(false);
                    } else {
                        ledgerSaved = false;
                    }
                } catch {
                    ledgerSaved = false;
                }
            }

            if (soapSaved && ledgerSaved) {
                if (hasSoapMounted) setIsSoapDirty(false);
                if (hasLedgerMounted) setIsLedgerDirty(false);
            } else {
                setWorkspaceActionError(
                    'One or more clinical sections failed to save. Your unsaved changes have been retained—please check the error banner and try again.'
                );
            }
        } finally {
            setIsSaving(false);
        }
    };

    const handleCloseWorkspace = () => {
        if (
            hasUnsavedChanges &&
            !window.confirm('You have unsaved clinical changes. Are you sure you want to close the workspace without saving?')
        ) {
            return;
        }
        bypassNavGuardRef.current = true;
        router.visit('/app/dcc', {
            onFinish: () => {
                bypassNavGuardRef.current = false;
            },
        });
    };

    const handleScrollToNotesAndDocs = () => {
        setIsNotesDocsHistoryOpen(true);
    };

    const handleScrollToDocs = () => {
        setIsNotesDocsHistoryOpen(true);
    };

    const handleScrollToNotes = () => {
        setIsNotesDocsHistoryOpen(true);
    };

    const handleOpenNotesHistory = () => {
        setIsNotesDocsHistoryOpen(true);
    };

    return (
        <AppShellLayout activeSection="dcc" hideBottomNav={true} contentClassName="flex-1 min-w-0 overflow-x-hidden p-0">
            <Head title={`Clinical Workspace - ${patient.name}`} />

            <div className="min-h-screen bg-slate-50 flex flex-col min-w-0 overflow-x-hidden">
                {/* 1. Master Workspace Patient Header */}
                <PatientEncounterHeader
                    patient={patientState}
                    visit={currentVisit}
                    treatingDoctor={treating_doctor}
                    scheduledDoctor={scheduled_doctor}
                    queueTicket={queue_ticket}
                    activePackage={patientPackage}
                    canUsePackages={canUsePackagesModule}
                    onPackageAction={canUsePackagesModule ? handlePackageAction : undefined}
                    onOpenCompleteModal={isReadOnly ? undefined : () => setIsCompleteModalOpen(true)}
                    onViewReceipt={completedReceipt ? () => setIsReceiptModalOpen(true) : undefined}
                />

                {/* Clinical Safety & Medical Alerts Banner */}
                <div
                    data-testid="cw-medical-alerts-banner"
                    className={`border-b transition-colors ${(patientState.allergies && patientState.allergies.length > 0) ||
                        (patientState.medical_alerts && patientState.medical_alerts.length > 0)
                        ? 'bg-rose-50 border-rose-200'
                        : 'bg-slate-50/90 border-slate-200'
                        }`}
                >
                    <div className="w-full max-w-full px-3.5 sm:px-6 lg:px-8 py-1.5 sm:py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className="font-bold uppercase tracking-wider text-slate-700 text-[10px] sm:text-xs shrink-0">
                                Clinical Alerts:
                            </span>
                            {patientState.allergies && patientState.allergies.length > 0 && (
                                <div className="inline-flex items-center gap-1 overflow-x-auto dentra-scrollbar-hidden py-0.5">
                                    {patientState.allergies.map((allergy, idx) => (
                                        <span
                                            key={`allergy-${idx}`}
                                            className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 font-bold text-[11px] shrink-0 whitespace-nowrap"
                                        >
                                            Allergy: {allergy}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {patientState.medical_alerts && patientState.medical_alerts.length > 0 && (
                                <div className="inline-flex items-center gap-1 overflow-x-auto dentra-scrollbar-hidden py-0.5">
                                    {patientState.medical_alerts.map((alertItem, idx) => (
                                        <span
                                            key={`alert-${idx}`}
                                            className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px] shrink-0 whitespace-nowrap"
                                        >
                                            Alert: {alertItem}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {(!patientState.allergies || patientState.allergies.length === 0) &&
                                (!patientState.medical_alerts || patientState.medical_alerts.length === 0) && (
                                    <span className="text-slate-500 truncate text-[11px] sm:text-xs">
                                        <span className="hidden sm:inline">No allergies or medical alerts recorded for this patient.</span>
                                        <span className="sm:hidden">None recorded</span>
                                    </span>
                                )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setActiveTab('overview')}
                            className="text-blue-700 hover:text-blue-900 font-semibold text-[11px] sm:text-xs whitespace-nowrap shrink-0 hover:underline cursor-pointer ml-auto"
                        >
                            Update<span className="hidden sm:inline"> Safety Alerts</span> &rarr;
                        </button>
                    </div>
                </div>

                {/* 2. Workspace Navigation Tabs (Mobile Segmented Rail & Desktop Underline) */}
                <div className="bg-white border-b border-slate-200">
                    <div className="w-full max-w-full px-3 sm:px-6 lg:px-8">
                        <div className="md:hidden my-1.5">
                            <MobileTabSelector
                                tabs={[
                                    { id: 'overview', label: 'Overview', icon: <User className="w-4 h-4 shrink-0" aria-hidden="true" /> },
                                    { id: 'clinical', label: 'Workspace', icon: <Activity className="w-4 h-4 shrink-0" aria-hidden="true" /> },
                                    { id: 'timeline', label: 'History', icon: <History className="w-4 h-4 shrink-0" aria-hidden="true" /> },
                                    { id: 'billing', label: 'Billing', icon: <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" /> },
                                    ...(canUsePackagesModule ? [{ id: 'packages', label: 'Packages', icon: <Package className="w-4 h-4 shrink-0" aria-hidden="true" /> }] : []),
                                ]}
                                activeId={activeTab}
                                onSelect={(id) => setActiveTab(id as typeof activeTab)}
                                pinnedIds={['overview', 'clinical']}
                                ariaLabel="Mobile Encounter Sections"
                                sheetTitle="Encounter Sections"
                                testIdPrefix="cw-m"
                            />
                        </div>
                        <div className="hidden md:block" data-testid="cw-tabs-desktop">
                        <nav
                            role="tablist"
                            aria-label="Encounter Navigation Tabs"
                            className="flex items-center w-max min-w-full p-0.5 md:p-0 bg-slate-100/80 md:bg-transparent rounded-xl md:rounded-none gap-0.5 md:gap-0 md:space-x-6"
                        >
                            <button
                                type="button"
                                role="tab"
                                id="tab-clinical"
                                aria-selected={activeTab === 'clinical'}
                                aria-controls="panel-clinical"
                                aria-label="Workspace"
                                data-testid="cw-tab-clinical"
                                onClick={() => setActiveTab('clinical')}
                                className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] md:min-h-[44px] text-xs font-bold transition-all cursor-pointer ${activeTab === 'clinical'
                                    ? 'bg-[#122a50] text-white shadow-2xs rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-[#0d9488] md:text-[#122a50] md:shadow-none'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-transparent md:text-slate-500 md:hover:text-slate-700 md:hover:border-slate-300 md:hover:bg-transparent'
                                    }`}
                            >
                                <Activity className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Workspace</span>
                            </button>

                            <button
                                type="button"
                                role="tab"
                                id="tab-overview"
                                aria-selected={activeTab === 'overview'}
                                aria-controls="panel-overview"
                                aria-label="Overview"
                                data-testid="cw-tab-overview"
                                onClick={() => setActiveTab('overview')}
                                className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] md:min-h-[44px] text-xs font-bold transition-all cursor-pointer ${activeTab === 'overview'
                                    ? 'bg-[#122a50] text-white shadow-2xs rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-[#0d9488] md:text-[#122a50] md:shadow-none'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-transparent md:text-slate-500 md:hover:text-slate-700 md:hover:border-slate-300 md:hover:bg-transparent'
                                    }`}
                            >
                                <User className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Overview</span>
                            </button>

                            <button
                                type="button"
                                role="tab"
                                id="tab-timeline"
                                aria-selected={activeTab === 'timeline'}
                                aria-controls="panel-timeline"
                                aria-label="History"
                                data-testid="cw-tab-timeline"
                                onClick={() => setActiveTab('timeline')}
                                className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] md:min-h-[44px] text-xs font-bold transition-all cursor-pointer ${activeTab === 'timeline'
                                    ? 'bg-[#122a50] text-white shadow-2xs rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-[#0d9488] md:text-[#122a50] md:shadow-none'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-transparent md:text-slate-500 md:hover:text-slate-700 md:hover:border-slate-300 md:hover:bg-transparent'
                                    }`}
                            >
                                <History className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>History</span>
                            </button>

                            <button
                                type="button"
                                role="tab"
                                id="tab-billing"
                                aria-selected={activeTab === 'billing'}
                                aria-controls="panel-billing"
                                aria-label="Billing"
                                data-testid="cw-tab-billing"
                                onClick={() => setActiveTab('billing')}
                                className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] md:min-h-[44px] text-xs font-bold transition-all cursor-pointer ${activeTab === 'billing'
                                    ? 'bg-[#122a50] text-white shadow-2xs rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-[#0d9488] md:text-[#122a50] md:shadow-none'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-transparent md:text-slate-500 md:hover:text-slate-700 md:hover:border-slate-300 md:hover:bg-transparent'
                                    }`}
                            >
                                <Receipt className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Billing</span>
                            </button>

                            {canUsePackagesModule && (
                                <button
                                    type="button"
                                    role="tab"
                                    id="tab-packages"
                                    aria-selected={activeTab === 'packages'}
                                    aria-controls="panel-packages"
                                    aria-label="Packages"
                                    data-testid="cw-tab-packages"
                                    onClick={() => setActiveTab('packages')}
                                    className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-[40px] md:min-h-[44px] text-xs font-bold transition-all cursor-pointer ${activeTab === 'packages'
                                        ? 'bg-[#122a50] text-white shadow-2xs rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-[#0d9488] md:text-[#122a50] md:shadow-none'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 rounded-lg px-1.5 py-2 md:py-3 md:px-1 md:rounded-none md:bg-transparent md:border-b-2 md:border-transparent md:text-slate-500 md:hover:text-slate-700 md:hover:border-slate-300 md:hover:bg-transparent'
                                        }`}
                                >
                                    <Package className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Packages</span>
                                </button>
                            )}
                        </nav>
                        </div>
                    </div>
                </div>

                {/* 3. Main Body */}
                <div className="w-full max-w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 min-w-0 pb-40 md:pb-24">
                    {workspaceActionError && (
                        <div className="mb-4" data-testid="cw-action-error-banner">
                            <AlertBanner
                                tone="danger"
                                title="Workspace Action Error"
                                action={
                                    <button
                                        type="button"
                                        onClick={() => setWorkspaceActionError(null)}
                                        className="text-xs font-semibold underline hover:opacity-80 cursor-pointer"
                                    >
                                        Dismiss
                                    </button>
                                }
                            >
                                {workspaceActionError}
                            </AlertBanner>
                        </div>
                    )}

                    {/* TAB 1: Clinical Workspace */}
                    {activeTab === 'clinical' && (
                        <div className="space-y-8">
                            {/* SECTION 1: DIGITAL INDEX CARD & DENTAL CHART */}
                            <section id="cwDigitalIndexCardContainer" aria-label="Digital Index Card" className="space-y-4">
                                {/* Four Financial Summaries Strip (Legacy V1 Parity: summary_strip.php — hidden on mobile since Overview has canonical totals) */}
                                <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4" id="dccSummaryStrip" data-testid="dcc-summary-strip">
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 md:gap-0 md:divide-x divide-slate-100 text-center">
                                        <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid="cw-total-fees">
                                            <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Total Billed</div>
                                            <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-slate-900 truncate" id="cwSummaryTotalFees">
                                                {formatPeso(latestVisitTotals.fee)}
                                            </div>
                                        </div>
                                        <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid="cw-package-discount">
                                            <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Package Discount</div>
                                            <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-emerald-600 truncate" id="cwSummaryPackageDiscount">
                                                {formatPeso(latestVisitTotals.discount)}
                                            </div>
                                        </div>
                                        <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid="cw-total-paid">
                                            <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Total Paid</div>
                                            <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-blue-600 truncate" id="cwSummaryTotalPaid">
                                                {formatPeso(latestVisitTotals.paid)}
                                            </div>
                                        </div>
                                        <div className="p-2 sm:p-3 rounded-xl bg-slate-50/70 md:bg-transparent border border-slate-100 md:border-0" data-testid="cw-today-charges">
                                            <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5 truncate">Balance Due</div>
                                            <div className="text-base sm:text-lg md:text-xl font-bold font-sans tabular-nums tracking-tight text-rose-600 truncate" id="cwSummaryTodayCharges">
                                                {formatPeso(latestVisitTotals.net)}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Treatment Ledger & Digital Index Card (S1-09.3, Manual pp. 70–77) */}
                                <TreatmentLedger
                                    context="dcc"
                                    ref={ledgerRef}
                                    patientId={patient.id}
                                    visitId={currentVisit.id}
                                    patientName={patient.name}
                                    patientReference={patient.chart_number || undefined}
                                    isLocked={isEncounterLocked}
                                    isReadOnly={isReadOnly}
                                    initialRows={latestLedgerRows}
                                    initialVisitTotals={latestVisitTotals}
                                    initialPatientHistory={ledger?.patient_history || []}
                                    initialBalanceSummary={currentBalance}
                                    initialEditLogs={latestEditLogs}
                                    currentDoctor={{ id: treating_doctor.id, name: treating_doctor.name }}
                                    onBalanceUpdated={(summary) => setCurrentBalance(summary)}
                                    onLedgerUpdated={handleLedgerUpdated}
                                    onEditLogsUpdated={setLatestEditLogs}
                                    onDirtyChange={setIsLedgerDirty}
                                    viewMode={workspaceViewMode}
                                    activePackage={patientPackage}
                                    initialProcedureTemplates={ledger?.procedure_templates}
                                />
                            </section>

                            {/* SECTION 2 & 3: CLINICAL DOCS & SOAP NOTES (Side-by-Side: Attachments Left, Notes Right) */}
                            <section id="cwNotesAndDocsSection" aria-label="Clinical Notes and Documents" className="pt-4 border-t border-slate-200">
                                <NotesAndDocsPanel
                                    ref={notesAndDocsRef}
                                    context="dcc"
                                    patientId={patientState.id}
                                    patientName={patientState.name}
                                    visitId={currentVisit.id}
                                    initialNotes={clinicalNoteDraft}
                                    initialAttachments={attachments || []}
                                    historyEncounters={encounter.patient_history?.past_visits?.map(pv => ({
                                        id: pv.id,
                                        visit_date: pv.started_at ? new Date(pv.started_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : `Visit #${pv.id}`,
                                        visit_type: pv.visit_type,
                                        status: pv.status,
                                        chief_complaint: pv.chief_complaint,
                                        clinical_summary: pv.clinical_summary,
                                        dentist_name: pv.doctor_name,
                                        clinical_note: pv.soap_summary,
                                    })) || []}
                                    historyDocuments={encounter.patient_history?.historical_attachments?.map(ha => ({
                                        id: ha.id,
                                        visit_id: ha.visit_id,
                                        visit_date: ha.visit_date || ha.uploaded_at || 'Previous File',
                                        attachment_type: ha.attachment_type,
                                        caption: ha.caption,
                                        description: ha.description,
                                        file_name: ha.file_name,
                                        file_size: ha.file_size,
                                        mime_type: ha.mime_type,
                                        uploader_name: ha.uploader_name || 'Clinician',
                                        uploaded_at: ha.uploaded_at,
                                        view_url: ha.view_url,
                                    })) || []}
                                    isLocked={isEncounterLocked}
                                    isReadOnly={isReadOnly}
                                    onNotesSaved={(notes) => {
                                        setClinicalNoteDraft(prev => ({ ...prev, ...notes }));
                                        setIsSoapDirty(false);
                                    }}
                                />
                            </section>
                        </div>
                    )}

                    {/* TAB 2: Overview */}
                    {activeTab === 'overview' && (
                        <div className="space-y-6" data-testid="cw-overview-tab">
                            {/* 1. Canonical Financial Metric Cards (5 Cards - 1:1 Parity with Patient Records) */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3" data-testid="cw-overview-financial-cards">
                                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                                        Total Billed
                                    </span>
                                    <span className="font-bold text-base sm:text-lg text-[#122a50] font-mono block truncate">
                                        {formatPeso(overviewNetBilled)}
                                    </span>
                                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                                        Lifetime Ledger Fees
                                    </span>
                                </div>

                                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                                        Total Paid
                                    </span>
                                    <span className="font-bold text-base sm:text-lg text-emerald-700 font-mono block truncate">
                                        {formatPeso(overviewTotalPaid)}
                                    </span>
                                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                                        Payments &amp; Receipts
                                    </span>
                                </div>

                                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                                        Balance Due
                                    </span>
                                    <span className="font-bold text-base sm:text-lg text-amber-700 font-mono block truncate">
                                        {formatPeso(overviewClinicalBalance)}
                                    </span>
                                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                                        Unpaid Procedures
                                    </span>
                                </div>

                                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                                        Active Package Due
                                    </span>
                                    <span className="font-bold text-base sm:text-lg text-blue-700 font-mono block truncate">
                                        {formatPeso(overviewPackageBalance)}
                                    </span>
                                    <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                                        Installments Remaining
                                    </span>
                                </div>

                                <div className="col-span-2 sm:col-span-1 p-3.5 rounded-2xl border border-rose-300 bg-rose-50/70 shadow-2xs">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800 block mb-1">
                                        Total Outstanding
                                    </span>
                                    <span className="font-bold text-lg sm:text-xl text-rose-900 font-mono block truncate">
                                        {formatPeso(overviewTotalOutstanding)}
                                    </span>
                                    <span className="text-[10px] text-rose-700 mt-0.5 block truncate font-medium">
                                        Canonical Deduplicated Total
                                    </span>
                                </div>
                            </div>

                            {/* 2. Active Treatment Package Summary Card (1:1 Parity with Patient Records) */}
                            <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-2xs flex flex-col justify-between" data-testid="cw-overview-active-package-card">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-3">
                                        <div className="flex items-center gap-2">
                                            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-sm">
                                                <i className="bi bi-box-seam" />
                                            </div>
                                            <div>
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-0">
                                                    Active Treatment Package
                                                </h3>
                                                <p className="font-bold text-sm text-[#122a50] mb-0">
                                                    {patientPackage?.package_name || 'No Active Package'}
                                                </p>
                                            </div>
                                        </div>

                                        {patientPackage ? (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                {patientPackage.status}
                                            </span>
                                        ) : (
                                            !isReadOnly && (
                                                <button
                                                    type="button"
                                                    onClick={() => handlePackageAction('enroll')}
                                                    className="text-xs font-bold text-[#354a78] hover:text-[#122a50] hover:underline cursor-pointer"
                                                >
                                                    + Enroll in Package
                                                </button>
                                            )
                                        )}
                                    </div>

                                    {patientPackage ? (
                                        <div className="space-y-3 pt-1">
                                            <div>
                                                <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                                                    <span>Payment Progress ({pkgProgressPercent}%)</span>
                                                    <span className="font-mono font-bold">
                                                        {formatPeso(patientPackage.amount_paid)} / {formatPeso(patientPackage.total_payable)}
                                                    </span>
                                                </div>
                                                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                                    <div
                                                        className="h-full bg-gradient-to-r from-blue-500 to-emerald-500 transition-all duration-300"
                                                        style={{ width: `${pkgProgressPercent}%` }}
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                                                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                                    <span className="text-[10px] text-slate-400 block uppercase">
                                                        Contract Amount
                                                    </span>
                                                    <span className="font-bold text-slate-800 font-mono">
                                                        {formatPeso((patientPackage as any).contract_amount ?? patientPackage.total_payable)}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                                    <span className="text-[10px] text-slate-400 block uppercase">
                                                        Remaining Balance
                                                    </span>
                                                    <span className="font-bold text-rose-700 font-mono">
                                                        {formatPeso(patientPackage.remaining_balance)}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="py-4 text-center text-xs text-slate-400">
                                            <p className="mb-0">Patient does not have an active orthodontic or clinical treatment package.</p>
                                        </div>
                                    )}
                                </div>

                                {patientPackage && (
                                    <div className="pt-3 border-t border-slate-100 mt-3 flex justify-end">
                                        <button
                                            type="button"
                                            onClick={() => handlePackageAction('payment')}
                                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#354a78] hover:text-[#122a50] transition cursor-pointer"
                                        >
                                            <span>Open Package Details</span>
                                            <i className="bi bi-arrow-right" />
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* 3. Demographics, Doctor Credentials & Chairside Safety Alerts */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                {/* Demographics & Emergency Contact */}
                                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                                    <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                        Patient Demographic &amp; Contact Details
                                    </h3>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Full Name:</span>
                                            <span className="text-slate-900 font-medium">{patientState.name}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Chart Number:</span>
                                            <span className="text-slate-900 font-mono">#{patientState.chart_number || 'N/A'}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Date of Birth:</span>
                                            <span className="text-slate-900">{patientState.date_of_birth || 'Not recorded'}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Gender:</span>
                                            <span className="text-slate-900 capitalize">{patientState.gender || 'Not specified'}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Contact Phone:</span>
                                            <span className="text-slate-900 font-mono">{patientState.contact_number || 'None'}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Emergency Contact:</span>
                                            <span className="text-slate-900">
                                                {patientState.emergency_contact || 'None'}
                                                {patientState.emergency_contact_phone ? ` (${patientState.emergency_contact_phone})` : ''}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Attending Doctor Verification Card */}
                                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                        <h3 className="text-sm font-bold text-slate-900">
                                            Attending Practitioner Credentials
                                        </h3>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${treating_doctor.is_verified
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : 'bg-amber-50 text-amber-800 border-amber-200'
                                                }`}
                                        >
                                            {treating_doctor.is_verified ? 'Verified Practitioner' : 'Pending Verification'}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Treating Dentist:</span>
                                            <span className="text-slate-900 font-semibold">{treating_doctor.name}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">PRC License No.:</span>
                                            <span className="text-slate-900 font-mono">{treating_doctor.license_number || 'Not on file'}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Specialization:</span>
                                            <span className="text-slate-900">{treating_doctor.specialization || 'General Dentistry'}</span>
                                        </div>
                                        <div>
                                            <span className="font-semibold text-slate-500 block">Prescription Authority:</span>
                                            <span className="text-slate-900 font-medium">{treating_doctor.can_prescribe ? 'Authorized' : 'Restricted'}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Live Chairside Allergies & Medical Alerts Editor */}
                            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900">
                                            Allergies &amp; Medical Alerts (Live Chairside Update)
                                        </h3>
                                        <p className="text-[11px] text-slate-500">
                                            Comma-separated critical allergies, drug sensitivities, and medical alerts persisted directly to patient record.
                                        </p>
                                    </div>
                                    {patientState.medical_alerts_updated_at && (
                                        <span className="text-[11px] text-slate-400">
                                            Updated {new Date(patientState.medical_alerts_updated_at).toLocaleString()}
                                        </span>
                                    )}
                                </div>

                                <form onSubmit={(e) => { void handleSaveMedicalAlerts(e); }} className="space-y-4">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                                Allergies Summary
                                            </label>
                                            <textarea
                                                rows={3}
                                                disabled={isReadOnly}
                                                data-testid="cw-input-allergies"
                                                value={allergiesInput}
                                                onChange={(e) => setAllergiesInput(e.target.value)}
                                                placeholder="e.g., Penicillin, Latex, NSAIDs"
                                                className="w-full text-xs rounded-lg border border-slate-200 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                                Medical Alerts &amp; Conditions
                                            </label>
                                            <textarea
                                                rows={3}
                                                disabled={isReadOnly}
                                                data-testid="cw-input-medical-alerts"
                                                value={medicalAlertsInput}
                                                onChange={(e) => setMedicalAlertsInput(e.target.value)}
                                                placeholder="e.g., Hypertension, Anticoagulant therapy, Pregnancy"
                                                className="w-full text-xs rounded-lg border border-slate-200 p-2.5 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                            />
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div
                                            role={alertsFeedback?.type === 'error' ? 'alert' : 'status'}
                                            data-testid="cw-alerts-feedback"
                                            className={`text-xs font-medium ${alertsFeedback?.type === 'error' ? 'text-rose-700' : 'text-emerald-700'
                                                }`}
                                        >
                                            {alertsFeedback?.text}
                                        </div>
                                        <button
                                            type="submit"
                                            disabled={isReadOnly || isSavingAlerts}
                                            data-testid="btn-save-medical-alerts"
                                            className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs disabled:opacity-50"
                                        >
                                            {isSavingAlerts ? 'Saving...' : 'Save Safety Alerts'}
                                        </button>
                                    </div>
                                </form>
                            </div>

                            {/* Pending Treatment Plans & Follow-Ups */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-3">
                                    <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                                        Pending Treatment Plans ({encounter.patient_history?.pending_treatment_plans.length ?? 0})
                                    </h3>
                                    {!encounter.patient_history?.pending_treatment_plans.length ? (
                                        <p className="text-xs text-slate-400">No pending planned procedures for this patient.</p>
                                    ) : (
                                        <div className="divide-y divide-slate-100 text-xs">
                                            {encounter.patient_history.pending_treatment_plans.map((plan) => (
                                                <div key={`${plan.source}-${plan.id}`} className="py-2 flex items-center justify-between gap-2">
                                                    <div>
                                                        <div className="font-semibold text-slate-900">
                                                            {plan.tooth_number ? `Tooth ${plan.tooth_number} · ` : ''}
                                                            {plan.procedure_name}
                                                        </div>
                                                        {plan.notes && <div className="text-[11px] text-slate-500">{plan.notes}</div>}
                                                    </div>
                                                    {plan.fee !== null && (
                                                        <span className="font-mono font-semibold text-slate-700">{formatPeso(plan.fee)}</span>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-3">
                                    <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                                        Scheduled Follow-Ups ({encounter.patient_history?.follow_ups.length ?? 0})
                                    </h3>
                                    {!encounter.patient_history?.follow_ups.length ? (
                                        <p className="text-xs text-slate-400">No follow-up recalls scheduled.</p>
                                    ) : (
                                        <div className="divide-y divide-slate-100 text-xs">
                                            {encounter.patient_history.follow_ups.map((fu) => (
                                                <div key={fu.id} className="py-2 flex items-center justify-between gap-2">
                                                    <div>
                                                        <div className="font-semibold text-slate-900">
                                                            {fu.interval_label || fu.followup_type}
                                                        </div>
                                                        {fu.notes && <div className="text-[11px] text-slate-500">{fu.notes}</div>}
                                                    </div>
                                                    <div className="text-right">
                                                        <div className="font-mono text-slate-700">{fu.recommended_due_date || '—'}</div>
                                                        <span className="text-[10px] uppercase font-bold text-emerald-700">{fu.status}</span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: Timeline & History */}
                    {activeTab === 'timeline' && (
                        <div className="space-y-6">
                            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                    Past Consultations &amp; Encounter History ({encounter.patient_history?.past_visits.length ?? 0})
                                </h3>
                                {!encounter.patient_history?.past_visits.length ? (
                                    <div className="text-xs text-slate-600 space-y-2">
                                        <p>• Encounter initialized at: <strong>{visit.started_at ? new Date(visit.started_at).toLocaleString() : 'N/A'}</strong></p>
                                        <p>• Chief Complaint: <em>{visit.chief_complaint || 'None recorded at check-in'}</em></p>
                                        <p>• Primary Attending Doctor: <strong>{treating_doctor.name}</strong></p>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        {encounter.patient_history.past_visits.map((pv) => (
                                            <div
                                                key={pv.id}
                                                className={`p-4 rounded-xl border text-xs space-y-2 ${pv.is_current ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200 bg-slate-50/40'
                                                    }`}
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-bold text-slate-900">
                                                            {pv.started_at ? new Date(pv.started_at).toLocaleString() : `Visit #${pv.id}`}
                                                        </span>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white border border-slate-200 text-slate-700">
                                                            {pv.status}
                                                        </span>
                                                        {pv.is_current && (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0d9488] text-white">
                                                                Current Encounter
                                                            </span>
                                                        )}
                                                    </div>
                                                    {!pv.is_current && (
                                                        <a
                                                            href={`/app/clinical/encounters/${pv.id}`}
                                                            className="text-blue-700 hover:text-blue-900 font-semibold hover:underline"
                                                        >
                                                            Open Encounter &rarr;
                                                        </a>
                                                    )}
                                                </div>
                                                <div className="text-slate-600">
                                                    <strong>{pv.doctor_name}</strong> · {pv.branch_name}
                                                    {pv.chief_complaint ? ` · Complaint: ${pv.chief_complaint}` : ''}
                                                </div>
                                                {pv.soap_summary && (pv.soap_summary.subjective || pv.soap_summary.objective || pv.soap_summary.assessment || pv.soap_summary.plan) && (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-2.5 rounded-lg bg-white border border-slate-200/80 text-[11px]">
                                                        {pv.soap_summary.subjective && <div><strong>S:</strong> {pv.soap_summary.subjective}</div>}
                                                        {pv.soap_summary.objective && <div><strong>O:</strong> {pv.soap_summary.objective}</div>}
                                                        {pv.soap_summary.assessment && <div><strong>A:</strong> {pv.soap_summary.assessment}</div>}
                                                        {pv.soap_summary.plan && <div><strong>P:</strong> {pv.soap_summary.plan}</div>}
                                                    </div>
                                                )}
                                                {pv.procedures.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {pv.procedures.map((proc) => (
                                                            <span
                                                                key={proc.id}
                                                                className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-700"
                                                            >
                                                                {proc.tooth_numbers ? `#${proc.tooth_numbers} ` : ''}
                                                                {proc.procedure_name} ({formatPeso(proc.final_price)})
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Historical Attachments */}
                            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-3">
                                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                                    Historical Clinical Documents &amp; X-Rays ({encounter.patient_history?.historical_attachments.length ?? 0})
                                </h3>
                                {!encounter.patient_history?.historical_attachments.length ? (
                                    <p className="text-xs text-slate-400">No historical radiographs or documents on file.</p>
                                ) : (
                                    <div className="divide-y divide-slate-100 text-xs">
                                        {encounter.patient_history.historical_attachments.map((att) => (
                                            <div key={att.id} className="py-2.5 flex items-center justify-between gap-3">
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-slate-900 truncate">{att.file_name}</div>
                                                    <div className="text-[11px] text-slate-500">
                                                        {att.attachment_type}
                                                        {att.caption ? ` · ${att.caption}` : ''}
                                                        {att.uploaded_at ? ` · ${new Date(att.uploaded_at).toLocaleDateString()}` : ''}
                                                    </div>
                                                </div>
                                                <a
                                                    href={att.view_url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="shrink-0 px-3 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700"
                                                >
                                                    View
                                                </a>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB 4: Invoices & Billing (1:1 Parity with Patient Records Billing Tab) */}
                    {activeTab === 'billing' && (
                        <BillingTab
                            patient={billingPatient}
                            isReadOnly={isReadOnly}
                            onRefreshPatient={() => router.reload({ only: ['encounter'] })}
                        />
                    )}

                    {/* TAB 5: Clinic Packages & Installments (Manual pp. 105–119) */}
                    {activeTab === 'packages' && (
                        canUsePackagesModule ? (
                            <PatientPackageTab
                                patientId={patient.id}
                                patientName={patient.name}
                                visitId={currentVisit.id}
                                isReadOnly={isReadOnly}
                                triggerAction={packageTriggerAction}
                                onTriggerActionHandled={() => setPackageTriggerAction(null)}
                                onActivePackageChange={(pkg) =>
                                    setPatientPackage(
                                        pkg
                                            ? {
                                                id: pkg.id,
                                                package_name: pkg.package?.package_name || 'Treatment Package',
                                                payment_type: pkg.package?.payment_type || 'Installment',
                                                total_payable: Number(pkg.total_payable),
                                                amount_paid: Number(pkg.amount_paid),
                                                remaining_balance: Number(pkg.remaining_balance),
                                                status: pkg.status,
                                            }
                                            : null
                                    )
                                }
                                onPaymentRecorded={() => {
                                    // Balance updated on patient package
                                }}
                            />
                        ) : (
                            <div data-testid="cw-packages-unavailable-banner">
                                <AlertBanner
                                    tone="info"
                                    title="Treatment Packages Unavailable on Current Plan"
                                >
                                    Clinic package contracts and installment amortization schedules are not enabled for your current subscription plan or role.
                                </AlertBanner>
                            </div>
                        )
                    )}

                </div>

                {/* Floating Persistent Clinical Action Toolbar */}
                <ClinicalActionToolbar
                    isReadOnly={isReadOnly}
                    isEncounterLocked={isEncounterLocked}
                    isSaving={isSaving}
                    hasUnsavedChanges={hasUnsavedChanges}
                    activePackage={patientPackage}
                    canUsePackages={canUsePackagesModule}
                    hasQueueTicket={Boolean(queue_ticket)}
                    isCompleted={currentVisit.status === 'completed'}
                    context="dcc"
                    workspaceViewMode={workspaceViewMode}
                    onAddRow={() => requestAddLedgerRow('')}
                    onSave={() => { void handleSaveWorkspace(); }}
                    onScrollToDocs={handleScrollToDocs}
                    onScrollToNotes={handleOpenNotesHistory}
                    onScrollToNotesAndDocs={handleScrollToNotesAndDocs}
                    onPackageAction={handlePackageAction}
                    onRevert={handleRevert}
                    onNoShow={handleNoShow}
                    onComplete={() => setIsCompleteModalOpen(true)}
                    onClose={handleCloseWorkspace}
                    onQuickTag={(field, tag) => {
                        handleScrollToNotes();
                        soapNotesRef.current?.insertQuickTag?.(field, tag);
                    }}
                />

                <ConfirmModal
                    isOpen={Boolean(pendingConfirmAction)}
                    onClose={() => !isExecutingConfirmAction && setPendingConfirmAction(null)}
                    onConfirm={executeConfirmedWorkspaceAction}
                    title={pendingConfirmAction === 'revert' ? 'Return Patient to Waiting Queue?' : 'Mark Appointment as No Show?'}
                    message={
                        pendingConfirmAction === 'revert'
                            ? 'Return this patient to waiting queue? Their visit status will be reverted.'
                            : 'Mark this patient appointment as No Show?'
                    }
                    confirmLabel={pendingConfirmAction === 'revert' ? 'Return to Queue' : 'Mark No Show'}
                    variant="warning"
                    isLoading={isExecutingConfirmAction}
                    confirmTestId="btn-confirm-workspace-action"
                />

                {/* 4. Complete Visit & Receipt Modals (S1-09.4, Manual pp. 89–95) */}
                <CompleteVisitModal
                    isOpen={isCompleteModalOpen}
                    onClose={() => setIsCompleteModalOpen(false)}
                    visitId={currentVisit.id}
                    patient={patient}
                    currentDoctor={{ id: treating_doctor.id, name: treating_doctor.name }}
                    ledgerRows={latestLedgerRows}
                    visitTotals={latestVisitTotals}
                    activePackage={patientPackage}
                    onCompleteSuccess={handleCompleteSuccess}
                />

                <VisitReceiptModal
                    isOpen={isReceiptModalOpen}
                    onClose={() => {
                        setIsReceiptModalOpen(false);
                        router.visit('/app/dcc?auto_call=1');
                    }}
                    visitId={currentVisit.id}
                    clinicName={sharedProps.tenant?.name}
                    receipt={completedReceipt}
                    followUpInfo={followUpInfo}
                />

                {/* 5. Notes & Docs Unified History Modal in DCC */}
                <Modal
                    isOpen={isNotesDocsHistoryOpen}
                    onClose={() => setIsNotesDocsHistoryOpen(false)}
                    title="Patient Documents & Clinical Notes History"
                    subtitle={`Patient: ${patient.name} · Chart: #${patient.chart_number || 'N/A'}`}
                    size="xl"
                >
                    <ClinicalNotesAndDocsHistory
                        encounters={encounter.patient_history?.past_visits?.map(pv => ({
                            id: pv.id,
                            visit_date: pv.started_at ? new Date(pv.started_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : `Visit #${pv.id}`,
                            visit_type: pv.visit_type,
                            status: pv.status,
                            chief_complaint: pv.chief_complaint,
                            clinical_summary: pv.clinical_summary,
                            dentist_name: pv.doctor_name,
                            clinical_note: pv.soap_summary,
                        })) || []}
                        documents={encounter.patient_history?.historical_attachments?.map(ha => ({
                            id: ha.id,
                            visit_id: ha.visit_id,
                            visit_date: ha.visit_date || ha.uploaded_at || 'Previous File',
                            attachment_type: ha.attachment_type,
                            caption: ha.caption,
                            description: ha.description,
                            file_name: ha.file_name,
                            file_size: ha.file_size,
                            mime_type: ha.mime_type,
                            uploader_name: ha.uploader_name || 'Clinician',
                            uploaded_at: ha.uploaded_at,
                            view_url: ha.view_url,
                        })) || []}
                        patientId={patient.id}
                        patientName={patient.name}
                        isReadOnly={isReadOnly}
                    />
                </Modal>
            </div>
        </AppShellLayout>
    );
}
