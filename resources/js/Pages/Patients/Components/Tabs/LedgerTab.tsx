import React, { useMemo } from 'react';
import { TreatmentLedger, type TreatmentLedgerRow, type TreatmentLedgerHandle } from '@/Components/Clinical/TreatmentLedger';
import { NotesAndDocsPanel, type NotesAndDocsHandle } from '@/Components/Clinical/NotesAndDocsPanel';
import type { PatientProfileRecord } from '@/types/inertia';

export interface LedgerTabProps {
    patient: PatientProfileRecord & {
        raw_ledger_rows?: TreatmentLedgerRow[];
    };
    isReadOnly?: boolean;
    onRefreshPatient?: () => void;
    ledgerRef?: React.Ref<TreatmentLedgerHandle>;
    notesDocsRef?: React.Ref<NotesAndDocsHandle>;
    onOpenHistory?: () => void;
}

export const LedgerTab: React.FC<LedgerTabProps> = ({
    patient,
    isReadOnly = false,
    onRefreshPatient,
    ledgerRef,
    notesDocsRef,
    onOpenHistory,
}) => {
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
                status: ic.balance <= 0.001 ? 'completed' : ic.paid_amount > 0 ? 'partial' : 'pending',
                source: 'v2_cloud',
            }));
        }

        return [];
    }, [patient.raw_ledger_rows, patient.index_card]);

    // Canonical totals from backend
    const totals = patient.index_card_totals || {
        fee: allRows.reduce((sum, r) => sum + (Number(r.fee) || 0), 0),
        discount: allRows.reduce((sum, r) => sum + (Number(r.discount_amount) || 0), 0),
        net: allRows.reduce((sum, r) => sum + (Number(r.net_fee ?? (Number(r.fee) - Number(r.discount_amount))) || 0), 0),
        paid: allRows.reduce((sum, r) => sum + (Number(r.paid_amount) || 0), 0),
        balance: allRows.reduce((sum, r) => sum + (Number(r.balance) || 0), 0),
    };

    return (
        <div className="space-y-6" data-testid="profile-clinical-tab">
            {/* Odontogram Summary Badges (if present) */}
            {patient.odontogram_summary && patient.odontogram_summary.length > 0 && (
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-0 flex items-center gap-1.5">
                            <i className="bi bi-diagram-3-fill text-[#2897b3]" />
                            <span>Active Odontogram Findings ({patient.odontogram_summary.length})</span>
                        </h4>
                        <span className="text-[11px] text-slate-400">FDI Notation</span>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                        {patient.odontogram_summary.map((t) => (
                            <span
                                key={t.id}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border border-cyan-200 bg-cyan-50/80 text-cyan-950 text-xs font-semibold shadow-2xs"
                            >
                                <strong className="font-mono text-cyan-900">#{t.tooth_number}</strong>
                                <span className="text-cyan-700">({t.surface})</span>:
                                <span>{t.condition}</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Shared Canonical Treatment Ledger & Digital Index Card (DCC Source of Truth) */}
            <TreatmentLedger
                ref={ledgerRef}
                context="patient_record"
                patientId={patient.id}
                visitId={patient.latest_visit_id ?? 0}
                patientName={patient.full_name_formatted}
                patientReference={patient.chart_number}
                isLocked={false}
                isReadOnly={isReadOnly}
                initialRows={allRows}
                initialVisitTotals={totals}
                viewMode="index_card"
                activePackage={patient.active_package}
                currentDoctor={
                    patient.assigned_doctor
                        ? { id: patient.assigned_doctor.id, name: patient.assigned_doctor.name }
                        : { id: 0, name: 'Clinic Dentist' }
                }
                onLedgerUpdated={() => {
                    onRefreshPatient?.();
                }}
            />

            {/* Photos & Clinical Attachments + Clinical SOAP & Consultation Notes */}
            <section id="cwNotesAndDocsSection" aria-label="Clinical Notes and Documents" className="pt-2 border-t border-slate-200">
                <NotesAndDocsPanel
                    ref={notesDocsRef}
                    context="patient_record"
                    patientId={patient.id}
                    patientName={patient.full_name_formatted}
                    visitId={patient.latest_visit_id ?? null}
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
