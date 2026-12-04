import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { usePage } from '@inertiajs/react';
import { TreatmentLedger, type TreatmentLedgerRow, type TreatmentLedgerHandle } from '@/Components/Clinical/TreatmentLedger';
import { OverviewFinancialSummaryCards } from '@/Components/Clinical/OverviewFinancialSummaryCards';
import type { VisitReceiptModalProps } from '@/Components/Clinical/VisitReceiptModal';
import { NotesAndDocsPanel, type NotesAndDocsHandle } from '@/Components/Clinical/NotesAndDocsPanel';
import { extractAxiosError } from '@/lib/httpErrors';
import type { PatientProfileRecord, SharedInertiaProps } from '@/types/inertia';

export interface LedgerTabProps {
    patient: PatientProfileRecord & {
        raw_ledger_rows?: TreatmentLedgerRow[];
    };
    isReadOnly?: boolean;
    onRefreshPatient?: () => void;
    ledgerRef?: React.Ref<TreatmentLedgerHandle>;
    notesDocsRef?: React.Ref<NotesAndDocsHandle>;
    onOpenHistory?: () => void;
    onPaymentReceipt?: (receipt: VisitReceiptModalProps['receipt']) => void;
}

export const LedgerTab: React.FC<LedgerTabProps> = ({
    patient,
    isReadOnly = false,
    onRefreshPatient,
    ledgerRef,
    notesDocsRef,
    onOpenHistory,
    onPaymentReceipt,
}) => {
    const page = usePage<SharedInertiaProps>();
    const authUser = page.props.auth?.user;
    const canProcessPayment = (page.props.capabilities?.['billing.process_payment'] ?? true) !== false;
    const [activityDate, setActivityDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
    const [isStartingActivity, setIsStartingActivity] = useState(false);
    const [activityError, setActivityError] = useState<string | null>(null);

    const handleStartStandaloneActivity = async () => {
        if (isReadOnly || isStartingActivity) return;
        setIsStartingActivity(true);
        setActivityError(null);
        try {
            await axios.post(`/app/patients/${patient.id}/clinical-activities`, {
                activity_date: activityDate,
                chief_complaint: 'Standalone clinical activity',
            });
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActivityError(extractAxiosError(err, 'Unable to start standalone clinical activity.'));
        } finally {
            setIsStartingActivity(false);
        }
    };
    // Prepare canonical ledger rows
    const allRows: TreatmentLedgerRow[] = useMemo(() => {
        if (patient.raw_ledger_rows && patient.raw_ledger_rows.length > 0) {
            return patient.raw_ledger_rows;
        }

        if (patient.index_card && patient.index_card.length > 0) {
            return patient.index_card.map((ic) => ({
                id: ic.id,
                visit_id: ic.visit_id ?? undefined,
                ledger_date: ic.ledger_date,
                tooth_number: ic.tooth_number === '—' ? null : ic.tooth_number,
                finding: ic.finding,
                fee: ic.fee,
                discount_amount: ic.discount_amount,
                net_fee: ic.net_fee,
                paid_amount: ic.paid_amount,
                balance: ic.balance,
                doctor_name: ic.doctor_name,
                status: (ic.status as TreatmentLedgerRow['status']) || 'pending',
                source: 'v2_cloud',
            }));
        }

        return [];
    }, [patient.raw_ledger_rows, patient.index_card]);

    // Canonical totals from backend (excluding cancelled & unperformed plan statuses in fallback math)
    const billableRows = allRows.filter((r) => {
        const st = String(r.status || '').toLowerCase().trim();
        return st !== 'cancelled' && st !== 'planned' && st !== 'scheduled' && st !== 'archived';
    });
    const totals = patient.index_card_totals || {
        fee: billableRows.reduce((sum, r) => sum + (Number(r.fee) || 0), 0),
        discount: billableRows.reduce((sum, r) => sum + (Number(r.discount_amount) || 0), 0),
        net: billableRows.reduce((sum, r) => sum + (Number(r.net_fee ?? (Number(r.fee) - Number(r.discount_amount))) || 0), 0),
        paid: allRows.reduce((sum, r) => sum + (Number(r.paid_amount) || 0), 0),
        balance: billableRows.reduce((sum, r) => sum + (Number(r.balance) || 0), 0),
    };

    const invoiceBilledTotal = patient.billing_totals?.total ?? 0;
    const overviewNetBilled = invoiceBilledTotal > 0 ? Math.max(totals.net ?? 0, invoiceBilledTotal) : (totals.net ?? 0);
    const overviewTotalPaid = patient.billing_totals?.paid ?? totals.paid ?? 0;
    const overviewClinicalBalance = patient.treatment_balance_due ?? totals.balance ?? 0;
    const overviewPackageBalance = patient.package_remaining_balance ?? (patient.active_package?.remaining_balance ?? 0);
    const overviewTotalOutstanding = patient.total_outstanding ?? (overviewClinicalBalance + overviewPackageBalance);
    const isLedgerDue = overviewClinicalBalance > 0;
    const isSubscriptionDue = overviewPackageBalance > 0;
    const overviewBalanceTypeLabel = patient.balance_breakdown_label ?? (
        isLedgerDue && isSubscriptionDue
            ? 'Ledger & Subscription'
            : isLedgerDue
                ? 'Ledger Only'
                : isSubscriptionDue
                    ? 'Subscription Only'
                    : 'No Balance Due'
    );

    return (
        <div className="space-y-6" data-testid="profile-clinical-tab">
            {/* Standalone Clinical Activity Launcher (no appointment or queue ticket required) */}
            {!patient.active_visit_id && !isReadOnly && (
                <div className="p-4 rounded-2xl bg-cyan-50/70 border border-cyan-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 overflow-hidden" data-testid="pr-standalone-activity-banner">
                    <div className="min-w-0 text-xs text-cyan-950">
                        <div className="font-bold">No active appointment or queue encounter</div>
                        <div className="text-[11px] text-cyan-800 mt-0.5 leading-relaxed">
                            Start a dated standalone clinical activity to add treatment ledger entries without creating an appointment or queue ticket, or add standalone notes &amp; files below.
                        </div>
                        {activityError && (
                            <div className="mt-1 text-rose-700 font-semibold">{activityError}</div>
                        )}
                    </div>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto shrink-0">
                        <input
                            type="date"
                            aria-label="Standalone activity date"
                            value={activityDate}
                            onChange={(e) => setActivityDate(e.target.value)}
                            data-testid="pr-standalone-activity-date"
                            className="w-full sm:w-auto max-w-full min-w-0 rounded-xl border border-cyan-300 bg-white px-3 py-2 text-xs text-slate-800"
                        />
                        <button
                            type="button"
                            disabled={isStartingActivity}
                            onClick={handleStartStandaloneActivity}
                            data-testid="btn-pr-start-standalone-activity"
                            className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[#122a50] hover:bg-[#1e3a8a] text-white font-bold text-xs shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap text-center"
                        >
                            {isStartingActivity ? 'Starting...' : '+ New Standalone Activity'}
                        </button>
                    </div>
                </div>
            )}

            {/* Canonical Overview Financial Summary Cards */}
            <OverviewFinancialSummaryCards
                netBilled={overviewNetBilled}
                totalPaid={overviewTotalPaid}
                clinicalBalance={overviewClinicalBalance}
                packageBalance={overviewPackageBalance}
                totalOutstanding={overviewTotalOutstanding}
                balanceTypeLabel={overviewBalanceTypeLabel}
                containerId="prSummaryStrip"
                containerTestId="pr-summary-strip"
                totalFeesTestId="pr-total-fees"
            />

            {/* Shared Canonical Treatment Ledger & Digital Index Card (DCC Source of Truth) */}
            <TreatmentLedger
                ref={ledgerRef}
                context="patient_record"
                patientId={patient.id}
                visitId={patient.active_visit_id ?? 0}
                patientName={patient.full_name_formatted}
                patientReference={patient.chart_number}
                clinicName={page.props.tenant?.name}
                isLocked={!patient.active_visit_id}
                isReadOnly={isReadOnly}
                canProcessPayment={canProcessPayment}
                initialRows={patient.active_visit_id ? allRows.filter((r) => r.visit_id === patient.active_visit_id) : []}
                initialPatientHistory={allRows}
                initialVisitTotals={totals}
                initialEditLogs={patient.ledger_edit_logs ?? patient.edit_logs ?? []}
                viewMode="index_card"
                activePackage={patient.active_package}
                onPaymentReceipt={(receipt) => {
                    onPaymentReceipt?.(receipt);
                    onRefreshPatient?.();
                }}
                currentDoctor={
                    authUser
                        ? { id: authUser.id, name: authUser.name }
                        : patient.assigned_doctor
                            ? { id: patient.assigned_doctor.id, name: patient.assigned_doctor.name }
                            : { id: 0, name: 'Clinic Dentist' }
                }
            />

            {/* Photos & Clinical Attachments + Clinical SOAP & Consultation Notes */}
            <section id="cwNotesAndDocsSection" aria-label="Clinical Notes and Documents" className="pt-2 border-t border-slate-200">
                <NotesAndDocsPanel
                    ref={notesDocsRef}
                    context="patient_record"
                    patientId={patient.id}
                    patientName={patient.full_name_formatted}
                    visitId={patient.active_visit_id ?? null}
                    initialNotes={patient.latest_clinical_note}
                    initialAttachments={
                        patient.documents?.map((d) => ({
                            id: d.id,
                            attachment_type: d.attachment_type,
                            caption: d.caption || undefined,
                            description: d.description || null,
                            file_name: d.file_name,
                            file_size: d.file_size,
                            mime_type: d.mime_type,
                            view_url: d.view_url,
                            uploaded_at: d.uploaded_at || undefined,
                            uploader_name: d.uploader_name,
                        })) || []
                    }
                    historyEncounters={patient.encounters || []}
                    historyDocuments={patient.documents || []}
                    isReadOnly={isReadOnly}
                    onOpenHistory={onOpenHistory}
                    onNotesSaved={() => {
                        onRefreshPatient?.();
                    }}
                    onAttachmentsChanged={() => {
                        onRefreshPatient?.();
                    }}
                />
            </section>
        </div>
    );
};
