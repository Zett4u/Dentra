import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { TreatmentLedgerRow, LedgerTotals } from './TreatmentLedger';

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
    ledgerRows: TreatmentLedgerRow[];
    visitTotals: LedgerTotals;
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
    ledgerRows,
    visitTotals,
    activePackage,
    onCompleteSuccess,
}) => {
    const packageBalance = Number(activePackage?.remaining_balance) || 0;
    const hasActivePackage = Boolean(activePackage && (packageBalance > 0 || activePackage.id));

    const [followUpDecision, setFollowUpDecision] = useState<'none' | 'scheduled' | 'recall'>('none');
    const [followUpDate, setFollowUpDate] = useState<string>('');
    const [followUpTime, setFollowUpTime] = useState<string>('09:00');
    const [schedulingType, setSchedulingType] = useState<'fixed_one_hour' | 'open_time'>('fixed_one_hour');
    const [followUpNotes, setFollowUpNotes] = useState<string>('');
    const [clinicalSummary, setClinicalSummary] = useState<string>('');

    const [recordPaymentNow, setRecordPaymentNow] = useState<boolean>(false);
    const [paymentAmount, setPaymentAmount] = useState<string>('');

    const [recordPackagePayment, setRecordPackagePayment] = useState<boolean>(false);
    const [packagePaymentAmount, setPackagePaymentAmount] = useState<string>('');

    const [paymentMethod, setPaymentMethod] = useState<'cash' | 'gcash' | 'card' | 'bank_transfer' | 'other'>('cash');
    const [referenceNumber, setReferenceNumber] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setErrorMessage(null);
        // FINANCIAL INTEGRITY INVARIANT: Never pre-check or pre-populate payments on modal open.
        // Clinicians must explicitly opt-in to collect a treatment or package installment payment.
        setRecordPaymentNow(false);
        setPaymentAmount('');
        setRecordPackagePayment(false);
        setPackagePaymentAmount('');
    }, [isOpen, visitTotals.balance, hasActivePackage, packageBalance]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isSubmitting) {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, isSubmitting, onClose]);

    if (!isOpen) return null;

    const todayStr = new Date().toISOString().split('T')[0] || '';
    const defaultSixMonths = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] || '';

    const handleDecisionChange = (decision: 'none' | 'scheduled' | 'recall') => {
        setFollowUpDecision(decision);
        setErrorMessage(null);
        if (decision === 'scheduled' && !followUpDate) {
            const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] || '';
            setFollowUpDate(nextWeek);
        } else if (decision === 'recall') {
            setFollowUpDate(defaultSixMonths);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMessage(null);

        if (followUpDecision === 'scheduled' && !followUpDate) {
            setErrorMessage('Please select a valid follow-up appointment date.');
            return;
        }

        setIsSubmitting(true);

        try {
            const payload: any = {
                follow_up_decision: followUpDecision,
                follow_up_date: followUpDecision !== 'none' ? followUpDate : null,
                follow_up_time: followUpDecision === 'scheduled' && schedulingType === 'fixed_one_hour' ? followUpTime : null,
                follow_up_scheduling_type: followUpDecision === 'scheduled' ? schedulingType : null,
                follow_up_notes: followUpNotes.trim() || null,
                clinical_summary: clinicalSummary.trim() || null,
                follow_up_dentist_id: currentDoctor.id,
            };

            const treatAmt = recordPaymentNow ? parseFloat(paymentAmount) || 0 : 0;
            const pkgAmt = recordPackagePayment ? parseFloat(packagePaymentAmount) || 0 : 0;

            if (recordPaymentNow && treatAmt > 0) {
                payload.collect_payment_now = true;
                payload.payment_amount = treatAmt;
            }
            if (recordPackagePayment && pkgAmt > 0 && activePackage?.id) {
                payload.collect_package_payment_now = true;
                payload.package_payment_amount = pkgAmt;
                payload.patient_package_id = activePackage.id;
            }
            if ((recordPaymentNow && treatAmt > 0) || (recordPackagePayment && pkgAmt > 0)) {
                payload.payment_method = paymentMethod;
                payload.reference_number = referenceNumber.trim() || null;
            }

            const response = await axios.post(`/app/clinical/encounters/${visitId}/complete`, payload);

            if (response.data && response.data.success) {
                onCompleteSuccess(response.data);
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
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cwCompleteVisitTitle"
        >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col my-8 animate-in fade-in duration-200">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                </svg>
                            </span>
                            <h2 id="cwCompleteVisitTitle" className="text-base font-bold text-slate-900">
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
                        className="text-slate-400 hover:text-slate-600 text-lg leading-none p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                        aria-label="Close"
                    >
                        &times;
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-6 overflow-y-auto max-h-[80vh]">
                    {errorMessage && (
                        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
                            <svg className="w-4 h-4 shrink-0 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    {/* 1. Session Financial & Ledger Summary (Manual pp. 89–95) */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                Today's Treatment & Accounting Review
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                                {ledgerRows.length} {ledgerRows.length === 1 ? 'Procedure' : 'Procedures'} Recorded
                            </span>
                        </div>

                        {ledgerRows.length > 0 ? (
                            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                                {ledgerRows.map((row, idx) => (
                                    <div key={row.id || idx} className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-white border border-slate-150">
                                        <div className="flex items-center gap-2 truncate">
                                            {row.tooth_number && (
                                                <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                                    T#{row.tooth_number}
                                                </span>
                                            )}
                                            <span className="font-medium text-slate-800 truncate">{row.finding || 'Procedure'}</span>
                                        </div>
                                        <div className="flex items-center gap-3 font-mono shrink-0">
                                            <span className="text-slate-600">
                                                ₱{Math.max(0, (Number(row.fee) || 0) - (Number(row.discount_amount) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            {row.paid_amount > 0 && (
                                                <span className="text-emerald-700 font-semibold">(Paid: ₱{row.paid_amount.toFixed(2)})</span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-500 italic py-1">
                                No specific billable treatment rows were added during this encounter.
                            </p>
                        )}

                        {/* Financial Totals Strip */}
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-xs">
                            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Total Net Fee</span>
                                <span className="text-sm font-bold font-mono text-slate-900">
                                    ₱{visitTotals.net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Paid Today</span>
                                <span className="text-sm font-bold font-mono text-emerald-700">
                                    ₱{visitTotals.paid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Session Balance</span>
                                <span className={`text-sm font-bold font-mono ${visitTotals.balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                    ₱{visitTotals.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>

                        {/* Gate C Accounting Banner */}
                        {visitTotals.balance > 0 ? (
                            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-start gap-2">
                                <svg className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <span>
                                    <strong>Outstanding Balance Notice:</strong> Session has an unpaid balance of <strong>₱{visitTotals.balance.toFixed(2)}</strong>. This balance will remain posted on the patient's digital index card. <em>No "Paid in Full" receipt will be generated.</em>
                                </span>
                            </div>
                        ) : visitTotals.paid > 0 ? (
                            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-start gap-2">
                                <svg className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span>
                                    <strong>Settled in Full:</strong> Payment of <strong>₱{visitTotals.paid.toFixed(2)}</strong> covers all session charges. Official Visit Receipt will be issued upon completion.
                                </span>
                            </div>
                        ) : null}

                        {/* Universal Checkout & Payment Section */}
                        {(visitTotals.balance > 0 || hasActivePackage) && (
                            <div className="pt-3 border-t border-slate-200 space-y-3">
                                <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-credit-card-2-front text-teal-600" />
                                        <span>Universal Checkout &amp; Payment Options</span>
                                    </span>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200">
                                        Doctor POS
                                    </span>
                                </div>

                                {/* Option A: Today's Treatment Payment */}
                                {visitTotals.balance > 0 && (
                                    <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="flex items-center gap-2 cursor-pointer">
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
                                                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                                                />
                                                <span className="text-xs font-bold text-slate-800">
                                                    Collect Treatment Fee Payment
                                                </span>
                                            </label>
                                            <span className="text-xs font-mono font-bold text-slate-700">
                                                Balance: ₱{visitTotals.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </div>

                                        {recordPaymentNow && (
                                            <div className="pt-2">
                                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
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
                                                    className="w-full text-xs font-mono font-bold rounded-lg border border-slate-200 p-2 focus:border-teal-500 bg-white"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Option B: Subscription / Package Installment Payment */}
                                {hasActivePackage && (
                                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="flex items-center gap-2 cursor-pointer">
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
                                                    className="rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
                                                />
                                                <span className="text-xs font-bold text-emerald-950">
                                                    Collect Package / Subscription Payment
                                                </span>
                                            </label>
                                            <span className="text-xs font-mono font-bold text-emerald-800">
                                                Remaining: ₱{packageBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-600">
                                            Package: <strong>{activePackage?.package_name || activePackage?.name || 'Clinic Package'}</strong>
                                        </p>

                                        {recordPackagePayment && (
                                            <div className="pt-2">
                                                <label className="block text-[10px] font-bold uppercase text-emerald-800 mb-1">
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
                                                    className="w-full text-xs font-mono font-bold rounded-lg border border-emerald-200 p-2 focus:border-emerald-500 bg-white"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Payment Method & Reference (If either treatment or package payment is selected) */}
                                {(recordPaymentNow || recordPackagePayment) && (
                                    <div className="pt-2 space-y-3 border-t border-slate-200/80">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            <div>
                                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                    Tender Method *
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
                                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                                    Reference / Auth #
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
                                        <div className="p-2.5 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-between">
                                            <span className="text-xs font-bold text-teal-900">
                                                Total Collected at Checkout:
                                            </span>
                                            <span className="text-sm font-mono font-bold text-teal-800">
                                                ₱{((recordPaymentNow ? parseFloat(paymentAmount) || 0 : 0) + (recordPackagePayment ? parseFloat(packagePaymentAmount) || 0 : 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* 2. Explicit Follow-Up Decision (Manual pp. 89–95) */}
                    <div className="space-y-3">
                        <label className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                            Follow-Up Decision (Required)
                        </label>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {/* Option 1: Schedule Appointment */}
                            <div
                                onClick={() => handleDecisionChange('scheduled')}
                                className={`cursor-pointer p-3.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                                    followUpDecision === 'scheduled'
                                        ? 'border-blue-600 bg-blue-50/50 shadow-xs ring-1 ring-blue-500'
                                        : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="followUpOption"
                                        checked={followUpDecision === 'scheduled'}
                                        onChange={() => handleDecisionChange('scheduled')}
                                        className="text-blue-600 focus:ring-blue-500"
                                    />
                                    <span className="font-bold text-slate-900">Schedule Follow-Up</span>
                                </div>
                                <p className="text-[11px] text-slate-500 mt-1 pl-5">
                                    Book next visit date & procedures in the clinic calendar.
                                </p>
                            </div>

                            {/* Option 2: 6-Month Recall */}
                            <div
                                onClick={() => handleDecisionChange('recall')}
                                className={`cursor-pointer p-3.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                                    followUpDecision === 'recall'
                                        ? 'border-blue-600 bg-blue-50/50 shadow-xs ring-1 ring-blue-500'
                                        : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="followUpOption"
                                        checked={followUpDecision === 'recall'}
                                        onChange={() => handleDecisionChange('recall')}
                                        className="text-blue-600 focus:ring-blue-500"
                                    />
                                    <span className="font-bold text-slate-900">6-Month Recall</span>
                                </div>
                                <p className="text-[11px] text-slate-500 mt-1 pl-5">
                                    Set periodic cleaning & preventive recall notice.
                                </p>
                            </div>

                            {/* Option 3: None Needed */}
                            <div
                                onClick={() => handleDecisionChange('none')}
                                className={`cursor-pointer p-3.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                                    followUpDecision === 'none'
                                        ? 'border-blue-600 bg-blue-50/50 shadow-xs ring-1 ring-blue-500'
                                        : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        name="followUpOption"
                                        checked={followUpDecision === 'none'}
                                        onChange={() => handleDecisionChange('none')}
                                        className="text-blue-600 focus:ring-blue-500"
                                    />
                                    <span className="font-bold text-slate-900">No Follow-Up</span>
                                </div>
                                <p className="text-[11px] text-slate-500 mt-1 pl-5">
                                    Case completed or discharge with no future appointment.
                                </p>
                            </div>
                        </div>

                        {/* Detailed Fields when 'scheduled' is chosen */}
                        {followUpDecision === 'scheduled' && (
                            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3 mt-3 animate-in fade-in duration-150">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                    <div>
                                        <label className="font-semibold text-slate-700 block mb-1">
                                            Follow-Up Date <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="date"
                                            min={todayStr}
                                            value={followUpDate}
                                            onChange={(e) => setFollowUpDate(e.target.value)}
                                            required
                                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                        />
                                    </div>

                                    <div>
                                        <label className="font-semibold text-slate-700 block mb-1">
                                            Scheduling Type
                                        </label>
                                        <div className="flex items-center gap-4 mt-2">
                                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="radio"
                                                    name="schedType"
                                                    value="fixed_one_hour"
                                                    checked={schedulingType === 'fixed_one_hour'}
                                                    onChange={() => setSchedulingType('fixed_one_hour')}
                                                    className="text-blue-600 focus:ring-blue-500"
                                                />
                                                <span className="text-xs text-slate-800">Fixed Hour</span>
                                            </label>
                                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                    type="radio"
                                                    name="schedType"
                                                    value="open_time"
                                                    checked={schedulingType === 'open_time'}
                                                    onChange={() => setSchedulingType('open_time')}
                                                    className="text-blue-600 focus:ring-blue-500"
                                                />
                                                <span className="text-xs text-slate-800">Flexible (Anytime)</span>
                                            </label>
                                        </div>
                                    </div>
                                </div>

                                {schedulingType === 'fixed_one_hour' && (
                                    <div className="w-full sm:w-1/2 text-xs">
                                        <label className="font-semibold text-slate-700 block mb-1">
                                            Preferred Start Time
                                        </label>
                                        <input
                                            type="time"
                                            value={followUpTime}
                                            onChange={(e) => setFollowUpTime(e.target.value)}
                                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                        />
                                    </div>
                                )}

                                <div>
                                    <label className="font-semibold text-slate-700 block mb-1 text-xs">
                                        Next Procedure / Follow-Up Notes
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Suture removal, crown prep, restoration continuation..."
                                        value={followUpNotes}
                                        onChange={(e) => setFollowUpNotes(e.target.value)}
                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 3. Clinical Summary / Checkout Notes */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                            Checkout Notes / Discharge Instructions (Optional)
                        </label>
                        <textarea
                            rows={3}
                            placeholder="Enter clinical summary, home care instructions, or prescription notes..."
                            value={clinicalSummary}
                            onChange={(e) => setClinicalSummary(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        />
                    </div>

                    {/* Footer Actions */}
                    <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
                        >
                            Cancel / Keep Visit Open
                        </button>
                        <button
                            type="submit"
                            id="cwFinalizeCompleteVisitBtn"
                            disabled={isSubmitting}
                            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors inline-flex items-center gap-2 disabled:opacity-50"
                        >
                            {isSubmitting ? (
                                <>
                                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    <span>Finalizing Visit...</span>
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
        </div>
    );
};
