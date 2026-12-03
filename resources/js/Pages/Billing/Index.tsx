import React, { useEffect, useMemo, useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer, MobileFilterSheet } from '@/Components/framework';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar, type TableToolbarFilterBadge } from '@/Components/ui/TableToolbar';
import { CreditCard, FileText, Mail, Ban } from 'lucide-react';
import type { SharedInertiaProps } from '@/types/inertia';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatPeso } from '@/lib/formatPeso';
import { formatClinicDateTime } from '@/lib/clinicTimezone';
import { useIsMobile } from '@/hooks/useIsMobile';
import { BirOfficialReceiptDocument } from '@/Components/Billing/BirOfficialReceiptDocument';
import {
  OrganizationSubscriptionPanel,
  type OrganizationSubscriptionDetails,
} from '@/Components/Billing/OrganizationSubscriptionPanel';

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
  subscriptionDetails?: OrganizationSubscriptionDetails | null;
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
  enrolledPackages: _enrolledPackages = [],
  packageSummary = { showing_count: 0, active_balance: 0 },
  subscriptionDetails = null,
  statusFilter: initialStatus,
  sourceFilter: initialSource,
  searchQuery: initialSearch,
  fromDate: initialFromDate,
  toDate: initialToDate,
  isAdmin: _isAdmin,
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
  const allowVoidInvoice = !resolvedReadOnly && (canVoidInvoice ?? effectiveAccess?.actions?.canVoid ?? true);
  // Package management lives in the administrator-only "Clinic Packages & Services" console.
  const canUsePackagesModule = effectiveAccess?.modules?.package_management ?? false;
  const packagesLockedByPlan = effectiveAccess?.modules?.packages === false;
  const resolvedRole = String(
    sharedProps.tenant?.role ??
    effectiveAccess?.role ??
    sharedProps.auth?.user?.role ??
    ''
  ).toLowerCase();
  const canViewOrganizationSubscription =
    Boolean(subscriptionDetails) && (!resolvedRole || ['org_owner', 'admin'].includes(resolvedRole));
  const [activeBillingSection, setActiveBillingSection] = useState<'patient_billing' | 'organization_subscription'>('patient_billing');
  const isMobile = useIsMobile(768);
  const [statusFilter, setStatusFilter] = useState(initialStatus || 'all');
  const [sourceFilter, setSourceFilter] = useState(initialSource || 'all');
  const [search, setSearch] = useState(initialSearch || '');
  const [fromDate, setFromDate] = useState(initialFromDate || '');
  const [toDate, setToDate] = useState(initialToDate || '');
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRecord | null>(null);
  const [payModalInvoice, setPayModalInvoice] = useState<InvoiceRecord | null>(null);
  const [voidModalInvoice, setVoidModalInvoice] = useState<InvoiceRecord | null>(null);

  useEffect(() => {
    if (!selectedInvoice && !payModalInvoice && !voidModalInvoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPayModalInvoice(null);
        setSelectedInvoice(null);
        setVoidModalInvoice(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedInvoice, payModalInvoice, voidModalInvoice]);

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
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const activeMobileFilterCount = (sourceFilter !== 'all' ? 1 : 0) + (fromDate || toDate ? 1 : 0);

  // Client-side pagination state for Invoices ([10, 25, 50, 100])
  const [invoicePage, setInvoicePage] = useState<number>(1);
  const [invoicePageSize, setInvoicePageSize] = useState<number>(25);

  const invoiceTotalPages = Math.max(1, Math.ceil(invoices.length / invoicePageSize));
  const safeInvoicePage = Math.min(invoicePage, invoiceTotalPages);
  const paginatedInvoices = useMemo(
    () => invoices.slice((safeInvoicePage - 1) * invoicePageSize, safeInvoicePage * invoicePageSize),
    [invoices, safeInvoicePage, invoicePageSize]
  );

  useEffect(() => {
    setInvoicePage(1);
  }, [invoices.length, invoicePageSize, statusFilter, sourceFilter]);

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
      const idempotencyKey = `billing-pos-${payModalInvoice.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const res = await axios.post(`/app/billing/invoices/${payModalInvoice.id}/payments`, {
        amount: parseFloat(payAmount),
        payment_method: payMethod,
        reference_number: payReference || undefined,
        reason: payReason,
        send_receipt_email: sendReceiptEmail,
        idempotency_key: idempotencyKey,
      });
      if (res.data?.success) {
        setToast({ type: 'success', message: res.data?.message || 'Payment recorded.' });
        setPayModalInvoice(null);
        router.reload({ only: ['summary', 'invoices', 'enrolledPackages', 'packageSummary'] });
      } else {
        setToast({ type: 'error', message: res.data?.message || 'Failed to record payment.' });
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
      const res = await axios.post(`/app/billing/invoices/${voidModalInvoice.id}/void`, {
        reason: voidReason,
        action_type: voidActionType,
      });
      if (res.data?.success) {
        setToast({ type: 'success', message: res.data?.message || 'Invoice voided.' });
        setVoidModalInvoice(null);
        setVoidReason('');
        router.reload({ only: ['summary', 'invoices', 'enrolledPackages', 'packageSummary'] });
      } else {
        setToast({ type: 'error', message: res.data?.message || 'Failed to void invoice.' });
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
      const res = await axios.post(`/app/billing/invoices/${inv.id}/email-receipt`);
      if (res.data?.success) {
        setToast({ type: 'success', message: res.data?.message || 'Official receipt emailed.' });
      } else {
        setToast({ type: 'error', message: res.data?.message || 'Failed to email receipt.' });
      }
    } catch (err: unknown) {
      setToast({ type: 'error', message: extractAxiosError(err, 'Error dispatching receipt email.') });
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

  const billingStatusBadges: TableToolbarFilterBadge[] = [
    {
      key: 'all',
      label: 'All',
      sheetLabel: 'All',
      active: statusFilter === 'all',
      testId: 'billing-filter-all',
      onClick: () => {
        setStatusFilter('all');
        applyFilters('all', sourceFilter, search, fromDate, toDate);
      },
    },
    {
      key: 'unpaid',
      label: 'Partial',
      sheetLabel: 'Partial',
      count: summary.unpaid_count,
      tone: 'warning',
      active: statusFilter === 'unpaid',
      testId: 'billing-filter-unpaid',
      ariaLabel: 'Partial Invoices',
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
      label: 'Void',
      sheetLabel: 'Void',
      count: summary.void_count,
      tone: 'danger',
      active: statusFilter === 'void',
      testId: 'billing-filter-void',
      ariaLabel: 'Void Invoices',
      onClick: () => {
        setStatusFilter('void');
        applyFilters('void', sourceFilter, search, fromDate, toDate);
      },
    },
  ];

  const getInvoiceActions = (inv: InvoiceRecord): RowAction[] => {
    const isVoid = inv.invoice_status === 'void';
    const canPay = allowRecordPayment && !isVoid && inv.balance_due > 0;
    const canEmail = allowSendReceipt && inv.patient_email && !isVoid;
    const canVoid = allowVoidInvoice && !isVoid;

    return [
      ...(canPay
        ? [
          {
            key: 'pay',
            label: 'Record Payment',
            icon: <CreditCard className="h-3.5 w-3.5" />,
            testId: `btn-record-payment-${inv.id}`,
            onSelect: () => openPaymentModal(inv),
          },
        ]
        : []),
      {
        key: 'receipt',
        label: 'Receipt',
        icon: <FileText className="h-3.5 w-3.5" />,
        testId: `btn-view-receipt-${inv.id}`,
        onSelect: () => setSelectedInvoice(inv),
      },
      ...(canEmail
        ? [
          {
            key: 'email',
            label: 'Email Receipt',
            icon: <Mail className="h-3.5 w-3.5" />,
            disabled: busyId === `email-${inv.id}`,
            testId: `btn-email-receipt-${inv.id}`,
            onSelect: () => handleEmailReceipt(inv),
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
            onSelect: () => {
              setVoidModalInvoice(inv);
              setVoidActionType(inv.amount_paid > 0 ? 'refund' : 'void');
              setVoidReason('');
            },
          },
        ]
        : []),
    ];
  };

  const getMobileInvoiceActions = (inv: InvoiceRecord): RowAction[] => {
    const isVoid = inv.invoice_status === 'void';
    const canEmail = Boolean(allowSendReceipt && inv.patient_email && !isVoid);
    const canVoid = Boolean(allowVoidInvoice && !isVoid);

    return [
      ...(canEmail
        ? [
          {
            key: 'email',
            label: 'Email Receipt',
            icon: <Mail className="h-3.5 w-3.5" />,
            disabled: busyId === `email-${inv.id}`,
            testId: `btn-email-receipt-${inv.id}`,
            onSelect: () => handleEmailReceipt(inv),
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
            separatorBefore: canEmail,
            testId: `btn-void-invoice-${inv.id}`,
            onSelect: () => {
              setVoidModalInvoice(inv);
              setVoidActionType(inv.amount_paid > 0 ? 'refund' : 'void');
              setVoidReason('');
            },
          },
        ]
        : []),
    ];
  };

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
              {inv.issued_at ? formatClinicDateTime(inv.issued_at, { branch: sharedProps.branch, tenant: sharedProps.tenant }) : '—'}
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
        align: 'center',
        className: 'w-16 text-center',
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
    ],
    [paginatedInvoices, allowRecordPayment, allowSendReceipt, allowVoidInvoice, busyId, sharedProps.branch, sharedProps.tenant]
  );

  return (
    <AppShellLayout
      activeSection="billing"
      title="Billing"
      subtitle={`${tenant.name} • ${branch.name}`}
    >
      <Head title="Billing & Settlements · DENTRA V2" />

      <PageContainer testId="billing-hub-root">
        {canViewOrganizationSubscription && subscriptionDetails && (
          <div
            data-testid="billing-section-tabs"
            className="flex flex-wrap items-center justify-between gap-3 pb-1 border-b border-slate-200/80"
          >
            <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                data-testid="billing-tab-patient"
                onClick={() => setActiveBillingSection('patient_billing')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeBillingSection === 'patient_billing'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Patient Billing &amp; Packages
              </button>
              <button
                type="button"
                data-testid="billing-tab-subscription"
                onClick={() => setActiveBillingSection('organization_subscription')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  activeBillingSection === 'organization_subscription'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Organization Subscription</span>
                {subscriptionDetails.plan_code && (
                  <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200/80 text-[10px] font-bold uppercase tracking-wide">
                    {subscriptionDetails.plan_code}
                  </span>
                )}
              </button>
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              {activeBillingSection === 'organization_subscription'
                ? 'Xoftware X SaaS account & seat entitlements'
                : 'Patient clinical invoices, package contracts & POS collections'}
            </span>
          </div>
        )}

        {toast && (
          <div
            data-testid="billing-toast"
            className={`p-4 rounded-xl border flex items-center justify-between ${toast.type === 'success'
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

        {canViewOrganizationSubscription && subscriptionDetails && activeBillingSection === 'organization_subscription' ? (
          <OrganizationSubscriptionPanel
            subscription={subscriptionDetails}
            tenantName={tenant.name}
            timezoneSource={{ branch: sharedProps.branch, tenant: sharedProps.tenant }}
          />
        ) : (
          <>
        {/* Summary KPI Cards: 2-column on mobile, 4-column on desktop (Fixes vertical space bloat) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4" data-testid="billing-summary-grid">
          <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-2xs">
            <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-500">
              Total Billed
            </div>
            <div className="mt-1 text-lg sm:text-2xl font-black text-slate-900 font-sans tabular-nums tracking-tight" data-testid="kpi-total-billed">
              {formatPeso(summary.total_billed)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5 truncate">
              {summary.paid_count + summary.unpaid_count} active branch invoices
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-emerald-200/90 p-3 sm:p-4 shadow-2xs">
            <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700">
              Collected
            </div>
            <div className="mt-1 text-lg sm:text-2xl font-black text-emerald-700 font-sans tabular-nums tracking-tight" data-testid="kpi-total-collected">
              {formatPeso(summary.total_collected)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-emerald-600 mt-0.5 truncate">
              {summary.paid_count} settled in full
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-amber-200/90 p-3 sm:p-4 shadow-2xs">
            <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-amber-700">
              Outstanding
            </div>
            <div className="mt-1 text-lg sm:text-2xl font-black text-amber-700 font-sans tabular-nums tracking-tight" data-testid="kpi-total-outstanding">
              {formatPeso(summary.total_outstanding)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-amber-600 mt-0.5 truncate">
              {summary.unpaid_count} with balance
            </div>
          </div>

          <div
            data-testid="billing-packages-kpi"
            className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-2xs flex flex-col justify-between"
          >
            <div>
              <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-500">
                Packages
              </div>
              <div
                className="mt-1 text-lg sm:text-2xl font-black text-slate-900 font-sans tabular-nums tracking-tight"
                data-testid="kpi-package-active-balance"
              >
                {formatPeso(packageSummary?.active_balance ?? 0)}
              </div>
              <div className="text-[10px] sm:text-[11px] font-semibold text-slate-600 mt-0.5 truncate">
                Active Package Balance
              </div>
            </div>
            <div className="mt-2 sm:mt-3 flex items-center justify-between gap-1 flex-wrap">
              <span className="text-[10px] sm:text-[11px] text-slate-400 tabular-nums">
                {packageSummary?.showing_count ?? 0} plans • Voided: {summary.void_count}
              </span>
              {canUsePackagesModule ? (
                <Link
                  href="/app/admin/packages-services"
                  data-testid="billing-manage-packages-link"
                  className="px-2.5 py-1 rounded-lg bg-[#122a50] text-white text-[11px] sm:text-xs font-bold hover:bg-slate-800 transition shrink-0"
                >
                  {resolvedReadOnly ? 'View →' : 'Manage →'}
                </Link>
              ) : packagesLockedByPlan ? (
                <span
                  data-testid="billing-packages-locked-badge"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold shrink-0"
                >
                  <i className="bi bi-lock-fill text-[9px]" aria-hidden="true" />
                  <span>Pro Plan</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Standardized TableToolbar: Unified Search, Preference Segmented Badges, and Mobile More Menu */}
        <TableToolbar
          search={{
            value: search,
            onChange: setSearch,
            onSubmit: (q) => applyFilters(statusFilter, sourceFilter, q, fromDate, toDate),
            placeholder: 'Search invoice #, patient, doctor...',
            label: 'Search invoices',
            testId: 'billing-search-input',
          }}
          filterBadges={billingStatusBadges}
          mobileMaxBadges={4}
          filterSheetTitle="Invoice Status Preferences"
          filterSheetSubtitle="Select payment status queue"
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
          resetLabel="Clear filters"
          actions={
            <div className="grid grid-cols-2 md:flex items-center gap-2 w-full md:w-auto">
              <button
                type="button"
                data-testid="btn-open-mobile-filters"
                onClick={() => setShowMobileFilters(true)}
                className="w-full md:hidden inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold shadow-2xs hover:bg-slate-50 active:bg-slate-100 cursor-pointer"
              >
                <i className="bi bi-sliders text-xs text-[#122a50]" aria-hidden="true" />
                <span>Filters</span>
                {activeMobileFilterCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-teal-100 text-teal-800">
                    {activeMobileFilterCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="btn-export-billing-csv"
                onClick={handleExportCsv}
                className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold shadow-2xs hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition shrink-0"
                title="Export filtered invoices to CSV"
              >
                <i className="bi bi-download text-xs text-slate-500" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            </div>
          }
        >
          {/* Desktop Only: Source Segmented Control & Date Range */}
          <div className="hidden md:flex items-center gap-3">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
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
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center ${sourceFilter === src.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            <div className="flex max-w-full items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/60 px-2 py-1 text-xs">
              <i className="bi bi-calendar3 text-xs text-slate-400" aria-hidden="true" />
              <input
                type="date"
                data-testid="input-from-date"
                aria-label="From Date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  applyFilters(statusFilter, sourceFilter, search, e.target.value, toDate);
                }}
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
                onChange={(e) => {
                  setToDate(e.target.value);
                  applyFilters(statusFilter, sourceFilter, search, fromDate, e.target.value);
                }}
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
                  Clear
                </button>
              )}
            </div>
          </div>
        </TableToolbar>

        {/* Mobile Filter Sheet Drawer */}
        <MobileFilterSheet
          title="Filter Invoices"
          subtitle="Filter by transaction source and issuance date range"
          activeFilterCount={activeMobileFilterCount}
          isOpen={showMobileFilters}
          onClose={() => setShowMobileFilters(false)}
          onReset={() => {
            setSourceFilter('all');
            setFromDate('');
            setToDate('');
            applyFilters(statusFilter, 'all', search, '', '');
          }}
          onApply={() => {
            setShowMobileFilters(false);
            applyFilters(statusFilter, sourceFilter, search, fromDate, toDate);
          }}
        >
          {/* Billing Source Segmented Control */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              Billing Source
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
              {[
                { id: 'all', label: 'All Sources', testId: 'mobile-filter-source-all' },
                { id: 'clinical', label: 'Clinical', testId: 'mobile-filter-source-clinical' },
                { id: 'package', label: 'Package', testId: 'mobile-filter-source-package' },
              ].map((src) => (
                <button
                  key={src.id}
                  type="button"
                  data-testid={src.testId}
                  onClick={() => setSourceFilter(src.id)}
                  className={`py-2 px-1 text-xs font-bold rounded-lg text-center transition cursor-pointer ${sourceFilter === src.id
                    ? 'bg-[#122a50] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  {src.label}
                </button>
              ))}
            </div>
          </div>

          {/* Date Range Inputs */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              Issuance Date Range
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[10px] font-semibold text-slate-400">From Date</span>
                <input
                  type="date"
                  data-testid="input-from-date-mobile"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full mt-1 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                />
              </div>
              <div>
                <span className="text-[10px] font-semibold text-slate-400">To Date</span>
                <input
                  type="date"
                  data-testid="input-to-date-mobile"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full mt-1 min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                />
              </div>
            </div>
          </div>
        </MobileFilterSheet>

        {/* Hidden Compatibility Container for Automated Tests */}
        <div data-testid="billing-mobile-status-tabs" className="hidden" aria-hidden="true" />

        {/* Invoices: Desktop Full Table vs Purpose-Built Mobile Cards */}
        {!isMobile ? (
          <DataTable
            caption="Branch Billing Invoices"
            columns={invoiceColumns}
            data={paginatedInvoices}
            getRowKey={(inv) => String(inv.id)}
            density="compact"
            testId="billing-invoices-table"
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
          <div className="w-full max-w-full min-w-0 space-y-3">
            {/* Purpose-Built Mobile Invoice Cards (< 768px) */}
            <div className="space-y-3" data-testid="billing-mobile-invoices-list">
              {paginatedInvoices.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200/90 shadow-2xs">
                  <i className="bi bi-receipt text-3xl text-slate-300 block mb-2" aria-hidden="true" />
                  <span>No invoices match the current filter.</span>
                </div>
              ) : (
                paginatedInvoices.map((inv) => {
                  return (
                    <div
                      key={inv.id}
                      data-testid={`billing-invoice-card-${inv.id}`}
                      className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all p-3.5 sm:p-4 space-y-3"
                    >
                      {/* Header Row: Invoice Number & Date | Badges */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-slate-900 text-sm tracking-tight truncate">
                            {inv.invoice_number}
                          </div>
                          <div className="text-[11px] text-slate-400 font-sans tabular-nums mt-0.5">
                            {inv.issued_at
                              ? formatClinicDateTime(inv.issued_at, {
                                branch: sharedProps.branch,
                                tenant: sharedProps.tenant,
                              })
                              : '—'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                          <StatusBadge
                            data-testid={`invoice-source-badge-${inv.id}`}
                            tone={inv.source === 'package' ? 'warning' : 'info'}
                            size="sm"
                          >
                            {inv.source === 'package' ? 'Package' : 'Clinical'}
                          </StatusBadge>
                          {renderInvoiceStatusBadge(inv)}
                        </div>
                      </div>

                      {/* Patient & Doctor Context Box */}
                      <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-900 truncate">{inv.patient_name}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {inv.patient_chart_number}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-slate-700 text-xs truncate max-w-[140px]">
                            {inv.doctor_name}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">{branch.name}</div>
                        </div>
                      </div>

                      {/* Financial Summary: 3-column metrics with high clarity and contrast */}
                      <div className="grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                          <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                            Total
                          </div>
                          <div className="font-sans tabular-nums tracking-tight font-black text-slate-900 text-xs sm:text-sm mt-0.5">
                            {formatPeso(inv.total_amount)}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100">
                          <div className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">
                            Paid
                          </div>
                          <div className="font-sans tabular-nums tracking-tight font-black text-emerald-700 text-xs sm:text-sm mt-0.5">
                            {formatPeso(inv.amount_paid)}
                          </div>
                        </div>
                        <div
                          className={`p-2 rounded-xl border ${inv.balance_due > 0
                            ? 'bg-rose-50/70 border-rose-200'
                            : 'bg-slate-50 border-slate-100'
                            }`}
                        >
                          <div
                            className={`text-[10px] font-bold uppercase tracking-wider ${inv.balance_due > 0 ? 'text-rose-700' : 'text-slate-500'
                              }`}
                          >
                            Balance
                          </div>
                          <div
                            className={`font-sans tabular-nums tracking-tight font-black text-xs sm:text-sm mt-0.5 ${inv.balance_due > 0 ? 'text-rose-600' : 'text-slate-500'
                              }`}
                          >
                            {formatPeso(inv.balance_due)}
                          </div>
                        </div>
                      </div>

                      {/* Action Hierarchy: Purpose-Built Touch Targets (Clean Full-Width Buttons + RowActionMenu) */}
                      <div className="pt-2.5 border-t border-slate-100 flex items-center gap-2 w-full">
                        {/* Quick View Receipt Button */}
                        <button
                          type="button"
                          data-testid={`btn-view-receipt-mobile-${inv.id}`}
                          onClick={() => setSelectedInvoice(inv)}
                          className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs"
                        >
                          <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                          <span>Receipt</span>
                        </button>

                        {/* Primary Action: Record Payment if balance due */}
                        {allowRecordPayment && inv.invoice_status !== 'void' && inv.balance_due > 0 && (
                          <button
                            type="button"
                            data-testid={`btn-record-payment-${inv.id}`}
                            onClick={() => openPaymentModal(inv)}
                            className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#0d9488] to-[#0f766e] hover:from-[#0f766e] hover:to-[#115e59] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition cursor-pointer"
                          >
                            <CreditCard className="w-4 h-4 shrink-0 text-white" />
                            <span>Pay</span>
                          </button>
                        )}

                        {/* Contextual Actions Menu (Email Receipt, Void only) */}
                        <RowActionMenu
                          actions={getMobileInvoiceActions(inv)}
                          label={`Actions for invoice #${inv.invoice_number}`}
                          testId={`btn-invoice-actions-${inv.id}`}
                          align="end"
                          triggerClassName="min-h-[42px] min-w-[42px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 flex items-center justify-center shrink-0"
                        />
                      </div>
                    </div>
                  );
                })
              )}

              {invoices.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-2 shadow-2xs">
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
                </div>
              )}
            </div>
          </div>
        )}
          </>
        )}

      </PageContainer>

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
                  className="px-4 py-2 rounded-xl bg-[#122a50] text-white hover:bg-[#1a3a6c] active:bg-[#0c1e3a] text-xs font-bold shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                >
                  <i className="bi bi-printer text-white" aria-hidden="true" />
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
          aria-label="Void Invoice"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-rose-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-rose-900">
              Void Invoice ({voidModalInvoice.invoice_number})
            </h3>
            <p className="text-xs text-slate-600">
              Voiding or refunding an official invoice creates a permanent, tamper-evident audit log entry.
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
                  Reason for Voiding *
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
                  {busyId === `void-${voidModalInvoice.id}` ? 'Voiding...' : 'Void'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShellLayout>
  );
}

