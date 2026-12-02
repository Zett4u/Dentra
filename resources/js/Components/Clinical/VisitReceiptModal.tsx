import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';

export interface VisitReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    visitId?: number;
    clinicName?: string;
    receipt: {
        receipt_number: string;
        payment_number?: string | null;
        invoice_id?: number | null;
        visit_id?: number | null;
        receipt_date: string;
        patient_name: string;
        patient_email?: string | null;
        doctor_name: string;
        payment_method?: string | null;
        reference_number?: string | null;
        total_billed: number;
        total_paid: number;
        total_collected?: number;
        balance_due: number;
        remaining_service_balance?: number;
        remaining_package_balance?: number;
        payment_status: string;
        service_allocations?: Array<{
            invoice_id?: number;
            invoice_number?: string;
            tooth_number?: string | null;
            procedure_name: string;
            base_fee?: number;
            discount_amount?: number;
            net_fee: number;
            previously_paid?: number;
            paid_amount: number;
            remaining_balance: number;
        }>;
        package_allocations?: Array<{
            patient_package_id: number;
            package_name: string;
            remarks?: string | null;
            amount_paid: number;
            previous_balance?: number;
            remaining_balance: number;
        }>;
        items: Array<{
            tooth_number: string | null;
            procedure_name: string;
            base_fee: number;
            discount_amount: number;
            net_fee: number;
            paid_amount: number;
            balance: number;
            allocation_type?: 'service' | 'package';
        }>;
    } | null;
    followUpInfo?: {
        appointment_day: string;
        scheduling_type?: string;
        notes?: string;
    } | null;
}

