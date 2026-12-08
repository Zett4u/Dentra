import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { TreatmentLedgerRow, LedgerTotals } from './TreatmentLedger';
import { CreateAppointmentModal, type DentistOption } from '@/Pages/Appointments/CreateAppointmentModal';
import type { CalendarEventProps } from '@/Pages/Appointments/Components/AppointmentEvent';

interface BookedFollowUpSummary {
    id: number;
    appointment_day: string;
    time_label?: string;
    scheduling_type?: string;
    dentist_user_id?: number;
    dentist_name?: string;
    purpose?: string | null;
    status?: string;
    revision?: number;
    notes?: string | null;
}

export interface CompleteVisitModalProps {
    isOpen: boolean;
    onClose: () => void;
    visitId: number;
    patient: {
        id: number;
        name: string;
        chart_number: string | null;
    };
    currentDoctor: {
        id: number;
        name: string;
    };
    branchDentists?: DentistOption[];
    branchName?: string;
    ledgerRows: TreatmentLedgerRow[];
    patientLedgerRows?: TreatmentLedgerRow[];
    visitTotals: LedgerTotals;
    showFollowUpDecision?: boolean;
    canSignClinical?: boolean;
    activePackage?: {
        id?: number;
        package_name?: string;
        name?: string;
        remaining_balance?: number;
        contract_amount?: number;
        [key: string]: any;
    } | null;
    onCompleteSuccess: (result: {
        success: boolean;
        show_receipt: boolean;
        payment_status: string;
        receipt: any;
        follow_up_appointment: any;
        message: string;
    }) => void;
}

