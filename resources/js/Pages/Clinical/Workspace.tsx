import { useState, useCallback, useRef, useEffect } from 'react';
import { Head, usePage, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Modal, ConfirmModal } from '@/Components/ui/Modal';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import type { SharedInertiaProps } from '@/types/inertia';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';
import { PatientEncounterHeader, EncounterPatient, EncounterVisit } from '@/Components/Clinical/PatientEncounterHeader';
import { ClinicalActionToolbar } from '@/Components/Clinical/ClinicalActionToolbar';
import { type ClinicalNoteData, type SoapNotesEditorHandle } from '@/Components/Clinical/SoapNotesEditor';
import { type EncounterAttachment } from '@/Components/Clinical/VisitAttachments';
import { NotesAndDocsPanel, type NotesAndDocsHandle } from '@/Components/Clinical/NotesAndDocsPanel';
import { ClinicalNotesAndDocsHistory } from '@/Components/Clinical/ClinicalNotesAndDocsHistory';
import { TreatmentLedger, TreatmentLedgerRow, LedgerTotals, PatientBalanceSummary, TreatmentLedgerHandle, LedgerEditLogItem } from '@/Components/Clinical/TreatmentLedger';
import { OdontogramChart, OdontogramPayload } from '@/Components/Clinical/Odontogram/OdontogramChart';
import { CompleteVisitModal } from '@/Components/Clinical/CompleteVisitModal';
import { VisitReceiptModal } from '@/Components/Clinical/VisitReceiptModal';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';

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
    };
    odontogram?: OdontogramPayload;
    patient_history?: PatientHistoryPayload;
}

interface WorkspaceProps {
    encounter: EncounterPayload;
}

