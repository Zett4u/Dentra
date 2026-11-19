import React, { useEffect, useMemo, useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar, type TableToolbarFilterBadge } from '@/Components/ui/TableToolbar';
import type { SharedInertiaProps } from '@/types/inertia';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';
import { formatPeso } from '@/lib/formatPeso';
import { useIsMobile } from '@/hooks/useIsMobile';
import { BirOfficialReceiptDocument } from '@/Components/Billing/BirOfficialReceiptDocument';

interface InvoiceItem {
  id: number;
  service_name: string;
  tooth_number: string | null;
  unit_price: number;
  quantity: number;
  discount_amount: number;
  line_total: number;
}

interface PaymentEntry {
  id: number;
  payment_number: string;
  action: string;
  amount: number;
  payment_method: string;
  reference_number: string | null;
  recorded_by: string;
  recorded_at: string | null;
  reason: string | null;
}

interface InvoiceRecord {
  id: number;
  invoice_number: string;
  source?: 'clinical' | 'package';
  source_type?: 'clinical' | 'package';
  patient_id: number;
  patient_chart_number: string;
  patient_name: string;
  patient_email: string | null;
  patient_phone?: string | null;
  patient_address?: string | null;
  doctor_name: string;
  branch_name: string;
  branch_address?: string | null;
  branch_phone?: string | null;
  branch_email?: string | null;
  visit_id: number | null;
  invoice_status: string;
  payment_status: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  notes: string | null;
  issued_at: string | null;
  finalized_at: string | null;
  voided_at: string | null;
  items: InvoiceItem[];
  payments: PaymentEntry[];
}

interface BillingSummary {
  total_billed: number;
  total_collected: number;
  total_outstanding: number;
  unpaid_count: number;
  paid_count: number;
  void_count: number;
}

export interface BillingPackageSummary {
  showing_count: number;
  active_balance: number;
}

export interface BillingEnrolledPackageRow {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_chart_number: string;
  package_name: string;
  discount_percent: number;
  contract_amount: number;
  paid_total: number;
  remaining_balance: number;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | string;
  last_payment_date: string | null;
}

interface Props {
  tenant: { id: number; name: string; slug: string };
  branch: { id: number; name: string };
  summary: BillingSummary;
  invoices: InvoiceRecord[];
  enrolledPackages?: BillingEnrolledPackageRow[];
  packageSummary?: BillingPackageSummary;
  statusFilter: string;
  sourceFilter?: string;
  searchQuery: string;
  fromDate?: string;
  toDate?: string;
  isAdmin: boolean;
  isReadOnly?: boolean;
  canRecordPayment?: boolean;
  canSendReceipt?: boolean;
  canVoidInvoice?: boolean;
}