export const CompleteVisitModal: React.FC<CompleteVisitModalProps> = ({
    isOpen,
    onClose,
    visitId,
    patient,
    currentDoctor,
    branchDentists,
    branchName,
    ledgerRows,
    patientLedgerRows,
    visitTotals,
    showFollowUpDecision = true,
    canSignClinical = true,
    activePackage,
    onCompleteSuccess,
}) => {
    const packageBalance = Number(activePackage?.remaining_balance) || 0;
    const hasActivePackage = Boolean(activePackage && (packageBalance > 0 || activePackage.id));

    const [followUpDecision, setFollowUpDecision] = useState<'none' | 'scheduled' | 'recall'>('none');
    const [followUpNotes, setFollowUpNotes] = useState<string>('');
    const [clinicalSummary, setClinicalSummary] = useState<string>('');
    const [bookedFollowUp, setBookedFollowUp] = useState<BookedFollowUpSummary | null>(null);
    const [isCalendarBookingOpen, setIsCalendarBookingOpen] = useState<boolean>(false);

    const [recordPaymentNow, setRecordPaymentNow] = useState<boolean>(false);
    const [paymentAmount, setPaymentAmount] = useState<string>('');
    const [targetLedgerId, setTargetLedgerId] = useState<number | ''>('');

    const [recordPackagePayment, setRecordPackagePayment] = useState<boolean>(false);
    const [packagePaymentAmount, setPackagePaymentAmount] = useState<string>('');

    const [paymentMethod, setPaymentMethod] = useState<'cash' | 'gcash' | 'card' | 'bank_transfer' | 'other'>('cash');
    const [referenceNumber, setReferenceNumber] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setErrorMessage(null);
        setIsCalendarBookingOpen(false);
        setBookedFollowUp(null);
        setFollowUpDecision('none');
        setFollowUpNotes('');
        // FINANCIAL INTEGRITY INVARIANT: Never pre-check or pre-populate payments on modal open.
        // Clinicians must explicitly opt-in to collect a treatment or package installment payment.
        setRecordPaymentNow(false);
        setPaymentAmount('');
        setTargetLedgerId('');
        setRecordPackagePayment(false);
        setPackagePaymentAmount('');
    }, [isOpen, visitTotals.balance, hasActivePackage, packageBalance]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isSubmitting && !isCalendarBookingOpen) {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, isSubmitting, isCalendarBookingOpen, onClose]);

    if (!isOpen) return null;

    const defaultNextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] || '';
    const defaultSixMonths = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] || '';

    const resolvedDentists: DentistOption[] =
        branchDentists && branchDentists.length > 0
            ? branchDentists
            : currentDoctor.id > 0
                ? [{ id: currentDoctor.id, name: currentDoctor.name, specialization: 'General Clinical Dentistry', license_number: '' }]
                : [];

    const handleDecisionChange = (decision: 'none' | 'scheduled' | 'recall') => {
        setFollowUpDecision(decision);
        setErrorMessage(null);
        if ((decision === 'scheduled' || decision === 'recall') && !bookedFollowUp) {
            setIsCalendarBookingOpen(true);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        setErrorMessage(null);

        if (showFollowUpDecision && followUpDecision === 'scheduled' && !bookedFollowUp?.id) {
            setErrorMessage('Please schedule the follow-up appointment using the Calendar booking dialog.');
            setIsCalendarBookingOpen(true);
            return;
        }

        setIsSubmitting(true);

        try {
            const effectiveFollowUpDecision = showFollowUpDecision ? followUpDecision : 'none';
            const payload: Record<string, unknown> = {
                follow_up_decision: effectiveFollowUpDecision,
                linked_appointment_id:
                    effectiveFollowUpDecision !== 'none' && bookedFollowUp?.id
                        ? bookedFollowUp.id
                        : null,
                follow_up_date:
                    effectiveFollowUpDecision === 'recall'
                        ? (bookedFollowUp?.appointment_day || defaultSixMonths)
                        : (bookedFollowUp?.appointment_day || null),
                follow_up_notes: followUpNotes.trim() || bookedFollowUp?.purpose || null,
                clinical_summary: clinicalSummary.trim() || null,
                follow_up_dentist_id: bookedFollowUp?.dentist_user_id || currentDoctor.id,
            };

            const treatAmt = recordPaymentNow ? parseFloat(paymentAmount) || 0 : 0;
            const pkgAmt = recordPackagePayment ? parseFloat(packagePaymentAmount) || 0 : 0;
            let crossVisitReceipt: any = null;
            let currentVisitTreatCents = Math.max(0, Math.round(treatAmt * 100));

            // If collecting payment for unpaid procedures across visits (e.g. Patient Records Finalize),
            // apply portions belonging to prior visits via /app/clinical/encounters/{vId}/ledger first.
            if (recordPaymentNow && currentVisitTreatCents > 0) {
                const unpaidRows = ledgerRows.filter((r) => {
                    if (String(r.status || '').toLowerCase() === 'cancelled') return false;
                    const net = Math.max(0, (Number(r.fee) || 0) - (Number(r.discount_amount) || 0));
                    return Math.max(0, net - (Number(r.paid_amount) || 0)) > 0.001;
                });
                const hasCrossVisitUnpaid = unpaidRows.some((r) => r.visit_id && Number(r.visit_id) !== Number(visitId));

                if (hasCrossVisitUnpaid) {
                    const orderedRows = targetLedgerId
                        ? [...unpaidRows].sort((a, b) => ((Number(a.id) === Number(targetLedgerId) ? 0 : 1) - (Number(b.id) === Number(targetLedgerId) ? 0 : 1)))
                        : unpaidRows;
                    let remCents = currentVisitTreatCents;
                    const crossVisitRowAllocCents: Record<number, number> = {};
                    let visitIdAllocCents = 0;

                    for (const r of orderedRows) {
                        if (remCents <= 0) break;
                        const netC = Math.max(0, Math.round(((Number(r.fee) || 0) - (Number(r.discount_amount) || 0)) * 100));
                        const paidC = Math.max(0, Math.round((Number(r.paid_amount) || 0) * 100));
                        const dueC = Math.max(0, netC - paidC);
                        const applyC = Math.min(dueC, remCents);
                        if (applyC <= 0) continue;
                        remCents -= applyC;
                        const rowVisitId = r.visit_id ? Number(r.visit_id) : Number(visitId);
                        if (rowVisitId !== Number(visitId) && r.id) {
                            crossVisitRowAllocCents[Number(r.id)] = (crossVisitRowAllocCents[Number(r.id)] || 0) + applyC;
                        } else {
                            visitIdAllocCents += applyC;
                        }
                    }

                    currentVisitTreatCents = visitIdAllocCents;
                    const poolRows = (patientLedgerRows && patientLedgerRows.length > 0) ? patientLedgerRows : ledgerRows;
                    const targetOtherVisits = Array.from(
                        new Set(
                            orderedRows
                                .filter((r) => r.id && crossVisitRowAllocCents[Number(r.id)] && r.visit_id && Number(r.visit_id) !== Number(visitId))
                                .map((r) => Number(r.visit_id))
                        )
                    );

                    for (const otherVisitId of targetOtherVisits) {
                        const visitRowsPayload = poolRows
                            .filter((r) => Number(r.visit_id) === otherVisitId && r.id !== undefined)
                            .map((r) => {
                                const addCents = r.id ? (crossVisitRowAllocCents[Number(r.id)] || 0) : 0;
                                const rFee = Number(r.fee) || 0;
                                const rDisc = Math.min(rFee, Math.max(0, Number(r.discount_amount) || 0));
                                const rNet = Math.max(0, rFee - rDisc);
                                const nextPaid = Math.round(((Number(r.paid_amount) || 0) * 100) + addCents) / 100;
                                const nextBalCents = Math.max(0, Math.round((rNet - nextPaid) * 100));
                                const nextStatus = String(r.status || '').toLowerCase() === 'cancelled'
                                    ? 'cancelled'
                                    : (rNet > 0 && nextBalCents === 0
                                        ? (r.status === 'locked' ? 'locked' : 'completed')
                                        : (nextPaid > 0 && nextBalCents > 0 ? 'partial' : r.status));
                                return {
                                    id: r.id,
                                    ledger_date: r.ledger_date,
                                    tdy: Boolean(r.tdy),
                                    tooth_number: r.tooth_number || null,
                                    finding: r.finding,
                                    remarks: r.remarks || null,
                                    status: nextStatus,
                                    fee: rFee,
                                    discount_amount: rDisc,
                                    paid_amount: nextPaid,
                                    doctor_id: r.doctor_id || currentDoctor.id,
                                };
                            });

                        if (visitRowsPayload.length > 0) {
                            const payRes = await axios.post(`/app/clinical/encounters/${otherVisitId}/ledger`, {
                                edit_reason: clinicalSummary.trim() || 'Patient record finalize payment allocation',
                                payment_method: paymentMethod,
                                idempotency_key: `finalize-${visitId}-to-${otherVisitId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                rows: visitRowsPayload,
                            });
                            if (!payRes.data?.success) {
                                setErrorMessage(payRes.data?.message || 'Failed to record payment on prior procedure balance.');
                                setIsSubmitting(false);
                                return;
                            }
                            if (payRes.data?.receipt) {
                                crossVisitReceipt = payRes.data.receipt;
                            }
                        }
                    }
                }
            }

            const finalVisitTreatAmt = Math.round(currentVisitTreatCents) / 100;
            if (recordPaymentNow && finalVisitTreatAmt > 0) {
                payload.collect_payment_now = true;
                payload.payment_amount = finalVisitTreatAmt;
                if (targetLedgerId) {
                    payload.target_ledger_id = Number(targetLedgerId);
                }
            }
            if (recordPackagePayment && pkgAmt > 0 && activePackage?.id) {
                payload.collect_package_payment_now = true;
                payload.package_payment_amount = pkgAmt;
                payload.patient_package_id = activePackage.id;
            }
            if ((recordPaymentNow && finalVisitTreatAmt > 0) || (recordPackagePayment && pkgAmt > 0)) {
                payload.payment_method = paymentMethod;
                payload.reference_number = referenceNumber.trim() || null;
                payload.idempotency_key = `complete-${visitId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            }

            const response = await axios.post(`/app/clinical/encounters/${visitId}/complete`, payload);

            if (response.data && response.data.success) {
                const mergedResult = {
                    ...response.data,
                    receipt: response.data.receipt || crossVisitReceipt || null,
                    show_receipt: Boolean(response.data.show_receipt && response.data.receipt) || Boolean(crossVisitReceipt),
                };
                onCompleteSuccess(mergedResult);
            } else {
                setErrorMessage(response.data?.message || 'Failed to complete visit.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error completing clinical visit.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div
            id="cwCompleteVisitModal"
            className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cwCompleteVisitTitle"
        >
            <div
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
                aria-hidden="true"
                onClick={isSubmitting ? undefined : onClose}
            />
            <div className="relative z-10 w-full max-w-xl sm:max-w-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col my-0 sm:my-auto rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 bg-white text-slate-900 shadow-2xl focus:outline-none overflow-hidden animate-in fade-in duration-200">
                {/* Mobile top handle pill */}
                <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
                    <div className="h-1.5 w-12 rounded-full bg-slate-300" />
                </div>

                {/* Header */}
                <div className="sticky top-0 z-10 bg-white shrink-0 px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                </svg>
                            </span>
                            <h2 id="cwCompleteVisitTitle" className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                                Complete Visit & Discharge Patient
                            </h2>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                            Finalize encounter #{visitId} for <strong className="text-slate-800">{patient.name}</strong> {patient.chart_number ? `(#${patient.chart_number})` : ''}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSubmitting}
                        className="text-slate-400 hover:text-slate-600 text-lg leading-none p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                        aria-label="Close"
                    >
                        &times;
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
                    <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
                    {errorMessage && (
                        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
                            <svg className="w-4 h-4 shrink-0 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    {/* 1. Session Financial & Ledger Summary */}
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                Today's Treatment & Accounting Review
                            </span>
                            <span className="text-[11px] font-medium text-slate-500">
                                {ledgerRows.length} {ledgerRows.length === 1 ? 'Procedure' : 'Procedures'} Recorded
                            </span>
                        </div>

                        {ledgerRows.length > 0 ? (
                            <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                                {ledgerRows.map((row, idx) => (
                                    <div key={row.id || idx} className="flex items-center justify-between text-xs py-1 px-2.5 rounded-lg bg-white border border-slate-100">
                                        <div className="flex items-center gap-1.5 truncate">
                                            {row.tooth_number && (
                                                <span className="px-1.5 py-0.2 rounded font-mono text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/60">
                                                    T#{row.tooth_number}
                                                </span>
                                            )}
                                            <span className="font-medium text-slate-800 truncate">{row.finding || 'Procedure'}</span>
                                        </div>
                                        <div className="flex items-center gap-2 font-sans tabular-nums shrink-0 text-slate-600">
                                            <span>
                                                ₱{Math.max(0, (Number(row.fee) || 0) - (Number(row.discount_amount) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            {row.paid_amount > 0 && (
                                                <span className="text-emerald-700 font-semibold text-[11px]">(Paid: ₱{row.paid_amount.toFixed(2)})</span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-400 italic py-0.5">
                                No specific billable treatment rows were added during this encounter.
                            </p>
                        )}

                        {/* Financial Totals Strip */}
                        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 pt-1 border-t border-slate-200/60 text-xs">
                            <div className="bg-white p-2 sm:p-2.5 rounded-lg border border-slate-100">
                                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Total Net Fee</span>
                                <span className="text-xs sm:text-sm font-bold font-mono text-slate-900 block truncate">
                                    ₱{visitTotals.net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-white p-2 sm:p-2.5 rounded-lg border border-slate-100">
                                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Paid Today</span>
                                <span className="text-xs sm:text-sm font-bold font-mono text-emerald-700 block truncate">
                                    ₱{visitTotals.paid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-white p-2 sm:p-2.5 rounded-lg border border-slate-100">
                                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Session Balance</span>
                                <span className={`text-xs sm:text-sm font-bold font-mono block truncate ${visitTotals.balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                                    ₱{visitTotals.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>

                        {/* Balance Notice */}
                        {visitTotals.balance > 0 ? (
                            <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200/60 text-[11px] text-amber-800 flex items-start gap-2">
                                <svg className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <span>
                                    <strong>Outstanding Balance Notice:</strong> Session has an unpaid balance of <strong>₱{visitTotals.balance.toFixed(2)}</strong>. This balance will remain posted on the patient's record.
                                </span>
                            </div>
                        ) : visitTotals.paid > 0 ? (
                            <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-200/60 text-[11px] text-emerald-800 flex items-start gap-2">
                                <svg className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span>
                                    <strong>Settled in Full:</strong> Payment of <strong>₱{visitTotals.paid.toFixed(2)}</strong> covers all session charges. Official receipt will be generated.
                                </span>
                            </div>
                        ) : null}

                        {/* Checkout & Payment Section */}
                        {(visitTotals.balance > 0 || hasActivePackage) && (
                            <div className="pt-2.5 border-t border-slate-200/60 space-y-2.5">
                                {/* Option A: Today's Treatment Payment */}
                                {visitTotals.balance > 0 && (
                                    <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2.5 shadow-2xs">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
                                            <label className="flex items-center gap-2 cursor-pointer select-none">
                                                <input
                                                    type="checkbox"
                                                    checked={recordPaymentNow}
                                                    onChange={(e) => {
                                                        const checked = e.target.checked;
                                                        setRecordPaymentNow(checked);
                                                        if (!checked) {
                                                            setPaymentAmount('');
                                                        }
                                                    }}
                                                    className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                                                />
                                                <span className="text-xs font-semibold text-slate-800">
                                                    Collect Treatment Fee Payment
                                                </span>
                                            </label>
                                            <span className="text-xs font-mono font-medium text-slate-600 pl-6 sm:pl-0">
                                                Balance: ₱{visitTotals.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </div>

                                        {recordPaymentNow && (() => {
                                            const unpaidRows = ledgerRows.filter((r) => {
                                                if (String(r.status || '').toLowerCase() === 'cancelled') return false;
                                                const net = Math.max(0, (Number(r.fee) || 0) - (Number(r.discount_amount) || 0));
                                                return Math.max(0, net - (Number(r.paid_amount) || 0)) > 0.001;
                                            });
                                            const payCents = Math.max(0, Math.round((parseFloat(paymentAmount) || 0) * 100));
                                            const orderedForPreview = targetLedgerId
                                                ? [...unpaidRows].sort((a, b) => ((Number(a.id) === Number(targetLedgerId) ? 0 : 1) - (Number(b.id) === Number(targetLedgerId) ? 0 : 1)))
                                                : unpaidRows;
                                            let remCents = payCents;
                                            const allocationPreview = orderedForPreview.map((r) => {
                                                const netC = Math.max(0, Math.round(((Number(r.fee) || 0) - (Number(r.discount_amount) || 0)) * 100));
                                                const paidC = Math.max(0, Math.round((Number(r.paid_amount) || 0) * 100));
                                                const dueC = Math.max(0, netC - paidC);
                                                const applyC = Math.min(dueC, remCents);
                                                remCents = Math.max(0, remCents - applyC);
                                                const afterBalC = Math.max(0, dueC - applyC);
                                                return { row: r, apply: applyC / 100, afterBal: afterBalC / 100 };
                                            });

                                            return (
                                                <div className="pt-1 space-y-2.5">
                                                    <div>
                                                        <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                                                            Treatment Payment Amount (₱) *
                                                        </label>
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            min="0.01"
                                                            max={visitTotals.balance}
                                                            required={recordPaymentNow}
                                                            value={paymentAmount}
                                                            onChange={(e) => setPaymentAmount(e.target.value)}
                                                            className="w-full text-xs font-mono font-semibold rounded-lg border border-slate-200 p-2 focus:border-teal-500 bg-white"
                                                        />
                                                    </div>

                                                    {unpaidRows.length > 1 && (
                                                        <div className="space-y-1.5">
                                                            <label className="block text-[10px] font-semibold uppercase text-slate-500">
                                                                Apply Payment Starting With
                                                            </label>
                                                            <select
                                                                data-testid="select-target-ledger"
                                                                value={targetLedgerId}
                                                                onChange={(e) => setTargetLedgerId(e.target.value ? Number(e.target.value) : '')}
                                                                className="w-full text-xs rounded-lg border border-slate-200 p-2 focus:border-teal-500 bg-white"
                                                            >
                                                                <option value="">Oldest / First Unpaid Procedure (FIFO)</option>
                                                                {unpaidRows.filter((r) => Boolean(r.id)).map((r, idx) => {
                                                                    const bal = Math.max(0, (Number(r.fee) || 0) - (Number(r.discount_amount) || 0) - (Number(r.paid_amount) || 0));
                                                                    return (
                                                                        <option key={r.id ?? idx} value={r.id}>
                                                                            #{idx + 1} {r.tooth_number ? `[#${r.tooth_number}] ` : ''}{r.finding || 'Procedure'} (Bal: ₱{bal.toFixed(2)})
                                                                        </option>
                                                                    );
                                                                })}
                                                            </select>

                                                            {payCents > 0 && (
                                                                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1 text-[11px]" data-testid="payment-allocation-preview">
                                                                    {allocationPreview.map((item, idx) => (
                                                                        <div key={item.row.id ?? idx} className="flex items-center justify-between gap-2">
                                                                            <span className="truncate text-slate-700">
                                                                                {item.row.tooth_number ? `#${item.row.tooth_number} · ` : ''}{item.row.finding || 'Procedure'}
                                                                            </span>
                                                                            <span className={`font-mono font-medium shrink-0 ${item.afterBal === 0 ? 'text-emerald-700' : item.apply > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                                                                                {item.apply > 0
                                                                                    ? (item.afterBal === 0 ? `+₱${item.apply.toFixed(2)} → Paid in Full` : `+₱${item.apply.toFixed(2)} → Partial (Bal ₱${item.afterBal.toFixed(2)})`)
                                                                                    : `Unpaid (Bal ₱${item.afterBal.toFixed(2)})`}
                                                                            </span>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                )}

                                {/* Option B: Subscription / Package Installment Payment */}
                                {hasActivePackage && (
                                    <div className="p-3 rounded-xl border border-emerald-100 bg-emerald-50/30 space-y-2">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
                                            <label className="flex items-center gap-2 cursor-pointer select-none">
                                                <input
                                                    type="checkbox"
                                                    checked={recordPackagePayment}
                                                    onChange={(e) => {
                                                        const checked = e.target.checked;
                                                        setRecordPackagePayment(checked);
                                                        if (!checked) {
                                                            setPackagePaymentAmount('');
                                                        }
                                                    }}
                                                    className="w-4 h-4 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                                />
                                                <span className="text-xs font-semibold text-emerald-950">
                                                    Collect Package / Subscription Payment
                                                </span>
                                            </label>
                                            <span className="text-xs font-mono font-semibold text-emerald-800 pl-6 sm:pl-0">
                                                Remaining: ₱{packageBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500">
                                            Package: <strong className="text-slate-700">{activePackage?.package_name || activePackage?.name || 'Clinic Package'}</strong>
                                        </p>

                                        {recordPackagePayment && (
                                            <div className="pt-1">
                                                <label className="block text-[10px] font-semibold uppercase text-emerald-800 mb-1">
                                                    Package Installment Amount (₱) *
                                                </label>
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min="0.01"
                                                    max={packageBalance > 0 ? packageBalance : undefined}
                                                    required={recordPackagePayment}
                                                    value={packagePaymentAmount}
                                                    onChange={(e) => setPackagePaymentAmount(e.target.value)}
                                                    className="w-full text-xs font-mono font-semibold rounded-lg border border-emerald-200 p-2 focus:border-emerald-500 bg-white"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Payment Method & Reference */}
                                {(recordPaymentNow || recordPackagePayment) && (
                                    <div className="pt-2 space-y-2.5 border-t border-slate-200/60">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                                                    Payment Method *
                                                </label>
                                                <select
                                                    value={paymentMethod}
                                                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                                                    className="w-full text-xs rounded-lg border border-slate-200 p-2 focus:border-teal-500 bg-white"
                                                >
                                                    <option value="cash">Cash</option>
                                                    <option value="gcash">GCash / e-Wallet</option>
                                                    <option value="card">Credit / Debit Card</option>
                                                    <option value="bank_transfer">Bank Transfer</option>
                                                    <option value="other">Other / HMO</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                                                    Reference / Note
                                                </label>
                                                <input
                                                    type="text"
                                                    placeholder="e.g. GCash Ref / Approval"
                                                    value={referenceNumber}
                                                    onChange={(e) => setReferenceNumber(e.target.value)}
                                                    className="w-full text-xs font-mono rounded-lg border border-slate-200 p-2 focus:border-teal-500 bg-white"
                                                />
                                            </div>
                                        </div>

                                        {/* Total Collected Banner */}
                                        <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-100 flex items-center justify-between">
                                            <span className="text-xs font-semibold text-teal-900">
                                                Total Collected at Checkout:
                                            </span>
                                            <span className="text-xs sm:text-sm font-mono font-bold text-teal-800">
                                                ₱{((recordPaymentNow ? parseFloat(paymentAmount) || 0 : 0) + (recordPackagePayment ? parseFloat(packagePaymentAmount) || 0 : 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* 2. Follow-Up Decision */}
                    {showFollowUpDecision && (
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            Follow-Up Decision
                        </label>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {/* Option 1: Schedule Appointment */}
                            <div
                                onClick={() => handleDecisionChange('scheduled')}
                                className={`cursor-pointer p-3 rounded-xl border transition-all text-xs flex sm:flex-col justify-between gap-1 select-none ${followUpDecision === 'scheduled'
                                    ? 'border-blue-500 bg-blue-50/50 shadow-2xs ring-1 ring-blue-500/20'
                                    : 'border-slate-200/80 bg-white hover:border-slate-300'
                                    }`}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="followUpOption"
                                        checked={followUpDecision === 'scheduled'}
                                        onChange={() => handleDecisionChange('scheduled')}
                                        className="text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    <span className="font-semibold text-slate-900">Schedule Follow-Up</span>
                                </div>
                                <p className="text-[11px] text-slate-500 pl-5 sm:pl-0 sm:mt-1">
                                    Book next visit date &amp; time.
                                </p>
                            </div>

                            {/* Option 2: 6-Month Recall */}
                            <div
                                onClick={() => handleDecisionChange('recall')}
                                className={`cursor-pointer p-3 rounded-xl border transition-all text-xs flex sm:flex-col justify-between gap-1 select-none ${followUpDecision === 'recall'
                                    ? 'border-blue-500 bg-blue-50/50 shadow-2xs ring-1 ring-blue-500/20'
                                    : 'border-slate-200/80 bg-white hover:border-slate-300'
                                    }`}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="followUpOption"
                                        checked={followUpDecision === 'recall'}
                                        onChange={() => handleDecisionChange('recall')}
                                        className="text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    <span className="font-semibold text-slate-900">6-Month Recall</span>
                                </div>
                                <p className="text-[11px] text-slate-500 pl-5 sm:pl-0 sm:mt-1">
                                    Periodic cleaning reminder.
                                </p>
                            </div>

                            {/* Option 3: None Needed */}
                            <div
                                onClick={() => handleDecisionChange('none')}
                                className={`cursor-pointer p-3 rounded-xl border transition-all text-xs flex sm:flex-col justify-between gap-1 select-none ${followUpDecision === 'none'
                                    ? 'border-blue-500 bg-blue-50/50 shadow-2xs ring-1 ring-blue-500/20'
                                    : 'border-slate-200/80 bg-white hover:border-slate-300'
                                    }`}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="followUpOption"
                                        checked={followUpDecision === 'none'}
                                        onChange={() => handleDecisionChange('none')}
                                        className="text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    <span className="font-semibold text-slate-900">No Follow-Up</span>
                                </div>
                                <p className="text-[11px] text-slate-500 pl-5 sm:pl-0 sm:mt-1">
                                    Case completed or discharged.
                                </p>
                            </div>
                        </div>

                        {/* Canonical Calendar Appointment Booking integration for 'scheduled' and 'recall' */}
                        {(followUpDecision === 'scheduled' || followUpDecision === 'recall') && (
                            <div
                                className="p-3.5 rounded-xl border border-blue-200/80 bg-blue-50/40 space-y-3 mt-2 animate-in fade-in duration-150"
                                data-testid="cw-followup-calendar-panel"
                            >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div>
                                        <span className="text-xs font-bold text-slate-800 block">
                                            {followUpDecision === 'recall'
                                                ? '6-Month Recall via Calendar Booking'
                                                : 'Follow-Up via Calendar Booking'}
                                        </span>
                                        <span className="text-[11px] text-slate-600">
                                            {bookedFollowUp
                                                ? `Scheduled on ${bookedFollowUp.appointment_day}${bookedFollowUp.time_label ? ` · ${bookedFollowUp.time_label}` : ''} with ${bookedFollowUp.dentist_name || currentDoctor.name}`
                                                : followUpDecision === 'recall'
                                                    ? `Suggested recall date: ${defaultSixMonths} (book confirmed slot or save reminder only)`
                                                    : 'Uses live clinic slot availability, conflict checks, and patient confirmation.'}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        data-testid="btn-open-followup-calendar-modal"
                                        onClick={() => setIsCalendarBookingOpen(true)}
                                        className="px-3.5 py-2 rounded-xl bg-[#122a50] hover:bg-[#1b3d6f] text-white text-xs font-bold shadow-2xs transition-colors shrink-0 cursor-pointer"
                                    >
                                        {bookedFollowUp
                                            ? 'Reschedule Booked Follow-Up'
                                            : followUpDecision === 'recall'
                                                ? 'Schedule 6-Month Recall in Calendar'
                                                : 'Open Create Appointment'}
                                    </button>
                                </div>

                                {bookedFollowUp && (
                                    <div
                                        data-testid="cw-booked-followup-summary"
                                        className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2"
                                    >
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold uppercase">
                                                Appointment #{bookedFollowUp.id} Booked
                                            </span>
                                            <span className="font-semibold">
                                                {bookedFollowUp.appointment_day}
                                                {bookedFollowUp.time_label ? ` (${bookedFollowUp.time_label})` : ''}
                                            </span>
                                            {bookedFollowUp.purpose && (
                                                <span className="text-emerald-800">· {bookedFollowUp.purpose}</span>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <div>
                                    <label className="font-semibold text-slate-700 block mb-1 text-xs">
                                        Follow-Up / Recall Clinical Note (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Suture removal, crown prep, periodic prophylaxis..."
                                        value={followUpNotes}
                                        onChange={(e) => setFollowUpNotes(e.target.value)}
                                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                    )}

                    {/* 3. Clinical Summary / Checkout Notes */}
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            Checkout Notes / Discharge Instructions (Optional)
                        </label>
                        <textarea
                            rows={2}
                            placeholder="Enter clinical summary, home care instructions, or prescription notes..."
                            value={clinicalSummary}
                            onChange={(e) => setClinicalSummary(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        />
                    </div>

                    {!canSignClinical && (
                        <div
                            data-testid="cw-signing-verification-required-banner"
                            role="status"
                            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
                        >
                            <strong>Verified PRC Credentials Required:</strong> Your account can prepare clinical records, but only a dentist with verified PRC credentials can sign and finalize a clinical encounter. Use billing checkout to collect payments without signing.
                        </div>
                    )}

                    </div>

                    {/* Footer Actions — Single Line */}
                    <div className="sticky bottom-0 z-10 bg-slate-50/95 backdrop-blur-sm border-t border-slate-100 px-4 sm:px-6 py-3 sm:py-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-end gap-2.5 shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="px-3 sm:px-4 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer text-center"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            id="cwFinalizeCompleteVisitBtn"
                            disabled={isSubmitting || !canSignClinical}
                            title={canSignClinical ? 'Finalize and sign clinical visit' : 'Verified PRC credentials required to sign and finalize clinical encounter'}
                            className="px-4 sm:px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed active:scale-98 whitespace-nowrap"
                        >
                            {isSubmitting ? (
                                <>
                                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    <span>Finalizing...</span>
                                </>
                            ) : (
                                <>
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                    </svg>
                                    <span>Finalize & Complete Visit</span>
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
            {showFollowUpDecision && (
                <CreateAppointmentModal
                    isOpen={isCalendarBookingOpen}
                    onClose={() => setIsCalendarBookingOpen(false)}
                    dentists={resolvedDentists}
                    patients={[
                        {
                            id: patient.id,
                            chart_number: patient.chart_number || '',
                            name: patient.name,
                        },
                    ]}
                    defaultPatientId={patient.id}
                    lockPatient={true}
                    defaultDentistId={currentDoctor.id > 0 ? currentDoctor.id : undefined}
                    defaultDate={followUpDecision === 'recall' ? defaultSixMonths : defaultNextWeek}
                    defaultPurpose={
                        followUpDecision === 'recall'
                            ? '6-Month Recall Checkup'
                            : 'Follow-Up Consultation'
                    }
                    branchName={branchName}
                    disablePageReload={true}
                    zIndexClass="z-[1150]"
                    rescheduleAppointment={
                        bookedFollowUp
                            ? ({
                                  id: bookedFollowUp.id,
                                  patient_id: patient.id,
                                  patient_name: patient.name,
                                  dentist_user_id: bookedFollowUp.dentist_user_id || currentDoctor.id,
                                  dentist_name: bookedFollowUp.dentist_name || currentDoctor.name,
                                  scheduling_type:
                                      bookedFollowUp.scheduling_type === 'open_time'
                                          ? 'open_time'
                                          : 'fixed_one_hour',
                                  appointment_day: bookedFollowUp.appointment_day,
                                  purpose: bookedFollowUp.purpose || '',
                                  notes: bookedFollowUp.notes || '',
                                  revision: bookedFollowUp.revision || 1,
                              } as CalendarEventProps)
                            : null
                    }
                    onAppointmentCreated={(appt) => {
                        const apptId = Number(appt.id);
                        if (apptId > 0) {
                            setBookedFollowUp({
                                id: apptId,
                                appointment_day: String(appt.appointment_day || (followUpDecision === 'recall' ? defaultSixMonths : defaultNextWeek)),
                                time_label: typeof appt.time_label === 'string' ? appt.time_label : undefined,
                                scheduling_type: typeof appt.scheduling_type === 'string' ? appt.scheduling_type : undefined,
                                dentist_user_id: Number(appt.dentist_user_id || currentDoctor.id),
                                dentist_name: typeof appt.dentist_name === 'string' ? appt.dentist_name : currentDoctor.name,
                                purpose: typeof appt.purpose === 'string' ? appt.purpose : null,
                                status: typeof appt.status === 'string' ? appt.status : undefined,
                                revision: Number(appt.revision || 1),
                                notes: typeof appt.notes === 'string' ? appt.notes : null,
                            });
                            setErrorMessage(null);
                        }
                        setIsCalendarBookingOpen(false);
                    }}
                />
            )}
        </div>
    );
};
