import React, { useState } from 'react';
import { Head, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import type { SharedInertiaProps } from '@/types/inertia';
import axios from 'axios';

export interface InvoiceItem {
    id: number;
    item_type: string;
    description: string;
    tooth_number: string | null;
    quantity: number;
    unit_price: number;
    discount_amount: number;
    line_total: number;
}

export interface InvoicePayment {
    id: number;
    receipt_number: string;
    amount: number;
    payment_method: string;
    reference_number: string | null;
    status: string;
    payment_date: string | null;
}

export interface InvoiceData {
    id: number;
    invoice_number: string;
    patient_id: number;
    patient_name: string;
    patient_email: string | null;
    patient_phone: string | null;
    doctor_id: number | null;
    doctor_name: string;
    branch_id: number;
    branch_name: string;
    subtotal: number;
    tax: number;
    total: number;
    total_paid: number;
    balance_due: number;
    payment_status: 'paid' | 'unpaid' | 'partial' | 'partially_paid' | string;
    invoice_status: string;
    issued_at: string | null;
    due_date: string | null;
    items: InvoiceItem[];
    payments: InvoicePayment[];
}

interface InvoiceShowProps {
    invoice: InvoiceData;
    auth?: any;
    tenant?: any;
    branch?: any;
    navigation?: any;
    isReadOnly?: boolean;
    canRecordPayment?: boolean;
}

export default function InvoiceShow({
    invoice: initialInvoice,
    auth,
    tenant,
    branch,
    navigation,
    isReadOnly,
    canRecordPayment,
}: InvoiceShowProps) {
    const { props: sharedProps } = usePage<SharedInertiaProps>();
    const effectiveAccess = sharedProps.effectiveAccess ?? navigation?.effective_access ?? null;
    const resolvedReadOnly = Boolean(
        isReadOnly ??
            effectiveAccess?.is_read_only ??
            navigation?.is_read_only ??
            false
    );
    const allowRecordPayment = !resolvedReadOnly && (canRecordPayment ?? effectiveAccess?.actions?.canRecordPayment ?? true);
    const [invoice, setInvoice] = useState<InvoiceData>(initialInvoice);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [amount, setAmount] = useState<string>(String(initialInvoice.balance_due || 0));
    const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'gcash' | 'bank_transfer' | 'other'>('cash');
    const [referenceNumber, setReferenceNumber] = useState('');
    const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const isFullyPaid = (invoice.payment_status === 'paid' || invoice.balance_due <= 0);
    const isPartiallyPaid = !isFullyPaid && (invoice.payment_status === 'partial' || invoice.payment_status === 'partially_paid');

    const handleRecordPayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting || isFullyPaid) return;

        setIsSubmitting(true);
        setErrorMessage(null);
        setActionMessage(null);

        try {
            const res = await axios.post(`/app/billing/invoices/${invoice.id}/payments`, {
                amount: parseFloat(amount),
                payment_method: paymentMethod,
                reference_number: referenceNumber.trim() || undefined,
                notes: notes.trim() || undefined,
            });

            if (res.data?.success) {
                setInvoice(res.data.invoice);
                setAmount(String(res.data.invoice?.balance_due ?? 0));
                setActionMessage(res.data.message || 'Payment recorded successfully.');
                setIsPaymentModalOpen(false);
                setReferenceNumber('');
                setNotes('');
            } else {
                setErrorMessage(res.data?.message || 'Failed to record payment.');
            }
        } catch (err: any) {
            setErrorMessage(err.response?.data?.message || err.message || 'Error recording payment.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            navigation={navigation}
            activeSection="billing"
        >
            <Head title={`Invoice #${invoice.invoice_number}`} />

            <PageHeader
                eyebrow={`Billing & POS · ${invoice.branch_name}`}
                title={`Invoice #${invoice.invoice_number}`}
                subtitle={`Patient: ${invoice.patient_name} · Attending Dentist: ${invoice.doctor_name}`}
                badge={
                    <span
                        data-testid="invoice-status-badge"
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                            isFullyPaid
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isPartiallyPaid
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-rose-100 text-rose-800 border border-rose-300'
                        }`}
                    >
                        {isFullyPaid ? 'Paid' : isPartiallyPaid ? 'Partially Paid' : 'Unpaid'}
                    </span>
                }
                actions={
                    <div className="flex items-center gap-2">
                        {!isFullyPaid && allowRecordPayment && (
                            <button
                                type="button"
                                data-testid="open-payment-modal-btn"
                                onClick={() => {
                                    setAmount(String(invoice.balance_due));
                                    setIsPaymentModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition"
                            >
                                <i className="bi bi-cash-coin" />
                                <span>Record Payment</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition"
                        >
                            <i className="bi bi-printer" />
                            <span>Print Receipt</span>
                        </button>
                    </div>
                }
            />

            <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
                {actionMessage && (
                    <AlertBanner tone="success" title="Payment Recorded">
                        {actionMessage}
                    </AlertBanner>
                )}
                {errorMessage && (
                    <AlertBanner tone="danger" title="Payment Notice">
                        {errorMessage}
                    </AlertBanner>
                )}

                {/* Financial Summary Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
                        <span className="text-xs uppercase font-bold text-slate-400 block tracking-wider">Total Billed</span>
                        <span data-testid="invoice-total" className="text-2xl font-black text-slate-900 mt-1 block">
                            ₱{Number(invoice.total).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
                        <span className="text-xs uppercase font-bold text-slate-400 block tracking-wider">Total Paid</span>
                        <span data-testid="invoice-total-paid" className="text-2xl font-black text-emerald-600 mt-1 block">
                            ₱{Number(invoice.total_paid).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
                        <span className="text-xs uppercase font-bold text-slate-400 block tracking-wider">Balance Due</span>
                        <span
                            data-testid="invoice-balance-due"
                            className={`text-2xl font-black mt-1 block ${
                                isFullyPaid ? 'text-slate-400' : 'text-rose-600'
                            }`}
                        >
                            ₱{Number(invoice.balance_due).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                    </div>
                </div>

                {/* Itemized Procedures */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                            Itemized Clinical Procedures
                        </h3>
                        <span className="text-xs text-slate-500 font-mono">
                            {invoice.items.length} Procedure{invoice.items.length === 1 ? '' : 's'}
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Tooth #</th>
                                    <th className="py-3 px-4">Procedure Description</th>
                                    <th className="py-3 px-4 text-center">Qty</th>
                                    <th className="py-3 px-4 text-right">Unit Price</th>
                                    <th className="py-3 px-4 text-right">Discount</th>
                                    <th className="py-3 px-4 text-right">Line Total</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {invoice.items.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-6 text-center text-slate-400 italic">
                                            No procedure items attached.
                                        </td>
                                    </tr>
                                ) : (
                                    invoice.items.map((item) => (
                                        <tr key={item.id} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-mono font-semibold text-slate-700">
                                                {item.tooth_number ? `Tooth #${item.tooth_number}` : '—'}
                                            </td>
                                            <td className="py-3 px-4 font-medium text-slate-900">
                                                {item.description}
                                            </td>
                                            <td className="py-3 px-4 text-center font-mono">{item.quantity}</td>
                                            <td className="py-3 px-4 text-right font-mono text-slate-600">
                                                ₱{Number(item.unit_price).toFixed(2)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono text-slate-500">
                                                ₱{Number(item.discount_amount).toFixed(2)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                                                ₱{Number(item.line_total).toFixed(2)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Recorded Payments History */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                            Settlement &amp; Payment Ledger
                        </h3>
                        <span className="text-xs text-slate-500 font-mono">
                            {invoice.payments.length} Transaction{invoice.payments.length === 1 ? '' : 's'}
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Receipt #</th>
                                    <th className="py-3 px-4">Tender Method</th>
                                    <th className="py-3 px-4">Reference</th>
                                    <th className="py-3 px-4">Recorded At</th>
                                    <th className="py-3 px-4 text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {invoice.payments.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="py-6 text-center text-slate-400 italic">
                                            No payment transactions recorded yet.
                                        </td>
                                    </tr>
                                ) : (
                                    invoice.payments.map((pmt) => (
                                        <tr key={pmt.id} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-mono font-bold text-blue-700">
                                                {pmt.receipt_number}
                                            </td>
                                            <td className="py-3 px-4 capitalize font-semibold text-slate-800">
                                                {pmt.payment_method.replace('_', ' ')}
                                            </td>
                                            <td className="py-3 px-4 font-mono text-slate-500">
                                                {pmt.reference_number || '—'}
                                            </td>
                                            <td className="py-3 px-4 text-slate-600">
                                                {pmt.payment_date ? new Date(pmt.payment_date).toLocaleString() : '—'}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono font-black text-emerald-600">
                                                ₱{Number(pmt.amount).toFixed(2)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Payment Modal */}
            {isPaymentModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    data-testid="record-payment-modal"
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="text-base font-bold text-slate-900">
                                Record Clinical Payment
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsPaymentModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 p-1"
                            >
                                <i className="bi bi-x-lg text-sm" />
                            </button>
                        </div>

                        <form onSubmit={handleRecordPayment} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Payment Amount (₱)
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    max={invoice.balance_due}
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    data-testid="payment-amount-input"
                                    className="w-full px-3 py-2 text-sm font-mono font-bold rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-600 focus:outline-none"
                                    required
                                />
                                <span className="text-[11px] text-slate-400 mt-1 block">
                                    Outstanding balance: ₱{Number(invoice.balance_due).toFixed(2)}
                                </span>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Tender Method
                                </label>
                                <select
                                    value={paymentMethod}
                                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                                    data-testid="payment-method-select"
                                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-600 focus:outline-none bg-white"
                                >
                                    <option value="cash">Cash (Direct Counter Settlement)</option>
                                    <option value="card">Credit / Debit Card Terminal</option>
                                    <option value="gcash">Maya / GCash Digital POS</option>
                                    <option value="bank_transfer">Direct Bank Wire / Instapay</option>
                                    <option value="other">HMO / Corporate Insurance</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Terminal / Reference # (Optional)
                                </label>
                                <input
                                    type="text"
                                    placeholder="e.g. TR-99824 / Maya Auth Code"
                                    value={referenceNumber}
                                    onChange={(e) => setReferenceNumber(e.target.value)}
                                    data-testid="payment-reference-input"
                                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-600 focus:outline-none"
                                />
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsPaymentModalOpen(false)}
                                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting || parseFloat(amount) <= 0}
                                    data-testid="submit-payment-btn"
                                    className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs disabled:opacity-50"
                                >
                                    {isSubmitting ? 'Recording...' : 'Confirm Payment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}