export const VisitReceiptModal: React.FC<VisitReceiptModalProps> = ({
    isOpen,
    onClose,
    visitId,
    clinicName,
    receipt,
    followUpInfo,
}) => {
    const [isSendingEmail, setIsSendingEmail] = useState(false);
    const [emailStatus, setEmailStatus] = useState<{ ok: boolean; message: string } | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setEmailStatus(null);
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const handlePrint = () => {
        window.print();
    };

    const handleEmailReceipt = async () => {
        const targetVisitId = receipt?.visit_id || visitId;
        const targetInvoiceId = receipt?.invoice_id;
        if (!targetVisitId && !targetInvoiceId) {
            setEmailStatus({ ok: false, message: 'Receipt email target is not available for this standalone transaction.' });
            return;
        }

        setIsSendingEmail(true);
        setEmailStatus(null);
        try {
            const endpoint = targetVisitId
                ? `/app/clinical/encounters/${targetVisitId}/receipt/send`
                : `/app/billing/invoices/${targetInvoiceId}/email-receipt`;
            const res = await axios.post(endpoint);
            setEmailStatus({
                ok: true,
                message: res.data?.message || 'Official receipt emailed to registered patient.',
            });
        } catch (err: unknown) {
            setEmailStatus({
                ok: false,
                message: extractAxiosError(err, 'Failed to send receipt email.'),
            });
        } finally {
            setIsSendingEmail(false);
        }
    };

    return (
        <div
            id="cwReceiptModal"
            className="dentra-print-modal fixed inset-0 z-[1110] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cwReceiptModalTitle"
        >
            <div
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
                aria-hidden="true"
                onClick={onClose}
            />
            <div className="relative z-10 w-full max-w-lg max-h-[92dvh] sm:max-h-[90vh] flex flex-col my-0 sm:my-auto rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 bg-white text-slate-900 shadow-2xl focus:outline-none overflow-hidden animate-in fade-in duration-200">
                {/* Mobile top handle pill */}
                <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
                    <div className="h-1.5 w-12 rounded-full bg-slate-300" />
                </div>

                {/* Printable Receipt Section */}
                <div id="printableReceiptArea" className="dentra-print-doc p-5 sm:p-7 space-y-4 overflow-y-auto flex-1">
                    {/* Header */}
                    <div className="print-avoid-break text-center border-b border-slate-100 pb-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                            Republic of the Philippines &bull; Official Clinical Receipt
                        </p>
                        <h2 id="cwReceiptModalTitle" className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                            {clinicName || 'Dental Clinic'}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Official Payment Receipt &amp; Clinical Summary (BIR RR 18-2012 / R.A. 11976)
                        </p>
                        {receipt?.receipt_number && (
                            <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-0.5 bg-slate-50 rounded-full text-xs font-mono text-slate-600 border border-slate-200/60">
                                <span className="text-[10px] uppercase text-slate-400 font-sans font-medium">Receipt #</span>
                                <span className="font-semibold text-slate-800">{receipt.receipt_number}</span>
                            </div>
                        )}
                    </div>

                    {/* Metadata Grid */}
                    <div className="print-avoid-break grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50/70 border border-slate-100 text-xs">
                        <div>
                            <span className="text-[10px] uppercase font-semibold text-slate-400 block tracking-wider">Patient</span>
                            <span className="font-semibold text-slate-800 text-xs sm:text-sm block truncate">{receipt?.patient_name || 'Patient'}</span>
                            {receipt?.patient_email && (
                                <span className="text-[11px] text-slate-400 truncate block">{receipt.patient_email}</span>
                            )}
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-semibold text-slate-400 block tracking-wider">Attending Dentist</span>
                            <span className="font-semibold text-slate-800 text-xs sm:text-sm block truncate">{receipt?.doctor_name || 'Attending Dentist'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-semibold text-slate-400 block tracking-wider">Date &amp; Time</span>
                            <span className="text-slate-600">{receipt?.receipt_date || new Date().toLocaleString('en-PH')}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-semibold text-slate-400 block tracking-wider">Payment Status</span>
                            <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide mt-0.5 ${receipt?.payment_status === 'PAID IN FULL'
                                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                                    : receipt?.payment_status === 'PARTIALLY PAID'
                                        ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20'
                                        : 'bg-slate-100 text-slate-700'
                                    }`}
                            >
                                {receipt?.payment_status || 'COMPLETED'}
                            </span>
                        </div>
                    </div>

                    {/* Distinct Service & Package Allocations (or fallback to combined items) */}
                    {(receipt?.service_allocations && receipt.service_allocations.length > 0) ||
                        (receipt?.package_allocations && receipt.package_allocations.length > 0) ? (
                        <div className="space-y-3">
                            {receipt.service_allocations && receipt.service_allocations.length > 0 && (
                                <div className="border border-slate-200/80 rounded-xl overflow-hidden bg-white shadow-2xs" data-testid="receipt-service-allocations">
                                    <div className="px-3.5 py-1.5 bg-slate-50/90 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Service Allocations
                                    </div>
                                    {/* Desktop Table */}
                                    <div className="hidden sm:block overflow-x-auto">
                                        <table className="w-full text-xs border-collapse">
                                            <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-semibold text-[10px] uppercase tracking-wider">
                                                <tr>
                                                    <th className="py-2 px-3 text-left font-semibold">Service / Procedure</th>
                                                    <th className="py-2 px-3 text-right font-semibold">Fee</th>
                                                    <th className="py-2 px-3 text-right font-semibold">Paid</th>
                                                    <th className="py-2 px-3 text-right font-semibold">Balance</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {receipt.service_allocations.map((svc, idx) => (
                                                    <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                                                        <td className="py-2.5 px-3">
                                                            <div className="font-medium text-slate-800">
                                                                {svc.tooth_number ? <span className="font-mono text-slate-400 mr-1 text-[11px]">T#{svc.tooth_number}</span> : null}
                                                                {svc.procedure_name}
                                                            </div>
                                                            {((svc.discount_amount ?? 0) > 0 || (svc.previously_paid ?? 0) > 0) && (
                                                                <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                                                                    {(svc.discount_amount ?? 0) > 0 && (
                                                                        <span>Fee {formatPeso(svc.base_fee ?? (svc.net_fee + (svc.discount_amount ?? 0)))} &middot; Disc -{formatPeso(svc.discount_amount ?? 0)}</span>
                                                                    )}
                                                                    {(svc.discount_amount ?? 0) > 0 && (svc.previously_paid ?? 0) > 0 && ' · '}
                                                                    {(svc.previously_paid ?? 0) > 0 && (
                                                                        <span>Prev. Paid {formatPeso(svc.previously_paid ?? 0)}</span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-sans tabular-nums text-slate-600">
                                                            {formatPeso(svc.net_fee)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-sans tabular-nums text-emerald-700 font-semibold">
                                                            {formatPeso(svc.paid_amount)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-sans tabular-nums text-slate-500">
                                                            {formatPeso(svc.remaining_balance)}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    {/* Mobile Responsive Rows (Prevents horizontal squishing on phones) */}
                                    <div className="sm:hidden divide-y divide-slate-100 text-xs">
                                        {receipt.service_allocations.map((svc, idx) => (
                                            <div key={idx} className="p-3 space-y-1.5">
                                                <div className="font-medium text-slate-800">
                                                    {svc.tooth_number ? <span className="font-mono text-slate-400 mr-1 text-[11px]">T#{svc.tooth_number}</span> : null}
                                                    {svc.procedure_name}
                                                </div>
                                                {((svc.discount_amount ?? 0) > 0 || (svc.previously_paid ?? 0) > 0) && (
                                                    <div className="text-[10px] text-slate-500 tabular-nums">
                                                        {(svc.discount_amount ?? 0) > 0 && (
                                                            <span>Fee {formatPeso(svc.base_fee ?? (svc.net_fee + (svc.discount_amount ?? 0)))} &middot; Disc -{formatPeso(svc.discount_amount ?? 0)}</span>
                                                        )}
                                                        {(svc.discount_amount ?? 0) > 0 && (svc.previously_paid ?? 0) > 0 && ' · '}
                                                        {(svc.previously_paid ?? 0) > 0 && (
                                                            <span>Prev. Paid {formatPeso(svc.previously_paid ?? 0)}</span>
                                                        )}
                                                    </div>
                                                )}
                                                <div className="flex items-center justify-between text-[11px] font-sans tabular-nums pt-1 border-t border-slate-50">
                                                    <div>
                                                        <span className="text-slate-400 mr-1">Fee:</span>
                                                        <span className="text-slate-600 font-medium">{formatPeso(svc.net_fee)}</span>
                                                    </div>
                                                    <div>
                                                        <span className="text-slate-400 mr-1">Paid:</span>
                                                        <span className="text-emerald-700 font-semibold">{formatPeso(svc.paid_amount)}</span>
                                                    </div>
                                                    <div>
                                                        <span className="text-slate-400 mr-1">Bal:</span>
                                                        <span className="text-slate-500 font-medium">{formatPeso(svc.remaining_balance)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {receipt.package_allocations && receipt.package_allocations.length > 0 && (
                                <div className="border border-indigo-100 rounded-xl overflow-hidden bg-white shadow-2xs" data-testid="receipt-package-allocations">
                                    <div className="px-3.5 py-1.5 bg-indigo-50/60 border-b border-indigo-100 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                                        Package Allocations
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-xs border-collapse">
                                            <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-semibold text-[10px] uppercase tracking-wider">
                                                <tr>
                                                    <th className="py-2 px-3 text-left font-semibold">Package</th>
                                                    <th className="py-2 px-3 text-right font-semibold">Paid</th>
                                                    <th className="py-2 px-3 text-right font-semibold">Remaining</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {receipt.package_allocations.map((pkg, idx) => (
                                                    <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                                                        <td className="py-2.5 px-3">
                                                            <div className="font-medium text-slate-800">{pkg.package_name}</div>
                                                            {pkg.remarks && (
                                                                <div className="text-[11px] text-slate-400">{pkg.remarks}</div>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-sans tabular-nums text-emerald-700 font-semibold">
                                                            {formatPeso(pkg.amount_paid)}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-sans tabular-nums text-slate-500">
                                                            {formatPeso(pkg.remaining_balance)}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : receipt?.items && receipt.items.length > 0 ? (
                        <div className="border border-slate-200/80 rounded-xl overflow-hidden bg-white shadow-2xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs border-collapse">
                                    <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-semibold text-[10px] uppercase tracking-wider">
                                        <tr>
                                            <th className="py-2 px-3 text-left font-semibold">Procedure</th>
                                            <th className="py-2 px-3 text-right font-semibold">Fee</th>
                                            <th className="py-2 px-3 text-right font-semibold">Paid</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {receipt.items.map((item, idx) => (
                                            <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                                                <td className="py-2.5 px-3">
                                                    <div className="font-medium text-slate-800">
                                                        {item.tooth_number ? <span className="font-mono text-slate-400 mr-1 text-[11px]">T#{item.tooth_number}</span> : null}
                                                        {item.procedure_name}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-sans tabular-nums text-slate-600">
                                                    {formatPeso(item.net_fee)}
                                                </td>
                                                <td className="py-2.5 px-3 text-right font-sans tabular-nums text-emerald-700 font-semibold">
                                                    {formatPeso(item.paid_amount)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : null}

                    {/* Financial Summary */}
                    {(() => {
                        const totalDiscount = (receipt?.service_allocations?.reduce((sum, a) => sum + (Number(a.discount_amount) || 0), 0))
                            || (receipt?.items?.reduce((sum, i) => sum + (Number(i.discount_amount) || 0), 0))
                            || 0;
                        const netBilled = receipt?.total_billed ?? 0;
                        const grossBilled = totalDiscount > 0 ? netBilled + totalDiscount : netBilled;
                        return (
                            <div className="print-totals-block print-avoid-break space-y-1.5 pt-2.5 border-t border-slate-100 text-xs">
                                <div className="flex justify-between text-slate-400 text-[11px]">
                                    <span>VAT-Exempt Sales (Medical / Dental)</span>
                                    <span className="font-sans tabular-nums">{formatPeso(grossBilled)}</span>
                                </div>
                                <div className="flex justify-between text-slate-400 text-[11px]">
                                    <span>Value Added Tax (12%)</span>
                                    <span className="font-sans tabular-nums">{formatPeso(0)}</span>
                                </div>
                                {totalDiscount > 0 && (
                                    <div className="flex justify-between text-amber-700 text-[11px] font-medium">
                                        <span>Discount</span>
                                        <span className="font-sans tabular-nums">-{formatPeso(totalDiscount)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between text-slate-600 pt-1 border-t border-slate-100/60 font-medium">
                                    <span>Total Billed</span>
                                    <span className="font-sans tabular-nums">{formatPeso(netBilled)}</span>
                                </div>
                                <div className="flex justify-between items-center text-slate-900 font-semibold text-sm pt-0.5">
                                    <span>Amount Paid Today:</span>
                                    <span className="font-sans tabular-nums text-emerald-700 font-bold text-base" data-testid="receipt-total-collected">
                                        {formatPeso(receipt?.total_collected ?? receipt?.total_paid ?? 0)}
                                    </span>
                                </div>
                                {(receipt?.remaining_service_balance ?? 0) > 0 && (
                                    <div className="flex justify-between items-center text-xs pt-1 border-t border-dashed border-slate-200">
                                        <span className="font-medium text-slate-600">Remaining Service Balance:</span>
                                        <span className="font-sans tabular-nums font-semibold text-rose-600">
                                            {formatPeso(receipt?.remaining_service_balance ?? 0)}
                                        </span>
                                    </div>
                                )}
                                {(receipt?.remaining_package_balance ?? 0) > 0 && (
                                    <div className="flex justify-between items-center text-xs pt-1 border-t border-dashed border-slate-200">
                                        <span className="font-medium text-indigo-700">Remaining Package Balance:</span>
                                        <span className="font-sans tabular-nums font-semibold text-indigo-700">
                                            {formatPeso(receipt?.remaining_package_balance ?? 0)}
                                        </span>
                                    </div>
                                )}
                                {(receipt?.balance_due ?? 0) > 0 &&
                                    receipt?.remaining_service_balance === undefined &&
                                    receipt?.remaining_package_balance === undefined && (
                                        <div className="flex justify-between items-center text-xs pt-1 border-t border-dashed border-slate-200">
                                            <span className="font-medium text-slate-600">Remaining Balance Due:</span>
                                            <span className="font-sans tabular-nums font-semibold text-rose-600">
                                                {formatPeso(receipt?.balance_due ?? 0)}
                                            </span>
                                        </div>
                                    )}
                            </div>
                        );
                    })()}

                    {/* Follow-up Note */}
                    {followUpInfo && (
                        <div className="print-avoid-break p-3 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-blue-900 flex items-start gap-2">
                            <i className="bi bi-calendar2-check text-blue-600 mt-0.5 shrink-0" />
                            <div>
                                <span className="font-semibold">Follow-Up Appointment Scheduled:</span> {followUpInfo.appointment_day}
                                {followUpInfo.notes ? <span className="text-blue-700"> ({followUpInfo.notes})</span> : ''}
                            </div>
                        </div>
                    )}

                    {/* Print-only Signature Block */}
                    <div className="hidden print:grid print-signature-block print-avoid-break grid-cols-2 gap-8 pt-8">
                        <div className="text-center">
                            <div className="border-b border-slate-800 min-h-[24px]" />
                            <div className="mt-1 text-[11px] font-bold text-slate-900">
                                {receipt?.doctor_name || 'Authorized Clinic Representative'}
                            </div>
                            <div className="text-[9.5px] uppercase tracking-wider text-slate-500">
                                Attending Dentist / Authorized Cashier
                            </div>
                        </div>
                        <div className="text-center">
                            <div className="border-b border-slate-800 min-h-[24px]" />
                            <div className="mt-1 text-[11px] font-bold text-slate-900">
                                {receipt?.patient_name || 'Patient'}
                            </div>
                            <div className="text-[9.5px] uppercase tracking-wider text-slate-500">
                                Patient / Received By
                            </div>
                        </div>
                    </div>
                    {emailStatus && (
                        <div
                            role={emailStatus.ok ? 'status' : 'alert'}
                            data-testid="visit-receipt-email-status"
                            className={`w-full text-xs font-medium px-3 py-1.5 rounded-lg border ${emailStatus.ok
                                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                : 'text-rose-700 bg-rose-50 border-rose-200'
                                }`}
                        >
                            {emailStatus.message}
                        </div>
                    )}
                </div>

                {/* Footer Buttons — Strictly One Single Line */}
                <div className="no-print print:hidden px-3 sm:px-6 py-3 bg-slate-50/90 border-t border-slate-100 flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <div className="flex items-center gap-1 sm:gap-1.5">
                        <button
                            type="button"
                            onClick={handlePrint}
                            className="px-2 sm:px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-1 shadow-2xs cursor-pointer active:scale-98 whitespace-nowrap"
                            title="Print Receipt"
                        >
                            <i className="bi bi-printer text-slate-500" aria-hidden="true" />
                            <span className="hidden sm:inline">Print Receipt</span>
                            <span className="inline sm:hidden">Print</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleEmailReceipt}
                            disabled={isSendingEmail}
                            className="px-2 sm:px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-1 shadow-2xs cursor-pointer disabled:opacity-50 active:scale-98 whitespace-nowrap"
                            title="Email Receipt"
                        >
                            <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                            </svg>
                            <span className="hidden sm:inline">{isSendingEmail ? 'Sending...' : 'Email Receipt'}</span>
                            <span className="inline sm:hidden">{isSendingEmail ? '...' : 'Email'}</span>
                        </button>
                    </div>

                    <div className="flex items-center justify-end">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 bg-[#122a50] hover:bg-[#0c1c36] text-white text-xs font-bold rounded-xl transition-colors inline-flex items-center justify-center gap-1 shadow-xs cursor-pointer active:scale-98 whitespace-nowrap"
                        >
                            <span>Close</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
