import React, { useEffect, useState } from 'react';
import { Head, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { BirOfficialReceiptDocument } from '@/Components/Billing/BirOfficialReceiptDocument';
import type { SharedInertiaProps } from '@/types/inertia';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';
import { formatClinicDateTime } from '@/lib/clinicTimezone';
import axios from 'axios';

export interface InvoiceItem {
    id: number;
    item_type?: string;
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
    status?: string;
    payment_date: string | null;
    recorded_by?: string | null;
}

export interface InvoiceData {
    id: number;
    invoice_number: string;
    patient_id: number;
    patient_chart_number?: string | null;
    patient_name: string;
    patient_email: string | null;
    patient_phone: string | null;
    patient_address?: string | null;
    patient_tin?: string | null;
    senior_pwd_id?: string | null;
    doctor_id: number | null;
    doctor_name: string;
    branch_id: number;
    branch_name: string;
    branch_address?: string | null;
    branch_phone?: string | null;
    branch_email?: string | null;
    clinic_tin?: string | null;
    tax_status?: 'vat' | 'non_vat' | string | null;
    subtotal: number;
    discount_amount?: number | null;
    tax: number;
    tax_amount?: number | null;
    total: number;
    total_amount?: number | null;
    total_paid: number;
    amount_paid?: number | null;
    balance_due: number;
    payment_status: 'paid' | 'unpaid' | 'partial' | 'partially_paid' | string;
    invoice_status: string;
    issued_at: string | null;
    due_date: string | null;
    notes?: string | null;
    items: InvoiceItem[];
    payments: InvoicePayment[];
}

export interface ResolvedInvoiceFinancials {
    subtotal: number;
    discountAmount: number;
    tax: number;
    total: number;
    totalPaid: number;
    balanceDue: number;
}

function toFiniteNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
        return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Normalize invoice financial totals across canonical backend serializer fields
 * (`total`, `total_amount`, `total_paid`, `amount_paid`, `balance_due`, `tax`, `tax_amount`)
 * without overriding backend-authoritative values when explicitly supplied.
 */
export function resolveInvoiceFinancials(invoice: Partial<InvoiceData> | null | undefined): ResolvedInvoiceFinancials {
    const subtotal = toFiniteNumber(invoice?.subtotal) ?? 0;
    const tax = toFiniteNumber(invoice?.tax_amount) ?? toFiniteNumber(invoice?.tax) ?? 0;
    const total = toFiniteNumber(invoice?.total_amount) ?? toFiniteNumber(invoice?.total) ?? 0;
    const totalPaid = toFiniteNumber(invoice?.amount_paid) ?? toFiniteNumber(invoice?.total_paid) ?? 0;
    const explicitBalance = toFiniteNumber(invoice?.balance_due);
    const balanceDue = explicitBalance !== null ? explicitBalance : Math.max(0, total - totalPaid);

    const explicitDiscount = toFiniteNumber(invoice?.discount_amount);
    const itemDiscounts = Array.isArray(invoice?.items)
        ? invoice.items.reduce((sum, item) => sum + (toFiniteNumber(item?.discount_amount) ?? 0), 0)
        : 0;
    const discountAmount = explicitDiscount !== null && explicitDiscount > 0 ? explicitDiscount : itemDiscounts;

    return {
        subtotal,
        discountAmount,
        tax,
        total,
        totalPaid,
        balanceDue,
    };
}

interface InvoiceShowProps {
    invoice: InvoiceData;
    auth?: any;
    tenant?: any;
    branch?: any;
    navigation?: any;
    isReadOnly?: boolean;
    canRecordPayment?: boolean;
    canVoidInvoice?: boolean;
}

export default function InvoiceShow({
    invoice: initialInvoice,
    auth,
    tenant,
    branch,
    navigation,
    isReadOnly,
    canRecordPayment,
    canVoidInvoice,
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
    const allowVoidInvoice = !resolvedReadOnly && (canVoidInvoice ?? effectiveAccess?.actions?.canVoid ?? true);

    const [invoice, setInvoice] = useState<InvoiceData>(initialInvoice);
    const [showBirPreview, setShowBirPreview] = useState(false);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [isVoidModalOpen, setIsVoidModalOpen] = useState(false);
    const [voidReason, setVoidReason] = useState('');
    const [voidActionType, setVoidActionType] = useState<'void' | 'refund'>('void');
    const [isVoiding, setIsVoiding] = useState(false);

    const [amount, setAmount] = useState<string>(() => String(resolveInvoiceFinancials(initialInvoice).balanceDue));
    const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'gcash' | 'bank_transfer' | 'other'>('cash');
    const [referenceNumber, setReferenceNumber] = useState('');
    const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const resolvedTenant = tenant ?? sharedProps.tenant ?? null;
    const resolvedBranch = branch ?? sharedProps.branch ?? null;
    const resolvedUser = auth?.user ?? sharedProps.auth?.user ?? null;

    const isVoided = ['void', 'voided'].includes((invoice.invoice_status || '').toLowerCase());
    const {
        subtotal: safeSubtotal,
        discountAmount: totalDiscounts,
        tax: safeTax,
        total: safeTotal,
        totalPaid: safePaid,
        balanceDue: safeBalance,
    } = resolveInvoiceFinancials(invoice);
    const isCreditBalance = !isVoided && safePaid > safeTotal + 0.001;
    const isFullyPaid =
        !isVoided &&
        !isCreditBalance &&
        (safeTotal <= 0.001
            ? invoice.payment_status === 'paid' || (invoice.invoice_status || '').toLowerCase() === 'finalized'
            : safePaid >= safeTotal - 0.001 || (invoice.payment_status === 'paid' && safeBalance <= 0.001));
    const isPartiallyPaid =
        !isVoided &&
        !isFullyPaid &&
        !isCreditBalance &&
        safePaid > 0.001 &&
        (invoice.payment_status === 'partial' || invoice.payment_status === 'partially_paid' || safePaid < safeTotal);
    const isVatable = (invoice.tax_status || '').toLowerCase() === 'vat' || safeTax > 0;

    useEffect(() => {
        if (!isPaymentModalOpen && !isVoidModalOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isSubmitting && !isVoiding) {
                setIsPaymentModalOpen(false);
                setIsVoidModalOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isPaymentModalOpen, isVoidModalOpen, isSubmitting, isVoiding]);

    const handleRecordPayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting || isVoided || isFullyPaid || !allowRecordPayment) return;

        setIsSubmitting(true);
        setErrorMessage(null);
        setActionMessage(null);

        try {
            const idempotencyKey = `invshow-pos-${invoice.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const res = await axios.post(`/app/billing/invoices/${invoice.id}/payments`, {
                amount: parseFloat(amount),
                payment_method: paymentMethod,
                reference_number: referenceNumber.trim() || undefined,
                notes: notes.trim() || undefined,
                idempotency_key: idempotencyKey,
            });

            if (res.data?.success) {
                setInvoice(res.data.invoice);
                setAmount(String(resolveInvoiceFinancials(res.data.invoice).balanceDue));
                setActionMessage(res.data.message || 'Payment recorded successfully.');
                setIsPaymentModalOpen(false);
                setReferenceNumber('');
                setNotes('');
            } else {
                setErrorMessage(res.data?.message || 'Failed to record payment.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error recording payment.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleVoidInvoice = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isVoiding || isVoided || !allowVoidInvoice) return;

        setIsVoiding(true);
        setErrorMessage(null);
        setActionMessage(null);

        try {
            const res = await axios.post(`/app/billing/invoices/${invoice.id}/void`, {
                reason: voidReason.trim() || 'Voided by administrator',
                action_type: voidActionType,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Invoice voided successfully.');
                if (res.data.invoice) {
                    setInvoice(res.data.invoice);
                } else {
                    setInvoice((prev) => ({ ...prev, invoice_status: 'void' }));
                }
                setIsVoidModalOpen(false);
                setVoidReason('');
            } else {
                setErrorMessage(res.data?.message || 'Failed to void invoice.');
            }
        } catch (err: unknown) {
            setErrorMessage(extractAxiosError(err, 'Error voiding invoice.'));
        } finally {
            setIsVoiding(false);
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

            <div className="no-print print:hidden">
                <PageHeader
                    eyebrow={`Billing · ${invoice.branch_name}`}
                    title={`Invoice #${invoice.invoice_number}`}
                    subtitle={`Patient: ${invoice.patient_name} · Attending Dentist: ${invoice.doctor_name}`}
                    badge={
                        <span
                            data-testid="invoice-status-badge"
                            className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${isVoided
                                ? 'bg-slate-200 text-slate-700 border border-slate-300'
                                : isCreditBalance
                                    ? 'bg-sky-100 text-sky-800 border border-sky-300'
                                    : isFullyPaid
                                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                        : isPartiallyPaid
                                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                            : 'bg-rose-100 text-rose-800 border border-rose-300'
                                }`}
                        >
                            {isVoided ? 'Voided' : isCreditBalance ? 'Credit' : isFullyPaid ? 'Paid' : isPartiallyPaid ? 'Partially Paid' : 'Unpaid'}
                        </span>
                    }
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            {!isVoided && !isFullyPaid && allowRecordPayment && (
                                <button
                                    type="button"
                                    data-testid="open-payment-modal-btn"
                                    onClick={() => {
                                        setAmount(String(safeBalance));
                                        setIsPaymentModalOpen(true);
                                    }}
                                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] md:min-h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                                >
                                    <i className="bi bi-cash-coin" aria-hidden="true" />
                                    <span>Record Payment</span>
                                </button>
                            )}
                            <button
                                type="button"
                                data-testid="btn-toggle-bir-preview"
                                onClick={() => setShowBirPreview((prev) => !prev)}
                                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] md:min-h-9 border text-xs font-semibold rounded-xl transition cursor-pointer ${showBirPreview
                                    ? 'bg-slate-100 border-slate-300 text-[#122a50]'
                                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                                    }`}
                            >
                                <i className={`bi ${showBirPreview ? 'bi-card-list' : 'bi-file-earmark-text'}`} aria-hidden="true" />
                                <span>{showBirPreview ? 'Ledger View' : 'BIR Preview'}</span>
                            </button>
                            <button
                                type="button"
                                data-testid="btn-print-invoice"
                                onClick={() => window.print()}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-[#1b3a6b] text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                            >
                                <i className="bi bi-printer" aria-hidden="true" />
                                <span>Print Sales Invoice</span>
                            </button>
                            {allowVoidInvoice && !isVoided && (
                                <button
                                    type="button"
                                    data-testid="btn-void-invoice"
                                    onClick={() => {
                                        setVoidActionType(safePaid > 0 ? 'refund' : 'void');
                                        setVoidReason('');
                                        setIsVoidModalOpen(true);
                                    }}
                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] md:min-h-9 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl border border-rose-200 shadow-xs transition cursor-pointer"
                                >
                                    <i className="bi bi-x-circle" aria-hidden="true" />
                                    <span>Void</span>
                                </button>
                            )}
                        </div>
                    }
                />
            </div>

            {/* Authoritative BIR Sales Invoice / Official Receipt Document (Print View + Optional On-Screen Preview) */}
            <div
                className={
                    showBirPreview
                        ? 'max-w-[210mm] mx-auto my-4 sm:my-6 p-6 sm:p-8 bg-white rounded-2xl border border-slate-300 shadow-sm print:m-0 print:p-0 print:border-0 print:rounded-none print:max-w-none print:shadow-none'
                        : 'hidden print:block'
                }
            >
                <BirOfficialReceiptDocument
                    clinicName={resolvedTenant?.name}
                    clinicTin={invoice.clinic_tin}
                    taxStatus={invoice.tax_status}
                    branchName={invoice.branch_name || resolvedBranch?.name}
                    branchAddress={invoice.branch_address}
                    branchPhone={invoice.branch_phone}
                    branchEmail={invoice.branch_email}
                    invoiceNumber={invoice.invoice_number}
                    issuedAt={invoice.issued_at}
                    dueDate={invoice.due_date}
                    invoiceStatus={invoice.invoice_status}
                    paymentStatus={invoice.payment_status}
                    patientName={invoice.patient_name}
                    patientChartNumber={invoice.patient_chart_number}
                    patientAddress={invoice.patient_address}
                    patientPhone={invoice.patient_phone}
                    patientEmail={invoice.patient_email}
                    patientTin={invoice.patient_tin}
                    seniorPwdId={invoice.senior_pwd_id}
                    doctorName={invoice.doctor_name}
                    cashierName={resolvedUser?.name}
                    subtotal={safeSubtotal}
                    discountAmount={totalDiscounts}
                    taxAmount={safeTax}
                    total={safeTotal}
                    totalPaid={safePaid}
                    balanceDue={safeBalance}
                    notes={invoice.notes}
                    items={invoice.items}
                    payments={invoice.payments}
                />
            </div>

            <div className={`max-w-6xl mx-auto p-4 sm:p-6 space-y-6 no-print print:hidden ${showBirPreview ? 'hidden' : ''}`}>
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
                        <span data-testid="invoice-total" className="text-2xl font-black font-sans tabular-nums tracking-tight text-slate-900 mt-1 block">
                            {formatPeso(safeTotal)}
                        </span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
                        <span className="text-xs uppercase font-bold text-slate-400 block tracking-wider">Total Paid</span>
                        <span data-testid="invoice-total-paid" className="text-2xl font-black font-sans tabular-nums tracking-tight text-emerald-600 mt-1 block">
                            {formatPeso(safePaid)}
                        </span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
                        <span className="text-xs uppercase font-bold text-slate-400 block tracking-wider">Balance Due</span>
                        <span
                            data-testid="invoice-balance-due"
                            className={`text-2xl font-black font-sans tabular-nums tracking-tight mt-1 block ${isVoided || isFullyPaid ? 'text-slate-400' : 'text-rose-600'
                                }`}
                        >
                            {formatPeso(safeBalance)}
                        </span>
                    </div>
                </div>

                {/* BIR Tax Compliance Summary Strip */}
                <div className="bg-slate-50/80 rounded-2xl border border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Tax Status</span>
                            <span className="font-bold text-[#122a50]">{isVatable ? 'VAT Registered (12%)' : 'Non-VAT / Exempt (Dental)'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                {isVatable ? 'VATable Sales' : 'VAT-Exempt Sales'}
                            </span>
                            <span className="font-sans tabular-nums font-bold text-slate-900">
                                {formatPeso(isVatable ? Math.max(0, safeTotal - safeTax) : safeTotal)}
                            </span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">12% VAT</span>
                            <span className="font-sans tabular-nums font-semibold text-slate-700">{formatPeso(safeTax)}</span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Discounts</span>
                            <span className="font-sans tabular-nums font-semibold text-emerald-700">
                                {totalDiscounts > 0 ? `-${formatPeso(totalDiscounts)}` : formatPeso(0)}
                            </span>
                        </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                        BIR RR 18-2012 &bull; R.A. 11976 Compliant Print Layout
                    </span>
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

                    {/* Desktop Table View */}
                    <div className="hidden sm:block overflow-x-auto">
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
                                                {formatPeso(item.unit_price)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono text-slate-500">
                                                {formatPeso(item.discount_amount)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                                                {formatPeso(item.line_total)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Stacked Procedure Cards (< 640px) */}
                    <div className="sm:hidden divide-y divide-slate-100" data-testid="invoice-items-mobile-cards">
                        {invoice.items.length === 0 ? (
                            <div className="py-6 text-center text-slate-400 italic text-xs">
                                No procedure items attached.
                            </div>
                        ) : (
                            invoice.items.map((item) => (
                                <div key={item.id} className="p-4 space-y-2 text-xs">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="font-bold text-slate-900 text-sm">
                                            {item.description}
                                        </div>
                                        <div className="font-mono font-bold text-slate-900 text-sm shrink-0 tabular-nums">
                                            {formatPeso(item.line_total)}
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between text-slate-600 text-[11px]">
                                        <span>
                                            {item.tooth_number ? `Tooth #${item.tooth_number}` : 'General / Clinic-Wide'}
                                        </span>
                                        <span>Qty: <strong className="font-mono">{item.quantity}</strong></span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-50">
                                        <span>Unit Fee: {formatPeso(item.unit_price)}</span>
                                        {item.discount_amount > 0 && (
                                            <span className="text-emerald-700 font-bold">
                                                Disc: -{formatPeso(item.discount_amount)}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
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

                    {/* Desktop Table View */}
                    <div className="hidden sm:block overflow-x-auto">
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
                                                {pmt.payment_date ? formatClinicDateTime(pmt.payment_date) : '—'}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono font-black text-emerald-600">
                                                {formatPeso(pmt.amount)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Stacked Payment Cards (< 640px) */}
                    <div className="sm:hidden divide-y divide-slate-100" data-testid="invoice-payments-mobile-cards">
                        {invoice.payments.length === 0 ? (
                            <div className="py-6 text-center text-slate-400 italic text-xs">
                                No payment transactions recorded yet.
                            </div>
                        ) : (
                            invoice.payments.map((pmt) => (
                                <div key={pmt.id} className="p-4 space-y-2 text-xs">
                                    <div className="flex items-center justify-between">
                                        <div className="font-mono font-bold text-blue-700">
                                            {pmt.receipt_number}
                                        </div>
                                        <div className="font-mono font-bold text-emerald-600 text-sm tabular-nums">
                                            {formatPeso(pmt.amount)}
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between text-slate-600 text-[11px]">
                                        <span className="capitalize font-semibold">
                                            {pmt.payment_method.replace('_', ' ')}
                                        </span>
                                        {pmt.reference_number && (
                                            <span className="font-mono text-slate-500">Ref: {pmt.reference_number}</span>
                                        )}
                                    </div>
                                    <div className="text-[10px] text-slate-400 font-mono">
                                        {pmt.payment_date ? formatClinicDateTime(pmt.payment_date) : '—'}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {/* Payment Modal */}
            {isPaymentModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Record Clinical Payment"
                    data-testid="record-payment-modal"
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="text-base font-bold text-slate-900">
                                Record Clinical Payment
                            </h3>
                            <button
                                type="button"
                                aria-label="Close modal"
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
                                    max={safeBalance}
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    data-testid="payment-amount-input"
                                    className="w-full px-3 py-2 text-sm font-mono font-bold rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-600 focus:outline-none min-h-[44px] md:min-h-9"
                                    required
                                />
                                <span className="text-[11px] text-slate-400 mt-1 block">
                                    Outstanding balance: {formatPeso(safeBalance)}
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
                                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-600 focus:outline-none bg-white min-h-[44px] md:min-h-9"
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
                                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-600 focus:outline-none min-h-[44px] md:min-h-9"
                                />
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsPaymentModalOpen(false)}
                                    className="px-4 py-2 min-h-[44px] md:min-h-9 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg flex items-center justify-center border border-slate-200"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting || parseFloat(amount) <= 0}
                                    data-testid="submit-payment-btn"
                                    className="px-5 py-2 min-h-[44px] md:min-h-9 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs disabled:opacity-50 flex items-center justify-center"
                                >
                                    {isSubmitting ? 'Recording...' : 'Confirm Payment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Void Invoice Confirmation Modal (Admin-Only, DEC-01..09) */}
            {isVoidModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Void Invoice Confirmation"
                    data-testid="void-invoice-modal"
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="text-base font-bold text-slate-900">
                                Void Invoice #{invoice.invoice_number}
                            </h3>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setIsVoidModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 p-1"
                            >
                                <i className="bi bi-x-lg text-sm" />
                            </button>
                        </div>

                        <form onSubmit={handleVoidInvoice} className="space-y-4 text-xs">
                            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">
                                <strong>Warning:</strong> Voiding an official invoice is an irreversible governance action. {safePaid > 0 && 'Any recorded payments will be flagged for refund.'}
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Action Type
                                </label>
                                <select
                                    value={voidActionType}
                                    onChange={(e) => setVoidActionType(e.target.value as any)}
                                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 focus:ring-2 focus:ring-rose-500 focus:outline-none bg-white min-h-[44px] md:min-h-9"
                                >
                                    <option value="void">Void Invoice (Unsettled)</option>
                                    <option value="refund">Void &amp; Record Full Refund</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Void / Cancellation Reason *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    data-testid="input-void-reason"
                                    value={voidReason}
                                    onChange={(e) => setVoidReason(e.target.value)}
                                    placeholder="Provide detailed clinical or administrative justification..."
                                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                                />
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsVoidModalOpen(false)}
                                    className="px-4 py-2 min-h-[44px] md:min-h-9 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl flex items-center justify-center border border-slate-200"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isVoiding || !voidReason.trim()}
                                    data-testid="btn-confirm-void-invoice"
                                    className="px-5 py-2 min-h-[44px] md:min-h-9 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs disabled:opacity-50 flex items-center justify-center"
                                >
                                    {isVoiding ? 'Voiding...' : 'Void'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}
