import React, { useState } from 'react';
import type { PatientProfileRecord, PatientProfileBillingRow } from '@/types/inertia';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { Modal } from '@/Components/ui/Modal';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { formatPeso } from '@/lib/formatPeso';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';

export interface BillingTabProps {
    patient: PatientProfileRecord;
    isReadOnly?: boolean;
    onRefreshPatient?: () => void;
}

export const BillingTab: React.FC<BillingTabProps> = ({
    patient,
    isReadOnly = false,
    onRefreshPatient,
}) => {
    const billingRows = patient.billing || [];
    const billingTotals = patient.billing_totals || {
        subtotal: 0,
        discount: 0,
        total: 0,
        paid: 0,
        balance_due: 0,
    };

    // Feedback notices
    const [actionNotice, setActionNotice] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    // POS Payment Modal State
    const [paymentModalInvoice, setPaymentModalInvoice] = useState<PatientProfileBillingRow | null>(null);
    const [paymentAmount, setPaymentAmount] = useState<string>('');
    const [paymentMethod, setPaymentMethod] = useState<string>('cash');
    const [paymentRefNumber, setPaymentRefNumber] = useState<string>('');
    const [paymentNotes, setPaymentNotes] = useState<string>('');
    const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

    // Void Invoice Modal State
    const [voidModalInvoice, setVoidModalInvoice] = useState<PatientProfileBillingRow | null>(null);
    const [voidReason, setVoidReason] = useState<string>('');
    const [isSubmittingVoid, setIsSubmittingVoid] = useState(false);

    // Email Receipt State
    const [emailingInvoiceId, setEmailingInvoiceId] = useState<number | null>(null);

    // Selected Invoice for Details Modal
    const [detailInvoice, setDetailInvoice] = useState<PatientProfileBillingRow | null>(null);

    const getCsrfHeaders = (): Record<string, string> => {
        const token = getCsrfToken();
        return {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { 'X-CSRF-TOKEN': token } : {}),
        };
    };

    const handleOpenPaymentModal = (invoice: PatientProfileBillingRow) => {
        setPaymentModalInvoice(invoice);
        setPaymentAmount(String(invoice.balance_due > 0 ? invoice.balance_due : ''));
        setPaymentMethod('cash');
        setPaymentRefNumber('');
        setPaymentNotes('');
        setActionError(null);
    };

    const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!paymentModalInvoice) return;
        setIsSubmittingPayment(true);
        setActionError(null);

        const idempotencyKey = `pos-${paymentModalInvoice.id}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

        try {
            const res = await fetch(`/app/billing/invoices/${paymentModalInvoice.id}/payments`, {
                method: 'POST',
                headers: {
                    ...getCsrfHeaders(),
                    'Idempotency-Key': idempotencyKey,
                },
                body: JSON.stringify({
                    amount: parseFloat(paymentAmount),
                    payment_method: paymentMethod,
                    reference_number: paymentRefNumber || undefined,
                    notes: paymentNotes || undefined,
                    reason: 'Patient Records Workspace Settlement',
                    idempotency_key: idempotencyKey,
                }),
            });

            const parsed = await safeJson<{ message?: string; transaction?: { payment_number: string } }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Payment failed (${parsed.status})`);
            }

            const paymentNumber = parsed.data?.transaction?.payment_number;
            setActionNotice(
                parsed.data?.message ||
                    `Payment of ${formatPeso(parseFloat(paymentAmount))} recorded successfully! Reference: ${paymentNumber || 'Done'}`
            );
            setPaymentModalInvoice(null);
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error recording payment.');
        } finally {
            setIsSubmittingPayment(false);
        }
    };

    const handleVoidSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!voidModalInvoice) return;
        setIsSubmittingVoid(true);
        setActionError(null);

        try {
            const res = await fetch(`/app/billing/invoices/${voidModalInvoice.id}/void`, {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: JSON.stringify({
                    reason: voidReason,
                    action_type: 'void',
                }),
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed to void invoice (${parsed.status})`);
            }

            setActionNotice(parsed.data?.message || `Invoice #${voidModalInvoice.invoice_number} voided successfully.`);
            setVoidModalInvoice(null);
            setVoidReason('');
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error voiding invoice.');
        } finally {
            setIsSubmittingVoid(false);
        }
    };

    const handleEmailReceipt = async (invoiceId: number) => {
        setEmailingInvoiceId(invoiceId);
        setActionNotice(null);
        setActionError(null);

        try {
            const res = await fetch(`/app/billing/invoices/${invoiceId}/email-receipt`, {
                method: 'POST',
                headers: getCsrfHeaders(),
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed to email receipt (${parsed.status})`);
            }

            setActionNotice(parsed.data?.message || 'Official receipt emailed to patient successfully.');
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error emailing receipt.');
        } finally {
            setEmailingInvoiceId(null);
        }
    };

    const columns: DataTableColumn<PatientProfileBillingRow>[] = [
        {
            key: 'invoice_number',
            header: 'Invoice #',
            kind: 'text',
            render: (inv) => (
                <div>
                    <span className="font-mono font-bold text-xs text-slate-900 block">
                        {inv.invoice_number}
                    </span>
                    <span className="text-[11px] text-slate-400">
                        {inv.issued_at}
                    </span>
                </div>
            ),
        },
        {
            key: 'visit',
            header: 'Encounter',
            kind: 'text',
            render: (inv) => (
                inv.visit_id ? (
                    <a
                        href={`/app/clinical/encounters/${inv.visit_id}`}
                        className="text-xs font-semibold text-[#354a78] hover:underline"
                    >
                        Visit #{inv.visit_id}
                    </a>
                ) : (
                    <span className="text-xs text-slate-400">Standalone / Pkg</span>
                )
            ),
        },
        {
            key: 'total',
            header: 'Total Amount',
            kind: 'currency',
            render: (inv) => (
                <div className="font-mono">
                    <span className="font-bold text-slate-900 text-xs block">
                        {formatPeso(inv.total_amount)}
                    </span>
                    {inv.discount_amount > 0 && (
                        <span className="text-[10px] text-amber-600 block">
                            Disc: -{formatPeso(inv.discount_amount)}
                        </span>
                    )}
                </div>
            ),
        },
        {
            key: 'paid',
            header: 'Amount Paid',
            kind: 'currency',
            render: (inv) => (
                <span className="font-mono font-semibold text-emerald-700 text-xs">
                    {formatPeso(inv.amount_paid)}
                </span>
            ),
        },
        {
            key: 'balance',
            header: 'Balance Due',
            kind: 'currency',
            render: (inv) => (
                <span className={`font-mono font-bold text-xs ${inv.balance_due > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                    {formatPeso(inv.balance_due)}
                </span>
            ),
        },
        {
            key: 'status',
            header: 'Status',
            kind: 'status',
            render: (inv) => (
                <div className="space-y-1">
                    <StatusBadge
                        status={
                            inv.payment_status === 'paid'
                                ? 'active'
                                : inv.payment_status === 'partial'
                                ? 'pending'
                                : inv.invoice_status === 'void' || inv.payment_status === 'void'
                                ? 'archived'
                                : 'draft'
                        }
                    >
                        {inv.payment_status.toUpperCase()}
                    </StatusBadge>
                    {inv.invoice_status === 'void' && (
                        <span className="block text-[9px] font-bold uppercase text-rose-700 bg-rose-50 px-1 rounded text-center">
                            VOIDED
                        </span>
                    )}
                </div>
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            render: (inv) => {
                const isVoid = inv.invoice_status === 'void' || inv.payment_status === 'void';
                const hasBalance = inv.balance_due > 0.001;

                return (
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                            type="button"
                            onClick={() => setDetailInvoice(inv)}
                            className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#354a78] text-xs font-semibold"
                            title="View Invoice Breakdown"
                        >
                            <i className="bi bi-file-earmark-text" />
                        </button>

                        {!isReadOnly && !isVoid && hasBalance && (
                            <button
                                type="button"
                                onClick={() => handleOpenPaymentModal(inv)}
                                className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white hover:bg-emerald-700 text-[11px] font-bold shadow-2xs transition cursor-pointer"
                            >
                                Pay
                            </button>
                        )}

                        {!isVoid && (
                            <button
                                type="button"
                                disabled={emailingInvoiceId === inv.id}
                                onClick={() => handleEmailReceipt(inv.id)}
                                className="p-1 rounded-lg text-blue-600 hover:bg-blue-50 text-xs"
                                title="Email Official Receipt to Patient"
                            >
                                {emailingInvoiceId === inv.id ? (
                                    <i className="bi bi-arrow-repeat animate-spin" />
                                ) : (
                                    <i className="bi bi-envelope-check" />
                                )}
                            </button>
                        )}

                        {!isReadOnly && !isVoid && (
                            <button
                                type="button"
                                onClick={() => setVoidModalInvoice(inv)}
                                className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 hover:text-rose-700 text-xs"
                                title="Void Official Invoice"
                            >
                                <i className="bi bi-trash" />
                            </button>
                        )}
                    </div>
                );
            },
        },
    ];

    return (
        <div className="space-y-6" data-testid="profile-billing-tab">
            {/* Feedback Notices */}
            {actionNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between">
                    <span>{actionNotice}</span>
                    <button
                        type="button"
                        onClick={() => setActionNotice(null)}
                        className="text-emerald-700 hover:text-emerald-900"
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}
            {actionError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center justify-between">
                    <span>{actionError}</span>
                    <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="text-rose-700 hover:text-rose-900"
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}

            {/* Financial Summary Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                        Total Invoiced
                    </span>
                    <span className="font-bold text-lg text-slate-900 font-mono">
                        {formatPeso(billingTotals.total)}
                    </span>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                        Discounts Given
                    </span>
                    <span className="font-bold text-lg text-amber-700 font-mono">
                        {formatPeso(billingTotals.discount)}
                    </span>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                        Total Paid
                    </span>
                    <span className="font-bold text-lg text-emerald-700 font-mono">
                        {formatPeso(billingTotals.paid)}
                    </span>
                </div>

                <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200 shadow-2xs">
                    <span className="text-[10px] uppercase font-bold text-rose-800 block mb-1">
                        Invoice Balance Due
                    </span>
                    <span className="font-bold text-lg text-rose-900 font-mono">
                        {formatPeso(billingTotals.balance_due)}
                    </span>
                </div>
            </div>

            {/* Invoices DataTable */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <h3 className="text-base font-bold text-[#122a50] mb-0">
                            Billing & Formal Invoices
                        </h3>
                        <p className="text-xs text-slate-500 mb-0">
                            Itemized clinical invoices, official receipts, and POS multi-tender payment allocations.
                        </p>
                    </div>

                    <a
                        href="/app/billing/invoices"
                        className="text-xs font-bold text-[#354a78] hover:underline"
                    >
                        View Full Billing Center &rarr;
                    </a>
                </div>

                <DataTable
                    caption="Patient Invoices"
                    density="compact"
                    data={billingRows}
                    getRowKey={(inv) => String(inv.id)}
                    columns={columns}
                    emptyState={{
                        title: 'No Billing Invoices Found',
                        description: 'No billing invoices have been issued for this patient yet.',
                    }}
                />
            </div>

            {/* POS Payment Recording Modal */}
            <Modal
                isOpen={Boolean(paymentModalInvoice)}
                onClose={() => setPaymentModalInvoice(null)}
                title="Record POS Payment"
                subtitle={`Invoice #${paymentModalInvoice?.invoice_number} &middot; Balance Due: ${formatPeso(paymentModalInvoice?.balance_due || 0)}`}
                size="md"
            >
                <form id="record-payment-form" onSubmit={handleRecordPaymentSubmit} className="space-y-4">
                    <InputField
                        id="payment-amount"
                        label="Payment Amount (PHP) *"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={paymentModalInvoice?.balance_due ? String(paymentModalInvoice.balance_due) : undefined}
                        value={paymentAmount}
                        onChange={(e) => setPaymentAmount(e.target.value)}
                        required
                    />

                    <SelectField
                        id="payment-method"
                        label="Payment Method / Tender *"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        options={[
                            { value: 'cash', label: 'Cash (PHP)' },
                            { value: 'card', label: 'Credit / Debit Card' },
                            { value: 'gcash', label: 'GCash e-Wallet' },
                            { value: 'bank_transfer', label: 'Bank Transfer' },
                            { value: 'other', label: 'Other / Cheque' },
                        ]}
                        required
                    />

                    <InputField
                        id="payment-ref"
                        label="Reference / Transaction Number"
                        placeholder="e.g. GCash Ref #, Card Auth Code, Bank Trace"
                        value={paymentRefNumber}
                        onChange={(e) => setPaymentRefNumber(e.target.value)}
                    />

                    <InputField
                        id="payment-notes"
                        label="Payment Notes (Optional)"
                        placeholder="Front desk remarks"
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                    />

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setPaymentModalInvoice(null)}
                            disabled={isSubmittingPayment}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSubmittingPayment}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                        >
                            {isSubmittingPayment ? 'Processing...' : 'Submit Payment'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Void Invoice Reason Modal */}
            <Modal
                isOpen={Boolean(voidModalInvoice)}
                onClose={() => setVoidModalInvoice(null)}
                title="Void Official Invoice"
                subtitle={`Invoice #${voidModalInvoice?.invoice_number} (Amount: ${formatPeso(voidModalInvoice?.total_amount || 0)})`}
                size="md"
            >
                <form id="void-invoice-form" onSubmit={handleVoidSubmit} className="space-y-4">
                    <p className="text-xs text-rose-800 bg-rose-50 p-3 rounded-xl border border-rose-200">
                        <strong>Warning:</strong> Voiding this invoice will revert linked treatment ledger and package installment balances under strict audit tracking. This action cannot be undone.
                    </p>

                    <InputField
                        id="void-reason"
                        label="Mandatory Reason for Voiding *"
                        placeholder="e.g. Entered incorrect procedure pricing, patient requested re-billing"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        required
                    />

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setVoidModalInvoice(null)}
                            disabled={isSubmittingVoid}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSubmittingVoid || voidReason.trim().length < 5}
                            className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                        >
                            {isSubmittingVoid ? 'Voiding...' : 'Confirm Void Invoice'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Invoice Detail Breakdown Modal */}
            <Modal
                isOpen={Boolean(detailInvoice)}
                onClose={() => setDetailInvoice(null)}
                title={`Invoice Details & Breakdown`}
                subtitle={detailInvoice ? `Official Invoice #${detailInvoice.invoice_number}` : ''}
                size="lg"
            >
                {detailInvoice && (
                    <div className="space-y-4 text-xs">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Subtotal</span>
                                <span className="font-mono font-bold text-slate-800">{formatPeso(detailInvoice.subtotal)}</span>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Discount</span>
                                <span className="font-mono font-bold text-amber-700">-{formatPeso(detailInvoice.discount_amount)}</span>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Due</span>
                                <span className="font-mono font-bold text-slate-900">{formatPeso(detailInvoice.total_amount)}</span>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Amount Paid</span>
                                <span className="font-mono font-bold text-emerald-700">{formatPeso(detailInvoice.amount_paid)}</span>
                            </div>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                            <p className="text-slate-600 mb-0">
                                <strong>Date Issued:</strong> {detailInvoice.issued_at}
                            </p>
                            <p className="text-slate-600 mb-0">
                                <strong>Payment Status:</strong>{' '}
                                <span className="font-bold uppercase">{detailInvoice.payment_status}</span>
                            </p>
                            {detailInvoice.visit_id && (
                                <p className="text-slate-600 mb-0">
                                    <strong>Linked Visit:</strong> #{detailInvoice.visit_id}
                                </p>
                            )}
                        </div>

                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                            <a
                                href={detailInvoice.invoice_url}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3.5 py-1.5 rounded-xl bg-[#354a78] text-white font-bold text-xs hover:bg-[#122a50] transition inline-flex items-center gap-1.5"
                            >
                                <i className="bi bi-box-arrow-up-right" />
                                <span>Open Printable Document</span>
                            </a>
                            <button
                                type="button"
                                onClick={() => setDetailInvoice(null)}
                                className="px-3.5 py-1.5 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50 text-xs"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
};
