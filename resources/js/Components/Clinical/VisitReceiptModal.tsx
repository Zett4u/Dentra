import React, { useEffect, useState } from 'react';
import { Link } from '@inertiajs/react';
import axios from 'axios';
import { extractAxiosError } from '@/lib/httpErrors';

export interface VisitReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    visitId?: number;
    clinicName?: string;
    receipt: {
        receipt_number: string;
        invoice_id?: number;
        visit_id?: number;
        receipt_date: string;
        patient_name: string;
        doctor_name: string;
        total_billed: number;
        total_paid: number;
        balance_due: number;
        payment_status: string;
        items: Array<{
            tooth_number: string | null;
            procedure_name: string;
            base_fee: number;
            discount_amount: number;
            net_fee: number;
            paid_amount: number;
            balance: number;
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
        if (!targetVisitId) {
            setEmailStatus({ ok: false, message: 'Encounter visit ID not available.' });
            return;
        }

        setIsSendingEmail(true);
        setEmailStatus(null);
        try {
            const res = await axios.post(`/app/clinical/encounters/${targetVisitId}/receipt/send`);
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
            className="fixed inset-0 z-[1110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cwReceiptModalTitle"
        >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-y-auto max-h-[90vh] flex flex-col my-8 animate-in fade-in duration-200">
                {/* Printable Receipt Section */}
                <div id="printableReceiptArea" className="p-6 space-y-4">
                    {/* Header */}
                    <div className="text-center border-b border-slate-200 pb-4">
                        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-teal-50 text-[#0d9488] font-black text-sm mb-2">
                            {(clinicName || 'D').charAt(0).toUpperCase()}
                        </div>
                        <h2 id="cwReceiptModalTitle" className="text-base font-bold text-slate-900 tracking-tight">
                            {clinicName || 'Dental Clinic'}
                        </h2>
                        <p className="text-xs text-slate-500">Official Payment Receipt & Clinical Summary</p>
                        {receipt?.receipt_number && (
                            <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 bg-slate-100 rounded-lg text-xs font-mono font-bold text-slate-800">
                                <span className="text-[10px] uppercase text-slate-400 font-sans font-normal">Receipt / Invoice #</span>
                                <span>{receipt.receipt_number}</span>
                            </div>
                        )}
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block">Patient</span>
                            <span className="font-semibold text-slate-800">{receipt?.patient_name || 'Patient'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block">Attending Dentist</span>
                            <span className="font-semibold text-slate-800">{receipt?.doctor_name || 'Attending Dentist'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block">Date & Time</span>
                            <span className="text-slate-700">{receipt?.receipt_date || new Date().toLocaleString()}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block">Payment Status</span>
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

                    {/* Procedure Breakdown Table */}
                    {receipt?.items && receipt.items.length > 0 && (
                        <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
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
                                            <td className="py-2 px-3 text-right font-mono text-slate-700">
                                                ₱{item.net_fee.toFixed(2)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-emerald-700 font-semibold">
                                                ₱{item.paid_amount.toFixed(2)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Financial Summary */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-200 text-xs">
                        <div className="flex justify-between text-slate-600">
                            <span>Total Billed:</span>
                            <span className="font-mono">₱{(receipt?.total_billed ?? 0).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-slate-900 text-sm">
                            <span>Amount Paid Today:</span>
                            <span className="font-mono text-emerald-700">₱{(receipt?.total_paid ?? 0).toFixed(2)}</span>
                        </div>
                        {(receipt?.balance_due ?? 0) > 0 && (
                            <div className="flex justify-between font-semibold text-rose-600 pt-1 border-t border-dashed border-slate-200">
                                <span>Remaining Balance Due:</span>
                                <span className="font-mono">₱{receipt?.balance_due.toFixed(2)}</span>
                            </div>
                        )}
                    </div>

                    {/* Follow-up Note */}
                    {followUpInfo && (
                        <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800">
                            <strong>Follow-Up Appointment Scheduled:</strong> {followUpInfo.appointment_day}
                            {followUpInfo.notes ? ` (${followUpInfo.notes})` : ''}
                        </div>
                    )}
                </div>

                {/* Footer Buttons (Legacy V1 Parity: Print & Email) */}
                <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handlePrint}
                            className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-xs"
                        >
                            <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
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
                            href="/app/dcc"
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
