import React, { useState } from 'react';
import axios from 'axios';
import { usePage } from '@inertiajs/react';
import type { PatientProfileRecord, PatientProfileBillingRow, SharedInertiaProps } from '@/types/inertia';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { LoadingSkeletonCard } from '@/Components/ui/StateFeedback';
import { Modal } from '@/Components/ui/Modal';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { formatPeso } from '@/lib/formatPeso';
import { extractAxiosError } from '@/lib/httpErrors';
import { CreditCard, FileText, Mail, Ban } from 'lucide-react';
import { VisitReceiptModal, type VisitReceiptModalProps } from '@/Components/Clinical/VisitReceiptModal';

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
    const page = usePage<SharedInertiaProps>();
    const userCaps = page.props.capabilities ?? {};
    const allowRecordPayment = (userCaps['billing.process_payment'] ?? true) !== false;
    const allowVoidInvoice = (userCaps['billing.void_invoice'] ?? true) !== false;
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

    // Receipt & Combined Checkout Modal State
    const [activeReceipt, setActiveReceipt] = useState<VisitReceiptModalProps['receipt']>(null);
    const [isCombinedOpen, setIsCombinedOpen] = useState(false);
    const [isLoadingPackages, setIsLoadingPackages] = useState(false);
    const [activePackages, setActivePackages] = useState<Array<{ id: number; package_name: string; remaining_balance: number }>>([]);
    const [serviceAllocInputs, setServiceAllocInputs] = useState<Record<number, string>>({});
    const [packageAllocInputs, setPackageAllocInputs] = useState<Record<number, string>>({});
    const [combinedMethod, setCombinedMethod] = useState<string>('cash');
    const [combinedRef, setCombinedRef] = useState<string>('');
    const [isSubmittingCombined, setIsSubmittingCombined] = useState(false);

    const openCombinedCheckout = async () => {
        setActionError(null);
        setServiceAllocInputs({});
        setPackageAllocInputs({});
        setCombinedMethod('cash');
        setCombinedRef('');
        setIsCombinedOpen(true);
        setIsLoadingPackages(true);
        try {
            const res = await axios.get(`/app/patients/${patient.id}/packages`);
            const list: Array<{ id: number; remaining_balance: number | string; status: string; package?: { package_name?: string } }> = [];
            if (res.data?.active_package) list.push(res.data.active_package);
            if (Array.isArray(res.data?.package_history)) {
                for (const p of res.data.package_history) {
                    if (p.status === 'ACTIVE' && Number(p.remaining_balance) > 0 && !list.some((x) => x.id === p.id)) {
                        list.push(p);
                    }
                }
            }
            setActivePackages(
                list
                    .filter((p) => Number(p.remaining_balance) > 0)
                    .map((p) => ({
                        id: p.id,
                        package_name: p.package?.package_name || `Package #${p.id}`,
                        remaining_balance: Number(p.remaining_balance),
                    }))
            );
        } catch {
            setActivePackages([]);
        } finally {
            setIsLoadingPackages(false);
        }
    };

    const handleCombinedCheckoutSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmittingCombined(true);
        setActionError(null);

        const serviceAllocations = Object.entries(serviceAllocInputs)
            .map(([id, amt]) => ({ invoice_id: Number(id), amount: parseFloat(amt) || 0 }))
            .filter((x) => x.amount > 0);
        const packageAllocations = Object.entries(packageAllocInputs)
            .map(([id, amt]) => ({ patient_package_id: Number(id), amount: parseFloat(amt) || 0, remarks: 'Combined Checkout' }))
            .filter((x) => x.amount > 0);

        const idempotencyKey = `combined-${patient.id}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

        try {
            const res = await axios.post(`/app/patients/${patient.id}/checkout`, {
                service_allocations: serviceAllocations,
                package_allocations: packageAllocations,
                payment_method: combinedMethod,
                reference_number: combinedRef || undefined,
                idempotency_key: idempotencyKey,
            }, {
                headers: { 'Idempotency-Key': idempotencyKey },
            });

            setIsCombinedOpen(false);
            setActionNotice(res.data?.message || 'Combined payment recorded successfully.');
            if (res.data?.show_receipt && res.data?.receipt) {
                setActiveReceipt(res.data.receipt);
            }
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Error processing combined checkout.'));
        } finally {
            setIsSubmittingCombined(false);
        }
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
            const res = await axios.post(`/app/billing/invoices/${paymentModalInvoice.id}/payments`, {
                amount: parseFloat(paymentAmount),
                payment_method: paymentMethod,
                reference_number: paymentRefNumber || undefined,
                notes: paymentNotes || undefined,
                reason: 'Patient Records Workspace Settlement',
                idempotency_key: idempotencyKey,
            }, {
                headers: {
                    'Idempotency-Key': idempotencyKey,
                },
            });

            const paymentNumber = res.data?.payment?.payment_number || res.data?.transaction?.payment_number;
            setActionNotice(
                res.data?.message ||
                `Payment of ${formatPeso(parseFloat(paymentAmount))} recorded successfully! Reference: ${paymentNumber || 'Done'}`
            );
            setPaymentModalInvoice(null);
            if (res.data?.show_receipt && res.data?.receipt) {
                setActiveReceipt(res.data.receipt);
            }
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Error recording payment.'));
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
            const res = await axios.post(`/app/billing/invoices/${voidModalInvoice.id}/void`, {
                reason: voidReason,
                action_type: (Number(voidModalInvoice.amount_paid) || 0) > 0 ? 'refund' : 'void',
            });

            setActionNotice(res.data?.message || `Invoice #${voidModalInvoice.invoice_number} voided successfully.`);
            setVoidModalInvoice(null);
            setVoidReason('');
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Error voiding invoice.'));
        } finally {
            setIsSubmittingVoid(false);
        }
    };

    const handleEmailReceipt = async (invoiceId: number) => {
        setEmailingInvoiceId(invoiceId);
        setActionNotice(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/billing/invoices/${invoiceId}/email-receipt`);
            setActionNotice(res.data?.message || 'Official receipt emailed to patient successfully.');
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Error emailing receipt.'));
        } finally {
            setEmailingInvoiceId(null);
        }
    };

    const getInvoiceActions = (inv: PatientProfileBillingRow): RowAction[] => {
        const isVoid = inv.invoice_status === 'void' || inv.payment_status === 'void';
        const canPay = !isReadOnly && allowRecordPayment && !isVoid && inv.balance_due > 0.001;
        const canEmail = !isVoid;
        const canVoid = !isReadOnly && allowVoidInvoice && !isVoid;

        return [
            ...(canPay
                ? [
                    {
                        key: 'pay',
                        label: 'Record Payment',
                        icon: <CreditCard className="h-3.5 w-3.5" />,
                        testId: `btn-record-payment-${inv.id}`,
                        onSelect: () => handleOpenPaymentModal(inv),
                    },
                ]
                : []),
            {
                key: 'receipt',
                label: 'Receipt',
                icon: <FileText className="h-3.5 w-3.5" />,
                testId: `btn-view-receipt-${inv.id}`,
                onSelect: () => setDetailInvoice(inv),
            },
            ...(canEmail
                ? [
                    {
                        key: 'email',
                        label: 'Email Receipt',
                        icon: <Mail className="h-3.5 w-3.5" />,
                        disabled: emailingInvoiceId === inv.id,
                        testId: `btn-email-receipt-${inv.id}`,
                        onSelect: () => handleEmailReceipt(inv.id),
                    },
                ]
                : []),
            ...(canVoid
                ? [
                    {
                        key: 'void',
                        label: 'Void',
                        icon: <Ban className="h-3.5 w-3.5" />,
                        destructive: true,
                        separatorBefore: true,
                        testId: `btn-void-invoice-${inv.id}`,
                        onSelect: () => setVoidModalInvoice(inv),
                    },
                ]
                : []),
        ];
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
            headerClassName: 'text-center',
            cellClassName: 'text-center',
            render: (inv) => (
                <RowActionMenu
                    actions={getInvoiceActions(inv)}
                    label={`Open actions for invoice #${inv.invoice_number}`}
                    testId={`btn-invoice-actions-${inv.id}`}
                    align="center"
                />
            ),
        },
    ];

    return (
        <div className="space-y-4 sm:space-y-6" data-testid="profile-billing-tab">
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

            {/* Combined Checkout Bar */}
            {!isReadOnly && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-2xs">
                    <div className="text-xs text-slate-600">
                        Need to settle multiple service invoices and/or package installments together?
                    </div>
                    <button
                        type="button"
                        data-testid="btn-open-combined-checkout"
                        onClick={openCombinedCheckout}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                    >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Combined Checkout</span>
                    </button>
                </div>
            )}

            {/* Desktop Financial Summary Tiles (hidden md:grid) */}
            <div className="hidden md:grid md:grid-cols-4 gap-3">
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

            {/* Mobile Compact Financial Summary (md:hidden) */}
            <div className="md:hidden bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs space-y-3" data-testid="cw-billing-mobile-summary">
                <div className="flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                            Total Outstanding
                        </span>
                        <div className="text-xl font-bold font-mono tracking-tight text-slate-900 mt-0.5">
                            {formatPeso(billingTotals.balance_due)}
                        </div>
                    </div>
                    <StatusBadge
                        status={billingTotals.balance_due > 0.001 ? 'pending' : 'active'}
                    >
                        {billingTotals.balance_due > 0.001 ? 'Balance Due' : 'Fully Settled'}
                    </StatusBadge>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-center">
                    <div className="p-2 rounded-xl bg-slate-50 border border-slate-100/80">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block truncate">
                            Billed
                        </span>
                        <span className="text-xs font-bold font-mono text-slate-800 block mt-0.5 truncate">
                            {formatPeso(billingTotals.total)}
                        </span>
                    </div>
                    <div className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-100/80">
                        <span className="text-[9px] uppercase font-bold text-emerald-700 block truncate">
                            Paid
                        </span>
                        <span className="text-xs font-bold font-mono text-emerald-800 block mt-0.5 truncate">
                            {formatPeso(billingTotals.paid)}
                        </span>
                    </div>
                    <div className="p-2 rounded-xl bg-amber-50/60 border border-amber-100/80">
                        <span className="text-[9px] uppercase font-bold text-amber-700 block truncate">
                            Balance
                        </span>
                        <span className={`text-xs font-bold font-mono block mt-0.5 truncate ${billingTotals.balance_due > 0.001 ? 'text-rose-700' : 'text-slate-700'}`}>
                            {formatPeso(billingTotals.balance_due)}
                        </span>
                    </div>
                </div>
            </div>

            {/* Invoices Section */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 mb-0" data-testid="cw-billing-invoices-heading">
                            Invoices
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200" data-testid="cw-billing-invoices-count-badge">
                            {billingRows.length}
                        </span>
                    </div>

                    <a
                        href={`/app/billing?search=${encodeURIComponent(patient.chart_number || patient.full_name_formatted || '')}`}
                        className="text-xs font-bold text-[#354a78] hover:underline shrink-0"
                    >
                        View all invoices &rarr;
                    </a>
                </div>

                {/* Desktop view: 100% preserved table */}
                <div className="hidden md:block">
                    <DataTable
                        testId="patient-invoices-table"
                        caption="Invoices"
                        density="compact"
                        data={billingRows}
                        getRowKey={(inv) => String(inv.id)}
                        columns={columns}
                        emptyState={{
                            title: 'No invoices on file',
                            description: 'No billing invoices have been issued for this patient yet.',
                        }}
                    />
                </div>

                {/* Mobile view: responsive, compact billing records */}
                <div className="md:hidden divide-y divide-slate-100" data-testid="cw-billing-mobile-records">
                    {billingRows.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 text-xs" data-testid="cw-billing-empty-state">
                            <p className="font-semibold text-slate-600 mb-0.5">No invoices on file</p>
                            <p className="text-[11px] text-slate-400">No billing invoices have been issued for this patient yet.</p>
                        </div>
                    ) : (
                        billingRows.map((inv) => {
                            const isVoid = inv.invoice_status === 'void' || inv.payment_status === 'void';
                            const canPay = !isReadOnly && !isVoid && inv.balance_due > 0.001;
                            const actions = getInvoiceActions(inv);

                            return (
                                <div
                                    key={inv.id}
                                    className="p-3.5 space-y-2.5"
                                    data-testid={`cw-billing-record-${inv.id}`}
                                >
                                    {/* Header line: Reference, Date & Status */}
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="font-mono font-bold text-xs text-slate-900 truncate">
                                                {inv.invoice_number}
                                            </span>
                                            <span className="text-[11px] text-slate-300 shrink-0">•</span>
                                            <span className="text-[11px] text-slate-500 shrink-0">
                                                {inv.issued_at}
                                            </span>
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1">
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
                                                <span className="text-[9px] font-bold uppercase text-rose-700 bg-rose-50 px-1 py-0.5 rounded border border-rose-200">
                                                    VOID
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Secondary line: Linked Encounter */}
                                    <div className="text-[11px] text-slate-600 flex items-center justify-between gap-2">
                                        <div>
                                            {inv.visit_id ? (
                                                <a
                                                    href={`/app/clinical/encounters/${inv.visit_id}`}
                                                    className="font-semibold text-blue-700 hover:underline"
                                                >
                                                    Linked: Visit #{inv.visit_id} &rarr;
                                                </a>
                                            ) : (
                                                <span className="text-slate-400">Standalone / Treatment Package</span>
                                            )}
                                        </div>
                                        {inv.discount_amount > 0 && (
                                            <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/60">
                                                Disc: -{formatPeso(inv.discount_amount)}
                                            </span>
                                        )}
                                    </div>

                                    {/* Financial metrics row */}
                                    <div className="grid grid-cols-3 gap-2 p-2 rounded-xl bg-slate-50/80 border border-slate-100 text-center font-mono">
                                        <div>
                                            <span className="text-[9px] uppercase font-bold text-slate-400 block truncate">Total</span>
                                            <span className="text-xs font-bold text-slate-900 block mt-0.5 truncate">{formatPeso(inv.total_amount)}</span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] uppercase font-bold text-emerald-700 block truncate">Paid</span>
                                            <span className="text-xs font-bold text-emerald-700 block mt-0.5 truncate">{formatPeso(inv.amount_paid)}</span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] uppercase font-bold text-slate-400 block truncate">Balance</span>
                                            <span className={`text-xs font-bold block mt-0.5 truncate ${inv.balance_due > 0.001 ? 'text-rose-600' : 'text-slate-600'}`}>
                                                {formatPeso(inv.balance_due)}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Actions row: standardized mobile buttons */}
                                    <div className="flex items-center justify-end gap-2 pt-0.5">
                                        {canPay && (
                                            <button
                                                type="button"
                                                data-testid={`btn-record-payment-mobile-${inv.id}`}
                                                onClick={() => handleOpenPaymentModal(inv)}
                                                className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                            >
                                                Record Payment
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            data-testid={`btn-view-receipt-mobile-${inv.id}`}
                                            onClick={() => setDetailInvoice(inv)}
                                            className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-medium shadow-2xs transition-colors cursor-pointer"
                                        >
                                            Receipt
                                        </button>

                                        <RowActionMenu
                                            actions={actions}
                                            label={`Actions for invoice #${inv.invoice_number}`}
                                            testId={`btn-invoice-actions-mobile-${inv.id}`}
                                            align="end"
                                        />
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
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
                title="Void Invoice"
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
                            {isSubmittingVoid ? 'Voiding...' : 'Void'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Invoice Detail Breakdown Modal */}
            <Modal
                isOpen={Boolean(detailInvoice)}
                onClose={() => setDetailInvoice(null)}
                title="Invoice Details"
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

            {/* Combined Multi-Service + Multi-Package Checkout Modal */}
            <Modal
                isOpen={isCombinedOpen}
                onClose={() => setIsCombinedOpen(false)}
                title="Combined Checkout (Services & Packages)"
                subtitle="Allocate partial or full payments across multiple invoices and packages in one receipt"
                size="lg"
            >
                <form id="combined-checkout-form" onSubmit={handleCombinedCheckoutSubmit} className="space-y-4">
                    {actionError && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
                            {actionError}
                        </div>
                    )}

                    <div className="space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Outstanding Service Invoices
                        </div>
                        {billingRows.filter((inv) => inv.balance_due > 0 && inv.invoice_status !== 'void').length === 0 ? (
                            <p className="text-xs text-slate-400">No unpaid service invoices.</p>
                        ) : (
                            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                                {billingRows
                                    .filter((inv) => inv.balance_due > 0 && inv.invoice_status !== 'void')
                                    .map((inv) => (
                                        <div key={inv.id} className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs">
                                            <div>
                                                <div className="font-bold text-slate-800">#{inv.invoice_number}</div>
                                                <div className="text-[11px] text-slate-500">Balance: {formatPeso(inv.balance_due)}</div>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    max={inv.balance_due}
                                                    placeholder="0.00"
                                                    data-testid={`combined-service-amount-${inv.id}`}
                                                    value={serviceAllocInputs[inv.id] ?? ''}
                                                    onChange={(e) => setServiceAllocInputs((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                                                    className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right font-mono text-xs"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setServiceAllocInputs((prev) => ({ ...prev, [inv.id]: String(inv.balance_due) }))}
                                                    className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-[10px] font-bold text-slate-700 cursor-pointer"
                                                >
                                                    Full
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                            </div>
                        )}
                    </div>

                    <div className="space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                            Active Package Balances
                        </div>
                        {isLoadingPackages ? (
                            <LoadingSkeletonCard count={2} label="Loading active packages..." />
                        ) : activePackages.length === 0 ? (
                            <p className="text-xs text-slate-400">No active packages with remaining balance.</p>
                        ) : (
                            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                                {activePackages.map((pkg) => (
                                    <div key={pkg.id} className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-indigo-200 bg-indigo-50/40 text-xs">
                                        <div>
                                            <div className="font-bold text-slate-800">{pkg.package_name}</div>
                                            <div className="text-[11px] text-indigo-700">Remaining: {formatPeso(pkg.remaining_balance)}</div>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                max={pkg.remaining_balance}
                                                placeholder="0.00"
                                                data-testid={`combined-package-amount-${pkg.id}`}
                                                value={packageAllocInputs[pkg.id] ?? ''}
                                                onChange={(e) => setPackageAllocInputs((prev) => ({ ...prev, [pkg.id]: e.target.value }))}
                                                className="w-28 rounded-lg border border-indigo-300 px-2 py-1 text-right font-mono text-xs"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setPackageAllocInputs((prev) => ({ ...prev, [pkg.id]: String(pkg.remaining_balance) }))}
                                                className="px-2 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-[10px] font-bold text-indigo-800 cursor-pointer"
                                            >
                                                Full
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                        <SelectField
                            id="combined-payment-method"
                            label="Payment Method"
                            value={combinedMethod}
                            onChange={(e) => setCombinedMethod(e.target.value)}
                            options={[
                                { value: 'cash', label: 'Cash' },
                                { value: 'gcash', label: 'GCash' },
                                { value: 'maya', label: 'Maya' },
                                { value: 'card', label: 'Credit / Debit Card' },
                                { value: 'bank_transfer', label: 'Bank Transfer' },
                                { value: 'check', label: 'Check' },
                                { value: 'other', label: 'Other' },
                            ]}
                        />
                        <InputField
                            id="combined-reference-number"
                            label="Reference / Transaction #"
                            type="text"
                            value={combinedRef}
                            onChange={(e) => setCombinedRef(e.target.value)}
                            placeholder="Optional e-wallet or card ref"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setIsCombinedOpen(false)}
                            disabled={isSubmittingCombined}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            data-testid="btn-submit-combined-checkout"
                            disabled={isSubmittingCombined}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                            {isSubmittingCombined ? 'Processing...' : 'Complete Combined Payment'}
                        </button>
                    </div>
                </form>
            </Modal>

            <VisitReceiptModal
                isOpen={Boolean(activeReceipt)}
                onClose={() => setActiveReceipt(null)}
                receipt={activeReceipt}
            />
        </div>
    );
};