export default function BillingIndex({
  tenant,
  branch,
  summary,
  invoices,
  enrolledPackages = [],
  packageSummary,
  statusFilter: initialStatus,
  sourceFilter: initialSource,
  searchQuery: initialSearch,
  fromDate: initialFromDate,
  toDate: initialToDate,
  isAdmin,
  isReadOnly,
  canRecordPayment,
  canSendReceipt,
  canVoidInvoice,
}: Props) {
  const { props: sharedProps } = usePage<SharedInertiaProps>();
  const effectiveAccess = sharedProps.effectiveAccess ?? sharedProps.navigation?.effective_access ?? null;
  const resolvedReadOnly = Boolean(
    isReadOnly ??
      effectiveAccess?.is_read_only ??
      sharedProps.navigation?.is_read_only ??
      false
  );
  const allowRecordPayment = !resolvedReadOnly && (canRecordPayment ?? effectiveAccess?.actions?.canRecordPayment ?? true);
  const allowSendReceipt = !resolvedReadOnly && (canSendReceipt ?? effectiveAccess?.actions?.canSendTransactionalEmail ?? true);
  const allowVoidInvoice = !resolvedReadOnly && (canVoidInvoice ?? effectiveAccess?.actions?.canVoid ?? isAdmin);
  const canUsePackagesModule = effectiveAccess?.modules?.packages ?? true;
  const isMobile = useIsMobile(768);
  const [statusFilter, setStatusFilter] = useState(initialStatus || 'all');
  const [sourceFilter, setSourceFilter] = useState(initialSource || 'all');
  const [search, setSearch] = useState(initialSearch || '');
  const [fromDate, setFromDate] = useState(initialFromDate || '');
  const [toDate, setToDate] = useState(initialToDate || '');
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRecord | null>(null);
  const [payModalInvoice, setPayModalInvoice] = useState<InvoiceRecord | null>(null);
  const [voidModalInvoice, setVoidModalInvoice] = useState<InvoiceRecord | null>(null);
  const [pkgPayTarget, setPkgPayTarget] = useState<BillingEnrolledPackageRow | null>(null);
  const [pkgPayAmount, setPkgPayAmount] = useState('');
  const [pkgPayMethod, setPkgPayMethod] = useState<'cash' | 'gcash' | 'card' | 'bank_transfer'>('cash');
  const [pkgPayRemarks, setPkgPayRemarks] = useState('Package installment payment');

  const resolvedPackageSummary: BillingPackageSummary = packageSummary ?? {
    showing_count: enrolledPackages.length,
    active_balance: enrolledPackages
      .filter((pkg) => pkg.status === 'ACTIVE')
      .reduce((sum, pkg) => sum + Number(pkg.remaining_balance || 0), 0),
  };

  useEffect(() => {
    if (!selectedInvoice && !payModalInvoice && !voidModalInvoice && !pkgPayTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPayModalInvoice(null);
        setSelectedInvoice(null);
        setVoidModalInvoice(null);
        setPkgPayTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedInvoice, payModalInvoice, voidModalInvoice, pkgPayTarget]);

  // Payment form state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'gcash' | 'card' | 'bank_transfer'>('cash');
  const [payReference, setPayReference] = useState('');
  const [payReason, setPayReason] = useState('Front Desk POS Settlement');
  const [sendReceiptEmail, setSendReceiptEmail] = useState(true);

  // Void form state
  const [voidReason, setVoidReason] = useState('');
  const [voidActionType, setVoidActionType] = useState<'void' | 'refund'>('void');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Client-side pagination state for Invoices & Enrolled Packages ([10, 25, 50, 100])
  const [invoicePage, setInvoicePage] = useState<number>(1);
  const [invoicePageSize, setInvoicePageSize] = useState<number>(25);
  const [packagePage, setPackagePage] = useState<number>(1);
  const [packagePageSize, setPackagePageSize] = useState<number>(10);

  const invoiceTotalPages = Math.max(1, Math.ceil(invoices.length / invoicePageSize));
  const safeInvoicePage = Math.min(invoicePage, invoiceTotalPages);
  const paginatedInvoices = useMemo(
    () => invoices.slice((safeInvoicePage - 1) * invoicePageSize, safeInvoicePage * invoicePageSize),
    [invoices, safeInvoicePage, invoicePageSize]
  );

  const packageTotalPages = Math.max(1, Math.ceil(enrolledPackages.length / packagePageSize));
  const safePackagePage = Math.min(packagePage, packageTotalPages);
  const paginatedPackages = useMemo(
    () =>
      enrolledPackages.slice(
        (safePackagePage - 1) * packagePageSize,
        safePackagePage * packagePageSize
      ),
    [enrolledPackages, safePackagePage, packagePageSize]
  );

  useEffect(() => {
    setInvoicePage(1);
  }, [invoices.length, invoicePageSize]);

  useEffect(() => {
    setPackagePage(1);
  }, [enrolledPackages.length, packagePageSize]);

  const applyFilters = (
    nextStatus?: string,
    nextSource?: string,
    nextSearch?: string,
    nextFrom?: string,
    nextTo?: string
  ) => {
    const s = nextStatus !== undefined ? nextStatus : statusFilter;
    const src = nextSource !== undefined ? nextSource : sourceFilter;
    const q = nextSearch !== undefined ? nextSearch : search;
    const from = nextFrom !== undefined ? nextFrom : fromDate;
    const to = nextTo !== undefined ? nextTo : toDate;
    router.get(
      '/app/billing',
      {
        status: s !== 'all' ? s : undefined,
        source: src !== 'all' ? src : undefined,
        search: q || undefined,
        from_date: from || undefined,
        to_date: to || undefined,
      },
      { preserveState: true, preserveScroll: true }
    );
  };

  const handleExportCsv = () => {
    const params = new URLSearchParams();
    params.set('export', 'csv');
    if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter);
    if (sourceFilter && sourceFilter !== 'all') params.set('source', sourceFilter);
    if (search) params.set('search', search);
    if (fromDate) params.set('from_date', fromDate);
    if (toDate) params.set('to_date', toDate);
    window.location.href = `/app/billing?${params.toString()}`;
  };

  const openPaymentModal = (inv: InvoiceRecord) => {
    setPayModalInvoice(inv);
    setPayAmount(inv.balance_due.toFixed(2));
    setPayMethod('cash');
    setPayReference('');
    setPayReason('Front Desk POS Settlement');
    setSendReceiptEmail(Boolean(inv.patient_email));
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalInvoice) return;
    setBusyId(`pay-${payModalInvoice.id}`);
    try {
      const res = await fetch(`/app/billing/invoices/${payModalInvoice.id}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          amount: parseFloat(payAmount),
          payment_method: payMethod,
          reference_number: payReference || undefined,
          reason: payReason,
          send_receipt_email: sendReceiptEmail,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Failed to record payment.' });
      } else {
        setToast({ type: 'success', message: parsed.data?.message || 'Payment recorded.' });
        setPayModalInvoice(null);
        router.reload({ only: ['summary', 'invoices', 'enrolledPackages', 'packageSummary'] });
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error recording payment.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleVoidInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidModalInvoice) return;
    setBusyId(`void-${voidModalInvoice.id}`);
    try {
      const res = await fetch(`/app/billing/invoices/${voidModalInvoice.id}/void`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          reason: voidReason,
          action_type: voidActionType,
        }),
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Failed to void invoice.' });
      } else {
        setToast({ type: 'success', message: parsed.data?.message || 'Invoice voided.' });
        setVoidModalInvoice(null);
        setVoidReason('');
        router.reload({ only: ['summary', 'invoices', 'enrolledPackages', 'packageSummary'] });
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error voiding invoice.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleEmailReceipt = async (inv: InvoiceRecord) => {
    setBusyId(`email-${inv.id}`);
    try {
      const res = await fetch(`/app/billing/invoices/${inv.id}/email-receipt`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
      });
      const parsed = await safeJson<{ message?: string }>(res);
      if (!parsed.ok) {
        setToast({ type: 'error', message: parsed.errorMessage || 'Failed to email receipt.' });
      } else {
        setToast({ type: 'success', message: parsed.data?.message || 'Official receipt emailed.' });
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error dispatching receipt email.') });
    } finally {
      setBusyId(null);
    }
  };

  const openPackagePaymentModal = (pkg: BillingEnrolledPackageRow) => {
    setPkgPayTarget(pkg);
    setPkgPayAmount(Number(pkg.remaining_balance || 0).toFixed(2));
    setPkgPayMethod('cash');
    setPkgPayRemarks('Package installment payment');
  };

  const handleRecordPackagePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgPayTarget) return;
    setBusyId(`pkg-pay-${pkgPayTarget.id}`);
    try {
      const res = await fetch(`/app/patients/packages/${pkgPayTarget.id}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRF-TOKEN': getCsrfToken(),
        },
        body: JSON.stringify({
          amount: parseFloat(pkgPayAmount),
          remarks: pkgPayRemarks.trim() || 'Package installment payment',
          payment_method: pkgPayMethod,
        }),
      });
      const parsed = await safeJson<{ message?: string; errors?: Record<string, string[]> }>(res);
      if (!parsed.ok) {
        setToast({
          type: 'error',
          message: parsed.errorMessage || 'Failed to record package payment.',
        });
      } else {
        setToast({ type: 'success', message: parsed.data?.message || 'Package payment recorded.' });
        setPkgPayTarget(null);
        router.reload({ only: ['summary', 'invoices', 'enrolledPackages', 'packageSummary'] });
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error recording package payment.') });
    } finally {
      setBusyId(null);
    }
  };

  const renderInvoiceStatusBadge = (inv: InvoiceRecord) => {
    if (inv.invoice_status === 'void') {
      return (
        <StatusBadge tone="danger" size="sm">
          VOID
        </StatusBadge>
      );
    }
    if (inv.payment_status === 'paid') {
      return (
        <StatusBadge tone="success" size="sm">
          PAID
        </StatusBadge>
      );
    }
    if (inv.payment_status === 'partial') {
      return (
        <StatusBadge tone="warning" size="sm">
          PARTIAL
        </StatusBadge>
      );
    }
    return (
      <StatusBadge tone="neutral" size="sm">
        UNPAID
      </StatusBadge>
    );
  };

  const renderEnrolledPackageStatusBadge = (status: string) => {
    if (status === 'ACTIVE') {
      return (
        <StatusBadge tone="success" size="sm">
          ACTIVE
        </StatusBadge>
      );
    }
    if (status === 'COMPLETED') {
      return (
        <StatusBadge tone="info" size="sm">
          COMPLETED
        </StatusBadge>
      );
    }
    return (
      <StatusBadge status={status} tone="neutral" size="sm">
        {status}
      </StatusBadge>
    );
  };

  const billingStatusBadges: TableToolbarFilterBadge[] = [
      {
        key: 'all',
        label: 'All Invoices',
        active: statusFilter === 'all',
        testId: 'billing-filter-all',
        onClick: () => {
          setStatusFilter('all');
          applyFilters('all', sourceFilter, search, fromDate, toDate);
        },
      },
      {
        key: 'unpaid',
        label: 'Unpaid / Partial',
        count: summary.unpaid_count,
        tone: 'warning',
        active: statusFilter === 'unpaid',
        testId: 'billing-filter-unpaid',
        onClick: () => {
          setStatusFilter('unpaid');
          applyFilters('unpaid', sourceFilter, search, fromDate, toDate);
        },
      },
      {
        key: 'paid',
        label: 'Paid',
        count: summary.paid_count,
        tone: 'success',
        active: statusFilter === 'paid',
        testId: 'billing-filter-paid',
        onClick: () => {
          setStatusFilter('paid');
          applyFilters('paid', sourceFilter, search, fromDate, toDate);
        },
      },
      {
        key: 'void',
        label: 'Void / Refunded',
        count: summary.void_count,
        tone: 'danger',
        active: statusFilter === 'void',
        testId: 'billing-filter-void',
        onClick: () => {
          setStatusFilter('void');
          applyFilters('void', sourceFilter, search, fromDate, toDate);
        },
      },
  ];

  const invoiceColumns = useMemo<DataTableColumn<InvoiceRecord>[]>(
    () => [
      {
        key: 'invoice_number',
        header: 'Invoice #',
        kind: 'datetime',
        sortValue: (inv) => inv.issued_at ?? inv.invoice_number,
        render: (inv) => (
          <div data-testid={`billing-invoice-row-${inv.id}`}>
            <div className="font-mono font-bold text-slate-900">{inv.invoice_number}</div>
            <div className="text-[11px] text-slate-400 font-sans tabular-nums">
              {inv.issued_at ? new Date(inv.issued_at).toLocaleString() : '—'}
            </div>
          </div>
        ),
      },
      {
        key: 'source',
        header: 'Source',
        kind: 'status',
        render: (inv) => (
          <StatusBadge
            data-testid={`invoice-source-badge-${inv.id}`}
            tone={inv.source === 'package' ? 'warning' : 'info'}
            size="sm"
          >
            {inv.source === 'package' ? 'Package' : 'Clinical'}
          </StatusBadge>
        ),
      },
      {
        key: 'patient',
        header: 'Patient',
        kind: 'text',
        sortValue: (inv) => inv.patient_name,
        render: (inv) => (
          <div>
            <div className="font-semibold text-slate-900">{inv.patient_name}</div>
            <div className="text-[11px] text-slate-500 font-mono">{inv.patient_chart_number}</div>
          </div>
        ),
      },
      {
        key: 'doctor',
        header: 'Attending Dentist',
        kind: 'text',
        sortValue: (inv) => inv.doctor_name,
        render: (inv) => <span className="text-slate-700 font-medium">{inv.doctor_name}</span>,
      },
      {
        key: 'total',
        header: 'Total',
        kind: 'currency',
        sortValue: (inv) => inv.total_amount,
        render: (inv) => <span className="font-bold text-slate-900">{formatPeso(inv.total_amount)}</span>,
      },
      {
        key: 'amount_paid',
        header: 'Amount Paid',
        kind: 'currency',
        sortValue: (inv) => inv.amount_paid,
        render: (inv) => <span className="font-semibold text-emerald-700">{formatPeso(inv.amount_paid)}</span>,
      },
      {
        key: 'balance_due',
        header: 'Balance Due',
        kind: 'currency',
        sortValue: (inv) => inv.balance_due,
        render: (inv) => (
          <span className={`font-bold ${inv.balance_due > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
            {formatPeso(inv.balance_due)}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        kind: 'status',
        render: (inv) => renderInvoiceStatusBadge(inv),
      },
      {
        key: 'actions',
        header: 'Actions',
        kind: 'actions',
        render: (inv) => (
          <RowActionsCell>
            {allowRecordPayment && inv.invoice_status !== 'void' && inv.balance_due > 0 && (
              <button
                type="button"
                data-testid={`btn-record-payment-${inv.id}`}
                onClick={() => openPaymentModal(inv)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 cursor-pointer"
              >
                Record Payment
              </button>
            )}

            <button
              type="button"
              data-testid={`btn-view-receipt-${inv.id}`}
              onClick={() => setSelectedInvoice(inv)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold text-xs hover:bg-slate-200 cursor-pointer"
            >
              Receipt
            </button>

            {allowSendReceipt && inv.patient_email && inv.invoice_status !== 'void' && (
              <button
                type="button"
                data-testid={`btn-email-receipt-${inv.id}`}
                disabled={busyId === `email-${inv.id}`}
                onClick={() => handleEmailReceipt(inv)}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold text-xs hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
              >
                Email Receipt
              </button>
            )}

            {allowVoidInvoice && isAdmin && inv.invoice_status !== 'void' && (
              <button
                type="button"
                data-testid={`btn-void-invoice-${inv.id}`}
                onClick={() => {
                  setVoidModalInvoice(inv);
                  setVoidActionType(inv.amount_paid > 0 ? 'refund' : 'void');
                  setVoidReason('');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-semibold text-xs hover:bg-rose-100 border border-rose-200 cursor-pointer"
              >
                Void Invoice
              </button>
            )}
          </RowActionsCell>
        ),
      },
    ],
    [allowRecordPayment, allowSendReceipt, allowVoidInvoice, isAdmin, busyId]
  );

  const enrolledPackageColumns = useMemo<DataTableColumn<BillingEnrolledPackageRow>[]>(
    () => [
      {
        key: 'patient',
        header: 'Patient',
        kind: 'text',
        sortValue: (pkg) => pkg.patient_name,
        render: (pkg) => (
          <div data-testid={`billing-package-row-${pkg.id}`}>
            <div className="font-semibold text-slate-900">{pkg.patient_name}</div>
            <div className="text-[11px] text-slate-500 font-mono">{pkg.patient_chart_number}</div>
          </div>
        ),
      },
      {
        key: 'package',
        header: 'Package',
        kind: 'text',
        sortValue: (pkg) => pkg.package_name,
        render: (pkg) => (
          <div>
            <div className="font-semibold text-slate-900">{pkg.package_name}</div>
            {Number(pkg.discount_percent) > 0 && (
              <span className="inline-flex mt-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold font-sans tabular-nums text-emerald-700">
                {Number(pkg.discount_percent)}% OFF
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'contract',
        header: 'Contract',
        kind: 'currency',
        sortValue: (pkg) => pkg.contract_amount,
        render: (pkg) => <span className="font-bold text-slate-900">{formatPeso(pkg.contract_amount)}</span>,
      },
      {
        key: 'paid',
        header: 'Paid',
        kind: 'currency',
        sortValue: (pkg) => pkg.paid_total,
        render: (pkg) => <span className="font-semibold text-emerald-700">{formatPeso(pkg.paid_total)}</span>,
      },
      {
        key: 'remaining',
        header: 'Remaining',
        kind: 'currency',
        sortValue: (pkg) => pkg.remaining_balance,
        render: (pkg) => (
          <span className={`font-bold ${pkg.remaining_balance > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
            {formatPeso(pkg.remaining_balance)}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        kind: 'status',
        render: (pkg) => renderEnrolledPackageStatusBadge(pkg.status),
      },
      {
        key: 'last_payment',
        header: 'Last Payment',
        kind: 'date',
        sortValue: (pkg) => pkg.last_payment_date ?? '',
        render: (pkg) => pkg.last_payment_date || '—',
      },
      {
        key: 'actions',
        header: 'Actions',
        kind: 'actions',
        render: (pkg) => (
          <RowActionsCell>
            {allowRecordPayment && pkg.status === 'ACTIVE' && Number(pkg.remaining_balance) > 0 && (
              <button
                type="button"
                data-testid={`btn-billing-package-pay-${pkg.id}`}
                onClick={() => openPackagePaymentModal(pkg)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 cursor-pointer"
              >
                Record Payment
              </button>
            )}
            <Link
              href={`/app/patients?patient_id=${pkg.patient_id}&tab=package`}
              data-testid={`btn-billing-package-details-${pkg.id}`}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold text-xs hover:bg-slate-200"
            >
              Details
            </Link>
          </RowActionsCell>
        ),
      },
    ],
    [allowRecordPayment]
  );

  const billingToolbar = (
    <TableToolbar
      embedded
      search={{
        value: search,
        onChange: setSearch,
        onSubmit: (q) => applyFilters(statusFilter, sourceFilter, q, fromDate, toDate),
        placeholder: 'Search invoice #, patient, doctor...',
        label: 'Search invoices',
        testId: 'billing-search-input',
      }}
      filterBadges={billingStatusBadges}
      hasActiveFilters={
        statusFilter !== 'all' ||
        sourceFilter !== 'all' ||
        search !== '' ||
        fromDate !== '' ||
        toDate !== ''
      }
      onResetFilters={() => {
        setStatusFilter('all');
        setSourceFilter('all');
        setSearch('');
        setFromDate('');
        setToDate('');
        applyFilters('all', 'all', '', '', '');
      }}
      actions={
        <>
          <button
            type="button"
            onClick={() => applyFilters(statusFilter, sourceFilter, search, fromDate, toDate)}
            className="px-3.5 h-9 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer inline-flex items-center justify-center"
          >
            Filter
          </button>
          <button
            type="button"
            data-testid="btn-export-billing-csv"
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3 h-9 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer transition"
            title="Export filtered invoices to CSV"
          >
            <i className="bi bi-download text-xs text-slate-500" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </>
      }
    >
      {/* Billing Source Segmented Control */}
      <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1.5">
          Source:
        </span>
        {[
          { id: 'all', label: 'All Sources', testId: 'filter-source-all' },
          { id: 'clinical', label: 'Clinical', testId: 'filter-source-clinical' },
          { id: 'package', label: 'Package', testId: 'filter-source-package' },
        ].map((src) => (
          <button
            key={src.id}
            type="button"
            data-testid={src.testId}
            onClick={() => {
              setSourceFilter(src.id);
              applyFilters(statusFilter, src.id, search, fromDate, toDate);
            }}
            className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer flex items-center justify-center ${
              sourceFilter === src.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {src.label}
          </button>
        ))}
      </div>

      {/* Date Range */}
      <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/60 px-2 py-1 text-xs">
        <i className="bi bi-calendar3 text-xs text-slate-400" aria-hidden="true" />
        <input
          type="date"
          data-testid="input-from-date"
          aria-label="From Date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="h-7 bg-transparent text-xs font-medium text-slate-700 tabular-nums focus:outline-none"
        />
        <span className="text-slate-400" aria-hidden="true">
          –
        </span>
        <input
          type="date"
          data-testid="input-to-date"
          aria-label="To Date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="h-7 bg-transparent text-xs font-medium text-slate-700 tabular-nums focus:outline-none"
        />
        {(fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
              applyFilters(statusFilter, sourceFilter, search, '', '');
            }}
            className="text-xs text-rose-600 hover:underline font-semibold cursor-pointer px-1"
          >
            Clear Dates
          </button>
        )}
      </div>
    </TableToolbar>
  );

  return (
    <AppShellLayout
      activeSection="billing"
      title="Billing & POS"
      subtitle={`${tenant.name} • ${branch.name}`}
    >
      <Head title="Billing & Settlements · DENTRA V2" />

      <div className="space-y-6" data-testid="billing-hub-root">
        {toast && (
          <div
            data-testid="billing-toast"
            className={`p-4 rounded-xl border flex items-center justify-between ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="text-sm font-semibold">{toast.message}</span>
            <button type="button" onClick={() => setToast(null)} className="text-xs font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total Billed (Active)
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 font-sans tabular-nums tracking-tight" data-testid="kpi-total-billed">
              {formatPeso(summary.total_billed)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.paid_count + summary.unpaid_count} active branch invoices
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-2xs">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              Total Collected
            </div>
            <div className="mt-1 text-2xl font-black text-emerald-700 font-sans tabular-nums tracking-tight" data-testid="kpi-total-collected">
              {formatPeso(summary.total_collected)}
            </div>
            <div className="text-[11px] text-emerald-600 mt-1">
              {summary.paid_count} settled in full
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-2xs">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-700">
              Outstanding Balance
            </div>
            <div className="mt-1 text-2xl font-black text-amber-700 font-sans tabular-nums tracking-tight" data-testid="kpi-total-outstanding">
              {formatPeso(summary.total_outstanding)}
            </div>
            <div className="text-[11px] text-amber-700 mt-1">
              {summary.unpaid_count} invoices with remaining balance
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Packages &amp; Installments
              </div>
              <div className="mt-1 text-sm font-bold text-slate-800">
                Multi-Visit Contractual Plans
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[11px] text-slate-500"> Voided: {summary.void_count}</span>
              {canUsePackagesModule ? (
                <Link
                  href="/app/billing/packages"
                  data-testid="billing-manage-packages-link"
                  className="px-3 py-1.5 rounded-lg bg-[#122a50] text-white text-xs font-bold hover:bg-slate-800 transition"
                >
                  {resolvedReadOnly ? 'View Packages →' : 'Manage Packages →'}
                </Link>
              ) : (
                <span
                  data-testid="billing-packages-locked-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold"
                >
                  <i className="bi bi-lock-fill text-[10px]" aria-hidden="true" />
                  <span>Requires Pro Plan</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Invoices Table (Desktop >= 768px) and High-Clarity Mobile Cards (< 768px) */}
        {!isMobile ? (
          <DataTable
            caption="Branch Billing Invoices"
            columns={invoiceColumns}
            data={paginatedInvoices}
            getRowKey={(inv) => String(inv.id)}
            density="compact"
            testId="billing-invoices-table"
            toolbar={billingToolbar}
            emptyState={{
              icon: 'bi-receipt',
              title: 'No matching invoices',
              description: 'No invoices match the current filter.',
              secondaryActionLabel:
                statusFilter !== 'all' ||
                sourceFilter !== 'all' ||
                search !== '' ||
                fromDate !== '' ||
                toDate !== ''
                  ? 'Clear filters'
                  : undefined,
              onSecondaryAction: () => {
                setStatusFilter('all');
                setSourceFilter('all');
                setSearch('');
                setFromDate('');
                setToDate('');
                applyFilters('all', 'all', '', '', '');
              },
            }}
            pagination={
              <TablePagination
                currentPage={safeInvoicePage}
                totalPages={invoiceTotalPages}
                totalItems={invoices.length}
                pageSize={invoicePageSize}
                pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                onPageChange={setInvoicePage}
                onPageSizeChange={(size) => {
                  setInvoicePageSize(size);
                  setInvoicePage(1);
                }}
                itemLabel="invoices"
                embedded
                testId="billing-invoices-pagination"
              />
            }
          />
        ) : (
          <div className="w-full max-w-full min-w-0 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            {billingToolbar}
            {/* Stacked Mobile Invoice Cards (< 768px, Fixes QC-RESP-02) */}
            <div className="divide-y divide-slate-100" data-testid="billing-mobile-invoices-list">
              {paginatedInvoices.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  No invoices match the current filter.
                </div>
              ) : (
                paginatedInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    data-testid={`billing-invoice-card-${inv.id}`}
                    className="p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-slate-900 text-sm">
                          {inv.invoice_number}
                        </div>
                        <div className="text-[10px] text-slate-400 font-sans tabular-nums">
                          {inv.issued_at ? new Date(inv.issued_at).toLocaleString() : '—'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <StatusBadge
                          tone={inv.source === 'package' ? 'warning' : 'info'}
                          size="sm"
                        >
                          {inv.source === 'package' ? 'Package' : 'Clinical'}
                        </StatusBadge>
                        {renderInvoiceStatusBadge(inv)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div>
                        <div className="font-bold text-slate-900">{inv.patient_name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {inv.patient_chart_number}
                        </div>
                      </div>
                      <div className="text-right text-slate-700 font-medium text-[11px]">
                        <div>{inv.doctor_name}</div>
                        <div className="text-[10px] text-slate-400">{branch.name}</div>
                      </div>
                    </div>

                    {/* Financial amounts with tabular-nums */}
                    <div className="grid grid-cols-3 gap-2 text-center text-xs py-1">
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                        <div className="text-[10px] text-slate-500 font-bold uppercase">Total</div>
                        <div className="font-sans tabular-nums tracking-tight font-bold text-slate-900 text-xs mt-0.5">
                          {formatPeso(inv.total_amount)}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100">
                        <div className="text-[10px] text-emerald-700 font-bold uppercase">Paid</div>
                        <div className="font-sans tabular-nums tracking-tight font-bold text-emerald-700 text-xs mt-0.5">
                          {formatPeso(inv.amount_paid)}
                        </div>
                      </div>
                      <div className={`p-2 rounded-xl border ${inv.balance_due > 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-slate-50 border-slate-100'}`}>
                        <div className={`text-[10px] font-bold uppercase ${inv.balance_due > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                          Balance
                        </div>
                        <div className={`font-sans tabular-nums tracking-tight font-bold text-xs mt-0.5 ${inv.balance_due > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                          {formatPeso(inv.balance_due)}
                        </div>
                      </div>
                    </div>

                    {/* Action buttons with min-h-[44px] */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {allowRecordPayment && inv.invoice_status !== 'void' && inv.balance_due > 0 && (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(inv)}
                          className="col-span-2 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 flex items-center justify-center shadow-xs"
                        >
                          Record Payment
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid={`btn-view-receipt-mobile-${inv.id}`}
                        onClick={() => setSelectedInvoice(inv)}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold text-xs hover:bg-slate-200 flex items-center justify-center"
                      >
                        Receipt
                      </button>

                      {allowSendReceipt && inv.patient_email && inv.invoice_status !== 'void' && (
                        <button
                          type="button"
                          disabled={busyId === `email-${inv.id}`}
                          onClick={() => handleEmailReceipt(inv)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 font-semibold text-xs hover:bg-indigo-100 disabled:opacity-50 flex items-center justify-center"
                        >
                          Email Receipt
                        </button>
                      )}

                      {allowVoidInvoice && isAdmin && inv.invoice_status !== 'void' && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoidModalInvoice(inv);
                            setVoidActionType(inv.amount_paid > 0 ? 'refund' : 'void');
                            setVoidReason('');
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 text-rose-700 font-semibold text-xs hover:bg-rose-100 border border-rose-200 flex items-center justify-center"
                        >
                          Void Invoice
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            {invoices.length > 0 && (
              <TablePagination
                currentPage={safeInvoicePage}
                totalPages={invoiceTotalPages}
                totalItems={invoices.length}
                pageSize={invoicePageSize}
                pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                onPageChange={setInvoicePage}
                onPageSizeChange={(size) => {
                  setInvoicePageSize(size);
                  setInvoicePage(1);
                }}
                itemLabel="invoices"
                embedded
                testId="billing-invoices-pagination"
              />
            )}
          </div>
        )}

        {/* Bottom Clinic Packages Summary Section (GAP-04, Staff Manual pp. 86-88) */}
        <div data-testid="billing-clinic-packages-section" className="w-full max-w-full min-w-0">
          {!isMobile ? (
            <DataTable
              caption="Enrolled Patient Package Contracts and Installment Balances"
              columns={enrolledPackageColumns}
              data={paginatedPackages}
              getRowKey={(pkg) => String(pkg.id)}
              density="compact"
              testId="billing-clinic-packages-table"
              emptyState={{
                icon: 'bi-box-seam',
                title: 'No enrolled patient packages',
                description: 'No enrolled patient packages found for this branch.',
              }}
              toolbar={
                <div className="px-4 py-3.5 sm:px-6 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Clinic Packages</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enrolled Patient Package Contracts &amp; Installment Balances
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      data-testid="billing-packages-showing-count"
                      className="px-3 py-1 rounded-full bg-white border border-slate-200 font-bold font-sans tabular-nums text-slate-700"
                    >
                      Showing {resolvedPackageSummary.showing_count} Items
                    </span>
                    <span
                      data-testid="billing-packages-active-balance"
                      className="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 font-bold font-sans tabular-nums tracking-tight text-amber-900"
                    >
                      Active Balance: {formatPeso(resolvedPackageSummary.active_balance)}
                    </span>
                  </div>
                </div>
              }
              pagination={
                <TablePagination
                  currentPage={safePackagePage}
                  totalPages={packageTotalPages}
                  totalItems={enrolledPackages.length}
                  pageSize={packagePageSize}
                  pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                  onPageChange={setPackagePage}
                  onPageSizeChange={(size) => {
                    setPackagePageSize(size);
                    setPackagePage(1);
                  }}
                  itemLabel="packages"
                  embedded
                  testId="billing-packages-pagination"
                />
              }
            />
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-4 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Clinic Packages</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enrolled Patient Package Contracts &amp; Installment Balances
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    data-testid="billing-packages-showing-count"
                    className="px-3 py-1 rounded-full bg-white border border-slate-200 font-bold font-sans tabular-nums text-slate-700"
                  >
                    Showing {resolvedPackageSummary.showing_count} Items
                  </span>
                  <span
                    data-testid="billing-packages-active-balance"
                    className="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 font-bold font-sans tabular-nums tracking-tight text-amber-900"
                  >
                    Active Balance: {formatPeso(resolvedPackageSummary.active_balance)}
                  </span>
                </div>
              </div>

              {/* Stacked Mobile Clinic Packages Cards (< 768px) */}
              <div className="divide-y divide-slate-100" data-testid="billing-clinic-packages-cards">
                {paginatedPackages.length === 0 ? (
                  <div className="py-10 text-center text-slate-400 text-xs">
                    No enrolled patient packages found for this branch.
                  </div>
                ) : (
                  paginatedPackages.map((pkg) => (
                    <div
                      key={pkg.id}
                      data-testid={`billing-package-card-${pkg.id}`}
                      className="p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 text-sm">{pkg.patient_name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {pkg.patient_chart_number}
                          </div>
                        </div>
                        {renderEnrolledPackageStatusBadge(pkg.status)}
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-slate-900">{pkg.package_name}</div>
                          {Number(pkg.discount_percent) > 0 && (
                            <span className="inline-flex mt-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                              {Number(pkg.discount_percent)}% OFF
                            </span>
                          )}
                        </div>
                        <div className="text-right text-[11px] font-sans tabular-nums text-slate-500">
                          <div>Last payment:</div>
                          <div>{pkg.last_payment_date || '—'}</div>
                        </div>
                      </div>

                      {/* Financial amounts */}
                      <div className="grid grid-cols-3 gap-2 text-center text-xs py-1">
                        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                          <div className="text-[10px] text-slate-500 font-bold uppercase">Contract</div>
                          <div className="font-sans font-bold text-slate-900 text-xs mt-0.5 tabular-nums">
                            {formatPeso(pkg.contract_amount)}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100">
                          <div className="text-[10px] text-emerald-700 font-bold uppercase">Paid</div>
                          <div className="font-sans font-bold text-emerald-700 text-xs mt-0.5 tabular-nums">
                            {formatPeso(pkg.paid_total)}
                          </div>
                        </div>
                        <div className={`p-2 rounded-xl border ${pkg.remaining_balance > 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-slate-50 border-slate-100'}`}>
                          <div className={`text-[10px] font-bold uppercase ${pkg.remaining_balance > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                            Remaining
                          </div>
                          <div className={`font-sans font-bold text-xs mt-0.5 tabular-nums ${pkg.remaining_balance > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                            {formatPeso(pkg.remaining_balance)}
                          </div>
                        </div>
                      </div>

                      {/* Actions with min-h-[44px] */}
                      <div className="flex items-center gap-2 pt-1">
                        {allowRecordPayment && pkg.status === 'ACTIVE' && Number(pkg.remaining_balance) > 0 && (
                          <button
                            type="button"
                            onClick={() => openPackagePaymentModal(pkg)}
                            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 flex items-center justify-center cursor-pointer shadow-xs"
                          >
                            Record Payment
                          </button>
                        )}
                        <Link
                          href={`/app/patients?patient_id=${pkg.patient_id}&tab=package`}
                          className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold text-xs hover:bg-slate-200 flex items-center justify-center"
                        >
                          Details
                        </Link>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {enrolledPackages.length > 0 && (
                <TablePagination
                  currentPage={safePackagePage}
                  totalPages={packageTotalPages}
                  totalItems={enrolledPackages.length}
                  pageSize={packagePageSize}
                  pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                  onPageChange={setPackagePage}
                  onPageSizeChange={(size) => {
                    setPackagePageSize(size);
                    setPackagePage(1);
                  }}
                  itemLabel="packages"
                  embedded
                  testId="billing-packages-pagination"
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal: Record Package Installment Payment (GAP-04) */}
      {pkgPayTarget && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="billing-package-payment-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Record Package Payment"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Record Package Payment
                </h3>
                <p className="text-xs text-slate-500">
                  {pkgPayTarget.patient_name} • {pkgPayTarget.package_name} • Remaining:{' '}
                  <strong className="text-rose-600">{formatPeso(pkgPayTarget.remaining_balance)}</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setPkgPayTarget(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRecordPackagePayment} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Installment Amount (PHP) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={pkgPayTarget.remaining_balance}
                  required
                  data-testid="input-billing-package-amount"
                  value={pkgPayAmount}
                  onChange={(e) => setPkgPayAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Payment Method *
                </label>
                <select
                  data-testid="select-billing-package-method"
                  value={pkgPayMethod}
                  onChange={(e) => setPkgPayMethod(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="cash">Cash</option>
                  <option value="gcash">GCash / E-Wallet</option>
                  <option value="card">Credit / Debit Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Month Covered / Remarks *
                </label>
                <input
                  type="text"
                  required
                  data-testid="input-billing-package-remarks"
                  value={pkgPayRemarks}
                  onChange={(e) => setPkgPayRemarks(e.target.value)}
                  placeholder="e.g. Downpayment, Monthly Installment"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPkgPayTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-billing-package-payment"
                  disabled={busyId === `pkg-pay-${pkgPayTarget.id}` || !pkgPayRemarks.trim()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyId === `pkg-pay-${pkgPayTarget.id}` ? 'Posting...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record POS Payment */}
      {payModalInvoice && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="record-payment-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Record POS Payment"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Record POS Payment ({payModalInvoice.invoice_number})
                </h3>
                <p className="text-xs text-slate-500">
                  Patient: {payModalInvoice.patient_name} • Balance Due:{' '}
                  <strong className="text-rose-600">{formatPeso(payModalInvoice.balance_due)}</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setPayModalInvoice(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Payment Amount (PHP) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payModalInvoice.balance_due}
                  required
                  data-testid="input-payment-amount"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold"
                />
                <div className="flex gap-2 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setPayAmount(payModalInvoice.balance_due.toFixed(2))}
                    className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded"
                  >
                    Full Balance ({formatPeso(payModalInvoice.balance_due)})
                  </button>
                  {payModalInvoice.balance_due > 100 && (
                    <button
                      type="button"
                      onClick={() => setPayAmount((payModalInvoice.balance_due / 2).toFixed(2))}
                      className="text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded"
                    >
                      50% Installment ({formatPeso(payModalInvoice.balance_due / 2)})
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Tender / Payment Method *
                </label>
                <select
                  data-testid="select-payment-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="cash">Cash</option>
                  <option value="gcash">GCash / E-Wallet</option>
                  <option value="card">Credit / Debit Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Reference Number (Required for GCash/Card/Bank)
                </label>
                <input
                  type="text"
                  data-testid="input-payment-reference"
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="e.g. GCASH-99881122"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Settlement Note / Reason
                </label>
                <input
                  type="text"
                  value={payReason}
                  onChange={(e) => setPayReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              {payModalInvoice.patient_email && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendReceiptEmail}
                    onChange={(e) => setSendReceiptEmail(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Automatically email official payment receipt to patient</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPayModalInvoice(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-record-payment"
                  disabled={busyId === `pay-${payModalInvoice.id}`}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyId === `pay-${payModalInvoice.id}` ? 'Posting...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Receipt & Payment History (BIR RR 18-2012 / R.A. 11976 Printable Surface) */}
      {selectedInvoice && (
        <div
          className="dentra-print-modal fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="invoice-receipt-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Official Invoice and Payment Ledger"
        >
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Screen Top Bar (Hidden in Print) */}
            <div className="no-print print:hidden flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2 text-xs font-bold text-[#122a50]">
                <i className="bi bi-receipt-cutoff text-[#0d9488]" aria-hidden="true" />
                <span>BIR Official Receipt / Sales Invoice — {selectedInvoice.invoice_number}</span>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelectedInvoice(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 font-bold text-sm cursor-pointer transition"
              >
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable BIR Document Body (Unconstrained in Print) */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 print:p-0 print:overflow-visible">
              <BirOfficialReceiptDocument
                clinicName={tenant.name}
                branchName={selectedInvoice.branch_name}
                branchAddress={selectedInvoice.branch_address}
                branchPhone={selectedInvoice.branch_phone}
                branchEmail={selectedInvoice.branch_email}
                invoiceNumber={selectedInvoice.invoice_number}
                issuedAt={selectedInvoice.issued_at}
                invoiceStatus={selectedInvoice.invoice_status}
                paymentStatus={selectedInvoice.payment_status}
                patientName={selectedInvoice.patient_name}
                patientChartNumber={selectedInvoice.patient_chart_number}
                patientAddress={selectedInvoice.patient_address}
                patientPhone={selectedInvoice.patient_phone}
                patientEmail={selectedInvoice.patient_email}
                doctorName={selectedInvoice.doctor_name}
                cashierName={sharedProps.auth?.user?.name}
                subtotal={selectedInvoice.subtotal}
                discountAmount={selectedInvoice.discount_amount}
                taxAmount={selectedInvoice.tax_amount}
                total={selectedInvoice.total_amount}
                totalPaid={selectedInvoice.amount_paid}
                balanceDue={selectedInvoice.balance_due}
                notes={selectedInvoice.notes}
                items={selectedInvoice.items.map((item) => ({
                  id: item.id,
                  description: item.service_name,
                  tooth_number: item.tooth_number,
                  quantity: item.quantity,
                  unit_price: item.unit_price,
                  discount_amount: item.discount_amount,
                  line_total: item.line_total,
                }))}
                payments={selectedInvoice.payments.map((p) => ({
                  id: p.id,
                  receipt_number: p.payment_number,
                  action: p.action,
                  payment_method: p.payment_method,
                  reference_number: p.reference_number,
                  recorded_by: p.recorded_by,
                  payment_date: p.recorded_at,
                  amount: p.amount,
                }))}
              />
            </div>

            {/* Modal Screen Footer Bar (Hidden in Print) */}
            <div className="no-print print:hidden flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
              <div className="text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Total: <strong className="font-sans tabular-nums">{formatPeso(selectedInvoice.total_amount)}</strong>
                </span>
                <span>
                  Paid: <strong className="font-sans tabular-nums text-emerald-700">{formatPeso(selectedInvoice.amount_paid)}</strong>
                </span>
                <span>
                  Balance: <strong className="font-sans tabular-nums text-rose-600">{formatPeso(selectedInvoice.balance_due)}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/app/billing/invoices/${selectedInvoice.id}`}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 no-underline inline-flex items-center gap-1.5"
                >
                  <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                  <span>Full Invoice</span>
                </Link>
                <button
                  type="button"
                  data-testid="btn-modal-print-receipt"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-[#122a50] text-[#c5a059] hover:bg-[#0c1e3a] text-xs font-bold shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                >
                  <i className="bi bi-printer" aria-hidden="true" />
                  <span>Print Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedInvoice(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Admin Void / Refund Invoice */}
      {voidModalInvoice && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="void-invoice-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Administrative Void or Refund Invoice"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-rose-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-rose-900">
              Administrative Void / Refund ({voidModalInvoice.invoice_number})
            </h3>
            <p className="text-xs text-slate-600">
              Voiding or refunding an official invoice requires Clinic Administrator standing and creates a permanent, tamper-evident audit log entry.
            </p>
            <form onSubmit={handleVoidInvoice} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Action Type
                </label>
                <select
                  value={voidActionType}
                  onChange={(e) => setVoidActionType(e.target.value as 'void' | 'refund')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  <option value="void">Void Unpaid / Erroneous Invoice</option>
                  <option value="refund">Refund &amp; Void Settled Invoice</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Mandatory Administrative Reason *
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  data-testid="input-void-reason"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="State the clinical or financial reason for voiding/refunding this invoice..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVoidModalInvoice(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-void-invoice"
                  disabled={busyId === `void-${voidModalInvoice.id}` || voidReason.trim().length < 5}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                >
                  Confirm Void / Refund
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShellLayout>
  );
}

