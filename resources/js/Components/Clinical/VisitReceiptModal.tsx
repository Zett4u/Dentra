import React, { useEffect, useState } from 'react';
import { Link } from '@inertiajs/react';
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
            net_fee: number;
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
            className="dentra-print-modal fixed inset-0 z-[1110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cwReceiptModalTitle"
        >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-y-auto max-h-[90vh] flex flex-col my-8 animate-in fade-in duration-200">
                {/* Printable Receipt Section */}
                <div id="printableReceiptArea" className="dentra-print-doc p-6 space-y-4">
                    {/* Header */}
                    <div className="print-avoid-break text-center border-b-2 border-[#122a50] pb-4">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500 mb-1">
                            Republic of the Philippines &bull; Official Clinical Receipt
                        </p>
                        <div className="no-print inline-flex items-center justify-center w-10 h-10 rounded-xl bg-teal-50 text-[#0d9488] font-black text-sm mb-2">
                            {(clinicName || 'D').charAt(0).toUpperCase()}
                        </div>
                        <h2 id="cwReceiptModalTitle" className="text-lg font-black text-[#122a50] tracking-tight">
                            {clinicName || 'Dental Clinic'}
                        </h2>
                        <p className="text-xs text-slate-500">Official Payment Receipt &amp; Clinical Summary (BIR RR 18-2012 / R.A. 11976)</p>
                        {receipt?.receipt_number && (
                            <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 bg-slate-100 rounded-lg text-xs font-mono font-bold text-slate-800 border border-slate-200">
                                <span className="text-[10px] uppercase text-slate-500 font-sans font-semibold">Receipt / Invoice #</span>
                                <span>{receipt.receipt_number}</span>
                            </div>
                        )}
                    </div>

                    {/* Metadata Grid */}
                    <div className="print-avoid-break grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Patient</span>
                            <span className="font-semibold text-slate-900">{receipt?.patient_name || 'Patient'}</span>
                            {receipt?.patient_email && (
                                <span className="text-[11px] text-slate-500 block">{receipt.patient_email}</span>
                            )}
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Attending Dentist</span>
                            <span className="font-semibold text-slate-900">{receipt?.doctor_name || 'Attending Dentist'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Date &amp; Time</span>
                            <span className="text-slate-700">{receipt?.receipt_date || new Date().toLocaleString('en-PH')}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Payment Status</span>
                            <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    receipt?.payment_status === 'PAID IN FULL'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : receipt?.payment_status === 'PARTIALLY PAID'
                                        ? 'bg-amber-100 text-amber-800'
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
                                <div className="border border-slate-200 rounded-xl overflow-hidden" data-testid="receipt-service-allocations">
                                    <div className="px-3 py-1.5 bg-slate-100/80 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                        Service Allocations
                                    </div>
                                    <table className="w-full text-xs border-collapse">
                                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold text-[11px] uppercase">
                                            <tr>
                                                <th className="py-2 px-3 text-left">Service / Procedure</th>
                                                <th className="py-2 px-3 text-right">Fee</th>
                                                <th className="py-2 px-3 text-right">Paid</th>
                                                <th className="py-2 px-3 text-right">Balance</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-150">
                                            {receipt.service_allocations.map((svc, idx) => (
                                                <tr key={idx} className="hover:bg-slate-50/50">
                                                    <td className="py-2 px-3">
                                                        <div className="font-medium text-slate-800">
                                                            {svc.tooth_number ? `[T#${svc.tooth_number}] ` : ''}
                                                            {svc.procedure_name}
                                                        </div>
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-sans tabular-nums text-slate-700">
                                                        {formatPeso(svc.net_fee)}
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-sans tabular-nums text-emerald-700 font-semibold">
                                                        {formatPeso(svc.paid_amount)}
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-sans tabular-nums text-slate-600">
                                                        {formatPeso(svc.remaining_balance)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            {receipt.package_allocations && receipt.package_allocations.length > 0 && (
                                <div className="border border-indigo-200 rounded-xl overflow-hidden" data-testid="receipt-package-allocations">
                                    <div className="px-3 py-1.5 bg-indigo-50/80 border-b border-indigo-200 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
                                        Package Allocations
                                    </div>
                                    <table className="w-full text-xs border-collapse">
                                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold text-[11px] uppercase">
                                            <tr>
                                                <th className="py-2 px-3 text-left">Package</th>
                                                <th className="py-2 px-3 text-right">Paid</th>
                                                <th className="py-2 px-3 text-right">Remaining</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-150">
                                            {receipt.package_allocations.map((pkg, idx) => (
                                                <tr key={idx} className="hover:bg-slate-50/50">
                                                    <td className="py-2 px-3">
                                                        <div className="font-medium text-slate-800">{pkg.package_name}</div>
                                                        {pkg.remarks && (
                                                            <div className="text-[11px] text-slate-500">{pkg.remarks}</div>
                                                        )}
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-sans tabular-nums text-emerald-700 font-semibold">
                                                        {formatPeso(pkg.amount_paid)}
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-sans tabular-nums text-slate-600">
                                                        {formatPeso(pkg.remaining_balance)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    ) : receipt?.items && receipt.items.length > 0 ? (
                        <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <table className="w-full text-xs border-collapse">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold text-[11px] uppercase">
                                    <tr>
                                        <th className="py-2 px-3 text-left">Procedure</th>
                                        <th className="py-2 px-3 text-right">Fee</th>
                                        <th className="py-2 px-3 text-right">Paid</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-150">
                                    {receipt.items.map((item, idx) => (
                                        <tr key={idx} className="hover:bg-slate-50/50">
                                            <td className="py-2 px-3">
                                                <div className="font-medium text-slate-800">
                                                    {item.tooth_number ? `[T#${item.tooth_number}] ` : ''}
                                                    {item.procedure_name}
                                                </div>
                                            </td>
                                            <td className="py-2 px-3 text-right font-sans tabular-nums text-slate-700">
                                                {formatPeso(item.net_fee)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-sans tabular-nums text-emerald-700 font-semibold">
                                                {formatPeso(item.paid_amount)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : null}

                    {/* Financial Summary */}
                    <div className="print-totals-block print-avoid-break space-y-1.5 pt-2 border-t border-slate-200 text-xs">
                        <div className="flex justify-between text-slate-600">
                            <span>VAT-Exempt Sales (Medical / Dental):</span>
                            <span className="font-sans tabular-nums">{formatPeso(receipt?.total_billed ?? 0)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                            <span>Value Added Tax (12%):</span>
                            <span className="font-sans tabular-nums">{formatPeso(0)}</span>
                        </div>
                        <div className="flex justify-between text-slate-700 pt-1 border-t border-slate-100">
                            <span>Total Billed:</span>
                            <span className="font-sans tabular-nums font-semibold">{formatPeso(receipt?.total_billed ?? 0)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-slate-900 text-sm">
                            <span>Amount Paid Today:</span>
                            <span className="font-sans tabular-nums text-emerald-700" data-testid="receipt-total-collected">
                                {formatPeso(receipt?.total_collected ?? receipt?.total_paid ?? 0)}
                            </span>
                        </div>
                        {(receipt?.remaining_service_balance ?? 0) > 0 && (
                            <div className="flex justify-between font-semibold text-rose-600 pt-1 border-t border-dashed border-slate-200">
                                <span>Remaining Service Balance:</span>
                                <span className="font-sans tabular-nums">{formatPeso(receipt?.remaining_service_balance ?? 0)}</span>
                            </div>
                        )}
                        {(receipt?.remaining_package_balance ?? 0) > 0 && (
                            <div className="flex justify-between font-semibold text-indigo-700 pt-1 border-t border-dashed border-slate-200">
                                <span>Remaining Package Balance:</span>
                                <span className="font-sans tabular-nums">{formatPeso(receipt?.remaining_package_balance ?? 0)}</span>
                            </div>
                        )}
                        {(receipt?.balance_due ?? 0) > 0 &&
                         receipt?.remaining_service_balance === undefined &&
                         receipt?.remaining_package_balance === undefined && (
                            <div className="flex justify-between font-semibold text-rose-600 pt-1 border-t border-dashed border-slate-200">
                                <span>Remaining Balance Due:</span>
                                <span className="font-sans tabular-nums">{formatPeso(receipt?.balance_due ?? 0)}</span>
                            </div>
                        )}
                    </div>

                    {/* Follow-up Note */}
                    {followUpInfo && (
                        <div className="print-avoid-break p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800">
                            <strong>Follow-Up Appointment Scheduled:</strong> {followUpInfo.appointment_day}
                            {followUpInfo.notes ? ` (${followUpInfo.notes})` : ''}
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
                </div>

                {/* Footer Buttons (Legacy V1 Parity: Print & Email — Hidden in Print) */}
                <div className="no-print print:hidden px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handlePrint}
                            className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                        >
                            <i className="bi bi-printer text-slate-600" aria-hidden="true" />
                            <span>Print Receipt</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleEmailReceipt}
                            disabled={isSendingEmail}
                            className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-xs disabled:opacity-60"
                        >
                            <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                            </svg>
                            <span>{isSendingEmail ? 'Sending...' : 'Email Receipt'}</span>
                        </button>
                    </div>

                    {emailStatus && (
                        <div
                            role={emailStatus.ok ? 'status' : 'alert'}
                            data-testid="visit-receipt-email-status"
                            className={`w-full text-xs font-medium px-3 py-1.5 rounded-lg border ${
                                emailStatus.ok
                                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                    : 'text-rose-700 bg-rose-50 border-rose-200'
                            }`}
                        >
                            {emailStatus.message}
                        </div>
                    )}

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 transition-colors"
                        >
                            Close
                        </button>
                        <Link
                            href="/app/dcc?auto_call=1"
                            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-xs"
                        >
                            <span>Return to DCC →</span>
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
};