export default function Workspace({ encounter }: WorkspaceProps) {
    const { visit, patient, treating_doctor, scheduled_doctor, queue_ticket, clinical_note, attachments, ledger } = encounter;
    const initialUrlTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    const resolvedInitialTab = initialUrlTab && ['clinical', 'overview', 'timeline', 'billing', 'packages'].includes(initialUrlTab)
        ? (initialUrlTab as 'clinical' | 'overview' | 'timeline' | 'billing' | 'packages')
        : 'clinical';
    const [activeTab, setActiveTab] = useState<'clinical' | 'overview' | 'timeline' | 'billing' | 'packages'>(resolvedInitialTab);
    const initialChartMode = encounter.default_clinical_chart === 'digital_index_card'
        ? 'index_card'
        : encounter.default_clinical_chart === 'odontogram'
            ? 'odontogram'
            : 'both';
    const [workspaceViewMode, setWorkspaceViewMode] = useState<'both' | 'odontogram' | 'index_card'>(initialChartMode);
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
        if (activeTab === 'clinical' && workspaceViewMode !== 'odontogram' && ledgerRef.current) {
            ledgerRef.current.addRowWithTooth(toothStr);
            return;
        }
        setActiveTab('clinical');
        if (workspaceViewMode === 'odontogram') {
            setWorkspaceViewMode('both');
        }
        setPendingAddRowTooth(toothStr);
    }, [activeTab, workspaceViewMode, isReadOnly, isEncounterLocked]);

    useEffect(() => {
        if (pendingAddRowTooth === null) return;
        if (activeTab === 'clinical' && workspaceViewMode !== 'odontogram' && ledgerRef.current) {
            ledgerRef.current.addRowWithTooth(pendingAddRowTooth);
            setPendingAddRowTooth(null);
        }
    }, [pendingAddRowTooth, activeTab, workspaceViewMode]);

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
                    className={`border-b ${(patientState.allergies && patientState.allergies.length > 0) ||
                        (patientState.medical_alerts && patientState.medical_alerts.length > 0)
                        ? 'bg-rose-50 border-rose-200'
                        : 'bg-slate-50 border-slate-200'
                        }`}
                >
                    <div className="w-full max-w-full px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold uppercase tracking-wider text-slate-700">
                                Clinical Alerts:
                            </span>
                            {patientState.allergies && patientState.allergies.length > 0 && (
                                <div className="inline-flex flex-wrap items-center gap-1">
                                    {patientState.allergies.map((allergy, idx) => (
                                        <span
                                            key={`allergy-${idx}`}
                                            className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 font-bold text-[11px]"
                                        >
                                            Allergy: {allergy}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {patientState.medical_alerts && patientState.medical_alerts.length > 0 && (
                                <div className="inline-flex flex-wrap items-center gap-1">
                                    {patientState.medical_alerts.map((alertItem, idx) => (
                                        <span
                                            key={`alert-${idx}`}
                                            className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px]"
                                        >
                                            Alert: {alertItem}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {(!patientState.allergies || patientState.allergies.length === 0) &&
                                (!patientState.medical_alerts || patientState.medical_alerts.length === 0) && (
                                    <span className="text-slate-500">
                                        No allergies or medical alerts recorded for this patient.
                                    </span>
                                )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setActiveTab('overview')}
                            className="text-blue-700 hover:text-blue-900 font-semibold hover:underline cursor-pointer"
                        >
                            Update Safety Alerts &rarr;
                        </button>
                    </div>
                </div>

                {/* 2. Workspace Navigation Tabs (Mirrors Legacy V1 Tabs) */}
                <div className="bg-white border-b border-slate-200">
                    <div className="w-full max-w-full px-4 sm:px-6 lg:px-8">
                        <nav className="flex space-x-4 sm:space-x-6 overflow-x-auto pb-1 sm:pb-0" aria-label="Tabs">
                            <button
                                type="button"
                                data-testid="cw-tab-clinical"
                                onClick={() => setActiveTab('clinical')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 shrink-0 whitespace-nowrap min-h-[44px] transition-colors cursor-pointer ${activeTab === 'clinical'
                                    ? 'border-[#0d9488] text-[#122a50]'
                                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                    }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                                </svg>
                                <span>Clinical Workspace</span>
                            </button>

                            <button
                                type="button"
                                data-testid="cw-tab-overview"
                                onClick={() => setActiveTab('overview')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 shrink-0 whitespace-nowrap min-h-[44px] transition-colors cursor-pointer ${activeTab === 'overview'
                                    ? 'border-[#0d9488] text-[#122a50]'
                                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                    }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                                <span>Overview</span>
                            </button>

                            <button
                                type="button"
                                data-testid="cw-tab-timeline"
                                onClick={() => setActiveTab('timeline')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 shrink-0 whitespace-nowrap min-h-[44px] transition-colors cursor-pointer ${activeTab === 'timeline'
                                    ? 'border-[#0d9488] text-[#122a50]'
                                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                    }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                                </svg>
                                <span>Timeline & History</span>
                            </button>

                            <button
                                type="button"
                                data-testid="cw-tab-billing"
                                onClick={() => setActiveTab('billing')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 shrink-0 whitespace-nowrap min-h-[44px] transition-colors cursor-pointer ${activeTab === 'billing'
                                    ? 'border-[#0d9488] text-[#122a50]'
                                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                    }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                                </svg>
                                <span>Invoices & Billing</span>
                            </button>

                            {canUsePackagesModule && (
                                <button
                                    type="button"
                                    data-testid="cw-tab-packages"
                                    onClick={() => setActiveTab('packages')}
                                    className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 shrink-0 whitespace-nowrap min-h-[44px] transition-colors cursor-pointer ${activeTab === 'packages'
                                        ? 'border-[#0d9488] text-[#122a50]'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                        }`}
                                >
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                    </svg>
                                    <span>Packages & Installments</span>
                                </button>
                            )}
                        </nav>
                    </div>
                </div>

                {/* 3. Main Body */}
                <div className="w-full max-w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 min-w-0 pb-36">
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
                                {/* Four Financial Summaries Strip (Legacy V1 Parity: summary_strip.php) */}
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4" id="dccSummaryStrip" data-testid="dcc-summary-strip">
                                    <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-100 text-center">
                                        <div className="p-3" data-testid="cw-total-fees">
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Total Fees</div>
                                            <div className="text-xl font-bold font-sans tabular-nums tracking-tight text-slate-900" id="cwSummaryTotalFees">
                                                {formatPeso(latestVisitTotals.fee)}
                                            </div>
                                        </div>
                                        <div className="p-3" data-testid="cw-package-discount">
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Package Discount</div>
                                            <div className="text-xl font-bold font-sans tabular-nums tracking-tight text-emerald-600" id="cwSummaryPackageDiscount">
                                                {formatPeso(latestVisitTotals.discount)}
                                            </div>
                                        </div>
                                        <div className="p-3" data-testid="cw-total-paid">
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Total Paid</div>
                                            <div className="text-xl font-bold font-sans tabular-nums tracking-tight text-blue-600" id="cwSummaryTotalPaid">
                                                {formatPeso(latestVisitTotals.paid)}
                                            </div>
                                        </div>
                                        <div className="p-3" data-testid="cw-today-charges">
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Today's Charges</div>
                                            <div className="text-xl font-bold font-sans tabular-nums tracking-tight text-rose-600" id="cwSummaryTodayCharges">
                                                {formatPeso(latestVisitTotals.net)}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Clinical Chart Mode Toggle: Odontogram vs Digital Index Card vs Split */}
                                <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                            Clinical Chart View:
                                        </span>
                                        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 border border-slate-200" role="group" aria-label="Clinical view mode">
                                            <button
                                                type="button"
                                                data-testid="view-mode-split"
                                                onClick={() => setWorkspaceViewMode('both')}
                                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${workspaceViewMode === 'both'
                                                    ? 'bg-white text-[#122a50] shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                            >
                                                <i className="bi bi-columns-gap" />
                                                <span>Split View</span>
                                            </button>
                                            <button
                                                type="button"
                                                data-testid="view-mode-odontogram"
                                                onClick={() => setWorkspaceViewMode('odontogram')}
                                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${workspaceViewMode === 'odontogram'
                                                    ? 'bg-white text-[#122a50] shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                            >
                                                <i className="bi bi-grid-3x3" />
                                                <span>Odontogram</span>
                                            </button>
                                            <button
                                                type="button"
                                                data-testid="view-mode-index-card"
                                                onClick={() => setWorkspaceViewMode('index_card')}
                                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${workspaceViewMode === 'index_card'
                                                    ? 'bg-white text-[#122a50] shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                            >
                                                <i className="bi bi-card-checklist" />
                                                <span>Digital Index Card</span>
                                            </button>
                                        </div>
                                    </div>

                                    <div className="text-xs text-slate-500 flex items-center gap-2">
                                        <span className="inline-flex items-center gap-1">
                                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                            <span className="font-semibold text-slate-700">FDI &amp; Universal Dental Notation</span>
                                        </span>
                                    </div>
                                </div>

                                {/* 32-Tooth Interactive Odontogram Chart (S1-10.1, Manual pp. 68–79) */}
                                {workspaceViewMode !== 'index_card' && (
                                    <OdontogramChart
                                        visitId={currentVisit.id}
                                        initialOdontogram={encounter.odontogram}
                                        isLocked={isReadOnly || isEncounterLocked}
                                        onAddRowForSelected={(teethStr) => {
                                            requestAddLedgerRow(teethStr);
                                        }}
                                    />
                                )}

                                {/* Treatment Ledger & Digital Index Card (S1-09.3, Manual pp. 70–77) */}
                                {workspaceViewMode !== 'odontogram' && (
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
                                        viewMode={workspaceViewMode === 'index_card' ? 'index_card' : 'split'}
                                        activePackage={patientPackage}
                                    />
                                )}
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
                        <div className="space-y-6">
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

                    {/* TAB 4: Invoices & Billing */}
                    {activeTab === 'billing' && (
                        <div className="space-y-6">
                            {/* Running Balance Banner */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Lifetime Billed
                                    </span>
                                    <div className="mt-1 text-xl font-bold font-sans tabular-nums tracking-tight text-slate-900">
                                        {formatPeso(currentBalance?.lifetime_net || 0)}
                                    </div>
                                    <span className="text-[11px] text-slate-400">Total net clinical fees</span>
                                </div>

                                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Lifetime Paid
                                    </span>
                                    <div className="mt-1 text-xl font-bold font-sans tabular-nums tracking-tight text-emerald-700">
                                        {formatPeso(currentBalance?.lifetime_paid || 0)}
                                    </div>
                                    <span className="text-[11px] text-slate-400">Recorded payments received</span>
                                </div>

                                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Outstanding Balance
                                    </span>
                                    <div className={`mt-1 text-xl font-bold font-sans tabular-nums tracking-tight ${(currentBalance?.running_balance || 0) > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                        {formatPeso(currentBalance?.running_balance || 0)}
                                    </div>
                                    <span className="text-[11px] text-slate-400">Current account balance</span>
                                </div>
                            </div>

                            {/* Sticky Action Toolbar uses solid white surface */}

                            {/* Treatment Ledger Mirror in Billing Tab */}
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
                                activePackage={patientPackage}
                            />
                        </div>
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
                    onCompleteSuccess={handleCompleteSuccess}
                />

                <VisitReceiptModal
                    isOpen={isReceiptModalOpen}
                    onClose={() => setIsReceiptModalOpen(false)}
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
