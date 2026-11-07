import { useState, useCallback, useRef } from 'react';
import { Head, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import type { SharedInertiaProps } from '@/types/inertia';
import { WorkspaceHeader, EncounterPatient, EncounterVisit } from '@/Components/Clinical/WorkspaceHeader';
import { SoapNotesEditor, ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';
import { VisitAttachments, EncounterAttachment } from '@/Components/Clinical/VisitAttachments';
import { TreatmentLedger, TreatmentLedgerRow, LedgerTotals, PatientBalanceSummary, TreatmentLedgerHandle } from '@/Components/Clinical/TreatmentLedger';
import { OdontogramChart, OdontogramPayload } from '@/Components/Clinical/Odontogram/OdontogramChart';
import { CompleteVisitModal } from '@/Components/Clinical/CompleteVisitModal';
import { VisitReceiptModal } from '@/Components/Clinical/VisitReceiptModal';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';

interface EncounterPayload {
    default_clinical_chart?: 'digital_index_card' | 'odontogram' | 'split';
    visit: EncounterVisit;
    patient: EncounterPatient;
    treating_doctor: { id: number; name: string; email: string };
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
    };
    odontogram?: OdontogramPayload;
}

interface WorkspaceProps {
    encounter: EncounterPayload;
}

export default function Workspace({ encounter }: WorkspaceProps) {
    const { visit, patient, treating_doctor, scheduled_doctor, queue_ticket, appointment, clinical_note, attachments, ledger } = encounter;
    const [activeTab, setActiveTab] = useState<'clinical' | 'overview' | 'timeline' | 'billing' | 'packages'>('clinical');
    const initialChartMode = encounter.default_clinical_chart === 'digital_index_card'
        ? 'index_card'
        : encounter.default_clinical_chart === 'odontogram'
        ? 'odontogram'
        : 'both';
    const [workspaceViewMode, setWorkspaceViewMode] = useState<'both' | 'odontogram' | 'index_card'>(initialChartMode);
    const [currentBalance, setCurrentBalance] = useState<PatientBalanceSummary | undefined>(ledger?.patient_balance_summary);

    // Visit Completion & Receipt State (S1-09.4, Manual pp. 89–95)
    const [currentVisit, setCurrentVisit] = useState<EncounterVisit>(visit);
    const [isCompleteModalOpen, setIsCompleteModalOpen] = useState(false);
    const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
    const [latestLedgerRows, setLatestLedgerRows] = useState<TreatmentLedgerRow[]>(ledger?.rows || []);
    const [latestVisitTotals, setLatestVisitTotals] = useState<LedgerTotals>(ledger?.visit_totals || { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 });
    const [completedReceipt, setCompletedReceipt] = useState<any>(null);
    const [followUpInfo, setFollowUpInfo] = useState<any>(null);
    const ledgerRef = useRef<TreatmentLedgerHandle>(null);

    const handleCompleteSuccess = useCallback((result: any) => {
        setCurrentVisit(prev => ({
            ...prev,
            status: 'completed',
            completed_at: new Date().toISOString(),
        }));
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
    const isEncounterLocked = isReadOnly || clinical_note.is_locked || currentVisit.status === 'completed';

    return (
        <AppShellLayout activeSection="dcc">
            <Head title={`Clinical Workspace - ${patient.name}`} />

            <div className="min-h-screen bg-slate-50 flex flex-col">
                {/* 1. Master Workspace Patient Header */}
                <WorkspaceHeader
                    patient={patient}
                    visit={currentVisit}
                    treatingDoctor={treating_doctor}
                    scheduledDoctor={scheduled_doctor}
                    queueTicket={queue_ticket}
                    onOpenCompleteModal={isReadOnly ? undefined : () => setIsCompleteModalOpen(true)}
                    onViewReceipt={completedReceipt ? () => setIsReceiptModalOpen(true) : undefined}
                />

                {/* 2. Workspace Navigation Tabs (Mirrors Legacy V1 Tabs) */}
                <div className="bg-white border-b border-slate-200">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                        <nav className="flex space-x-6 overflow-x-auto" aria-label="Tabs">
                            <button
                                type="button"
                                onClick={() => setActiveTab('clinical')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'clinical'
                                        ? 'border-blue-600 text-blue-700'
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
                                onClick={() => setActiveTab('overview')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'overview'
                                        ? 'border-blue-600 text-blue-700'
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
                                onClick={() => setActiveTab('timeline')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'timeline'
                                        ? 'border-blue-600 text-blue-700'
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
                                onClick={() => setActiveTab('billing')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'billing'
                                        ? 'border-blue-600 text-blue-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                                </svg>
                                <span>Invoices & Billing</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab('packages')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'packages'
                                        ? 'border-blue-600 text-blue-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                </svg>
                                <span>Packages & Installments</span>
                            </button>
                        </nav>
                    </div>
                </div>

                {/* 3. Main Body */}
                <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full flex-1">
                    {/* TAB 1: Clinical Workspace */}
                    {activeTab === 'clinical' && (
                        <div className="space-y-6">
                            {/* Summary Metrics Strip (Legacy V1 Parity) */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Session Status
                                    </div>
                                    <div className="mt-1 text-base font-bold text-slate-900 capitalize">
                                        {currentVisit.status === 'open' ? 'Active In Chair' : currentVisit.status}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400">
                                        Type: {currentVisit.visit_type}
                                    </div>
                                </div>

                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Attending Dentist
                                    </div>
                                    <div className="mt-1 text-base font-bold text-slate-900 truncate">
                                        {treating_doctor.name}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                                        {treating_doctor.email}
                                    </div>
                                </div>

                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Intake Context
                                    </div>
                                    <div className="mt-1 text-base font-bold text-slate-900">
                                        {queue_ticket ? queue_ticket.queue_code : 'Scheduled Direct'}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400">
                                        {appointment ? appointment.service_name : 'Walk-in encounter'}
                                    </div>
                                </div>

                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Clinical Note
                                    </div>
                                    <div className="mt-1 text-base font-bold text-emerald-700">
                                        {isEncounterLocked ? 'Finalized / Locked' : 'Draft / Editing'}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400">
                                        v{clinical_note.version} · {clinical_note.amendments.length} amendments
                                    </div>
                                </div>
                            </div>

                            {/* SOAP Notes Component (S1-09.1 & S1-09.2 Quick Tags) */}
                            <SoapNotesEditor
                                visitId={currentVisit.id}
                                initialNote={clinical_note}
                                isLocked={isEncounterLocked}
                            />

                            {/* Clinical File Attachments & Photos (S1-09.2, Manual pp. 80–88) */}
                            <VisitAttachments
                                visitId={currentVisit.id}
                                isLocked={isEncounterLocked}
                                initialAttachments={attachments || []}
                            />

                            {/* Clinical Chart Mode Toggle: Odontogram vs Digital Index Card vs Split */}
                            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                        Clinical View:
                                    </span>
                                    <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200" role="group" aria-label="Clinical view mode">
                                        <button
                                            type="button"
                                            data-testid="view-mode-split"
                                            onClick={() => setWorkspaceViewMode('both')}
                                            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${
                                                workspaceViewMode === 'both'
                                                    ? 'bg-white text-[#122a50] shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                            }`}
                                        >
                                            <i className="bi bi-columns-gap" />
                                            <span>Split View (Both)</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="view-mode-odontogram"
                                            onClick={() => setWorkspaceViewMode('odontogram')}
                                            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${
                                                workspaceViewMode === 'odontogram'
                                                    ? 'bg-white text-[#122a50] shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                            }`}
                                        >
                                            <i className="bi bi-grid-3x3" />
                                            <span>Graphical Odontogram</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="view-mode-index-card"
                                            onClick={() => setWorkspaceViewMode('index_card')}
                                            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${
                                                workspaceViewMode === 'index_card'
                                                    ? 'bg-white text-[#122a50] shadow-xs'
                                                    : 'text-slate-600 hover:text-slate-900'
                                            }`}
                                        >
                                            <i className="bi bi-card-checklist" />
                                            <span>Legacy Digital Index Card</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="text-xs text-slate-500 flex items-center gap-2">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                        <span className="font-semibold text-slate-700">FDI 2-Digit & Universal Charting Active</span>
                                    </span>
                                </div>
                            </div>

                            {/* 32-Tooth Interactive Odontogram Chart (S1-10.1, Manual pp. 68–79) */}
                            {workspaceViewMode !== 'index_card' && (
                                <OdontogramChart
                                    visitId={currentVisit.id}
                                    initialOdontogram={encounter.odontogram}
                                    isLocked={isEncounterLocked}
                                    onAddRowForSelected={(teethStr) => {
                                        ledgerRef.current?.addRowWithTooth(teethStr);
                                    }}
                                />
                            )}

                            {/* Treatment Ledger & Digital Index Card (S1-09.3, Manual pp. 70–77) */}
                            {workspaceViewMode !== 'odontogram' && (
                                <TreatmentLedger
                                    ref={ledgerRef}
                                    visitId={currentVisit.id}
                                    patientName={patient.name}
                                    isLocked={isEncounterLocked}
                                    initialRows={ledger?.rows || []}
                                    initialVisitTotals={ledger?.visit_totals || { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 }}
                                    initialPatientHistory={ledger?.patient_history || []}
                                    initialBalanceSummary={ledger?.patient_balance_summary}
                                    currentDoctor={{ id: treating_doctor.id, name: treating_doctor.name }}
                                    onBalanceUpdated={(summary) => setCurrentBalance(summary)}
                                    onLedgerUpdated={(rows, totals) => {
                                        setLatestLedgerRows(rows);
                                        setLatestVisitTotals(totals);
                                    }}
                                    viewMode={workspaceViewMode === 'index_card' ? 'index_card' : 'split'}
                                />
                            )}
                        </div>
                    )}

                    {/* TAB 2: Overview */}
                    {activeTab === 'overview' && (
                        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                Patient Demographic & Contact Details
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <div>
                                    <span className="font-semibold text-slate-500 block">Full Name:</span>
                                    <span className="text-slate-900 font-medium">{patient.name}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Chart Number:</span>
                                    <span className="text-slate-900 font-mono">#{patient.chart_number || 'N/A'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Date of Birth:</span>
                                    <span className="text-slate-900">{patient.date_of_birth || 'Not recorded'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Gender:</span>
                                    <span className="text-slate-900 capitalize">{patient.gender || 'Not specified'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Contact Phone:</span>
                                    <span className="text-slate-900 font-mono">{patient.contact_number || 'None'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Emergency Contact:</span>
                                    <span className="text-slate-900">{patient.emergency_contact || 'None'}</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: Timeline & History */}
                    {activeTab === 'timeline' && (
                        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                Encounter Session Timeline
                            </h3>
                            <div className="text-xs text-slate-600 space-y-2">
                                <p>• Encounter initialized at: <strong>{visit.started_at ? new Date(visit.started_at).toLocaleString() : 'N/A'}</strong></p>
                                <p>• Chief Complaint: <em>{visit.chief_complaint || 'None recorded at check-in'}</em></p>
                                <p>• Primary Attending Doctor: <strong>{treating_doctor.name}</strong></p>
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
                                    <div className="mt-1 text-xl font-bold font-mono text-slate-900">
                                        ₱{(currentBalance?.lifetime_net || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                    <span className="text-[11px] text-slate-400">Total net clinical fees</span>
                                </div>

                                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Lifetime Paid
                                    </span>
                                    <div className="mt-1 text-xl font-bold font-mono text-emerald-700">
                                        ₱{(currentBalance?.lifetime_paid || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                    <span className="text-[11px] text-slate-400">Recorded payments received</span>
                                </div>

                                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Outstanding Balance
                                    </span>
                                    <div className={`mt-1 text-xl font-bold font-mono ${(currentBalance?.running_balance || 0) > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                        ₱{(currentBalance?.running_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                    <span className="text-[11px] text-slate-400">Current account balance</span>
                                </div>
                            </div>

                            {/* Treatment Ledger Mirror in Billing Tab */}
                            <TreatmentLedger
                                visitId={currentVisit.id}
                                patientName={patient.name}
                                isLocked={isEncounterLocked}
                                initialRows={ledger?.rows || []}
                                initialVisitTotals={ledger?.visit_totals || { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 }}
                                initialPatientHistory={ledger?.patient_history || []}
                                initialBalanceSummary={currentBalance}
                                currentDoctor={{ id: treating_doctor.id, name: treating_doctor.name }}
                                onBalanceUpdated={(summary) => setCurrentBalance(summary)}
                                onLedgerUpdated={(rows, totals) => {
                                    setLatestLedgerRows(rows);
                                    setLatestVisitTotals(totals);
                                }}
                            />
                        </div>
                    )}

                    {/* TAB 5: Clinic Packages & Installments (Manual pp. 105–119) */}
                    {activeTab === 'packages' && (
                        <PatientPackageTab
                            patientId={patient.id}
                            patientName={patient.name}
                            visitId={currentVisit.id}
                            isReadOnly={isReadOnly}
                            onPaymentRecorded={() => {
                                // Balance updated on patient package
                            }}
                        />
                    )}
                </main>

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
                    receipt={completedReceipt}
                    followUpInfo={followUpInfo}
                />
            </div>
        </AppShellLayout>
    );
}
