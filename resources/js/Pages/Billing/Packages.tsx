import React, { useMemo, useState } from 'react';
import * as InertiaReact from '@inertiajs/react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { DEFAULT_PAGE_SIZE_OPTIONS, TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { Pencil, Archive } from 'lucide-react';
import type { SharedInertiaProps } from '@/types/inertia';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import { getCsrfToken } from '@/lib/csrf';
import { formatPeso } from '@/lib/formatPeso';
import { useIsMobile } from '@/hooks/useIsMobile';

export interface ClinicPackageItem {
    id: number;
    tenant_id: number;
    package_name: string;
    payment_type: 'Installment' | 'Full Payment';
    discount_percent: string | number;
    contract_amount: string | number;
    status: 'ACTIVE' | 'ARCHIVED';
    patient_packages_count?: number;
    created_at: string;
    created_by?: number;
    creator?: {
        id: number;
        name?: string;
        first_name?: string;
        last_name?: string;
    };
}

interface PackagesProps {
    packages: {
        data: ClinicPackageItem[];
        current_page: number;
        last_page: number;
        total: number;
        per_page: number;
        from?: number | null;
        to?: number | null;
    };
    filters?: {
        search?: string;
        status?: string;
        payment_type?: string;
    };
    isReadOnly?: boolean;
    canManagePackages?: boolean;
}

export default function Packages({ packages, filters, isReadOnly, canManagePackages }: PackagesProps) {
    const pageProps = (typeof InertiaReact.usePage === 'function' ? InertiaReact.usePage<SharedInertiaProps>()?.props : null) ?? ({} as Partial<SharedInertiaProps>);
    const effectiveAccess = pageProps.effectiveAccess ?? pageProps.navigation?.effective_access ?? null;
    const resolvedReadOnly =
        isReadOnly !== undefined
            ? isReadOnly
            : Boolean(effectiveAccess?.is_read_only ?? pageProps.navigation?.is_read_only ?? false);
    const canMutate =
        !resolvedReadOnly &&
        (canManagePackages !== undefined
            ? canManagePackages
            : effectiveAccess
              ? Boolean(effectiveAccess.actions?.packages_manage)
              : true);
    const [search, setSearch] = useState(filters?.search || '');
    const isMobile = useIsMobile(768);
    const [statusFilter, setStatusFilter] = useState(filters?.status || 'ALL');
    const [paymentTypeFilter, setPaymentTypeFilter] = useState(filters?.payment_type || 'ALL');

    // Modals
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [editingPackage, setEditingPackage] = useState<ClinicPackageItem | null>(null);
    const [archivingPackage, setArchivingPackage] = useState<ClinicPackageItem | null>(null);

    // Form states
    const [formName, setFormName] = useState('');
    const [formPaymentType, setFormPaymentType] = useState<'Installment' | 'Full Payment'>('Installment');
    const [formDiscount, setFormDiscount] = useState<number | string>(0);
    const [formAmount, setFormAmount] = useState<number | string>('');
    const [formError, setFormError] = useState<string | null>(null);
    const [archiveError, setArchiveError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    React.useEffect(() => {
        if (!isCreateModalOpen && !editingPackage && !archivingPackage) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || isSubmitting) return;
            if (archivingPackage) {
                setArchivingPackage(null);
                setArchiveError(null);
                return;
            }
            if (editingPackage) {
                setEditingPackage(null);
                return;
            }
            if (isCreateModalOpen) {
                setIsCreateModalOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isCreateModalOpen, editingPackage, archivingPackage, isSubmitting]);

    const handleFilterChange = (newStatus: string, newType: string, nextSearch?: string) => {
        const resolvedSearch = nextSearch !== undefined ? nextSearch : search;
        setStatusFilter(newStatus);
        setPaymentTypeFilter(newType);
        router.get(
            '/app/billing/packages',
            {
                search: resolvedSearch || undefined,
                status: newStatus !== 'ALL' ? newStatus : undefined,
                payment_type: newType !== 'ALL' ? newType : undefined,
                per_page: packages.per_page || undefined,
            },
            { preserveState: true, preserveScroll: true, replace: true }
        );
    };

    const handleSearchSubmit = (nextSearch?: string) => {
        const resolvedSearch = nextSearch !== undefined ? nextSearch : search;
        router.get(
            '/app/billing/packages',
            {
                search: resolvedSearch || undefined,
                status: statusFilter !== 'ALL' ? statusFilter : undefined,
                payment_type: paymentTypeFilter !== 'ALL' ? paymentTypeFilter : undefined,
                per_page: packages.per_page || undefined,
            },
            { preserveState: true, preserveScroll: true, replace: true }
        );
    };

    const openCreateModal = () => {
        setFormName('');
        setFormPaymentType('Installment');
        setFormDiscount(0);
        setFormAmount('');
        setFormError(null);
        setIsCreateModalOpen(true);
    };

    const openEditModal = (pkg: ClinicPackageItem) => {
        setEditingPackage(pkg);
        setFormName(pkg.package_name);
        setFormPaymentType(pkg.payment_type);
        setFormDiscount(pkg.discount_percent);
        setFormAmount(pkg.contract_amount);
        setFormError(null);
    };

    const handleCreateSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError(null);
        setIsSubmitting(true);

        try {
            const res = await fetch('/app/billing/packages', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
                body: JSON.stringify({
                    package_name: formName,
                    payment_type: formPaymentType,
                    discount_percent: Number(formDiscount) || 0,
                    contract_amount: Number(formAmount) || 0,
                }),
            });

            const parsed = await safeJson<{ message?: string; errors?: Record<string, string[]> }>(res);
            if (!parsed.ok) {
                setFormError(parsed.errorMessage || 'Failed to create package.');
                return;
            }

            setIsCreateModalOpen(false);
            router.reload({ only: ['packages'] });
        } catch (err: unknown) {
            setFormError(extractAxiosError(err, 'Network error while creating package.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleEditSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingPackage) return;
        setFormError(null);
        setIsSubmitting(true);

        try {
            const res = await fetch(`/app/billing/packages/${editingPackage.id}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
                body: JSON.stringify({
                    package_name: formName,
                    payment_type: formPaymentType,
                    discount_percent: Number(formDiscount) || 0,
                    contract_amount: Number(formAmount) || 0,
                }),
            });

            const parsed = await safeJson<{ message?: string; errors?: Record<string, string[]> }>(res);
            if (!parsed.ok) {
                setFormError(parsed.errorMessage || 'Failed to update package.');
                return;
            }

            setEditingPackage(null);
            router.reload({ only: ['packages'] });
        } catch (err: unknown) {
            setFormError(extractAxiosError(err, 'Network error while updating package.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleArchiveSubmit = async () => {
        if (!archivingPackage) return;
        setArchiveError(null);
        setIsSubmitting(true);

        try {
            const res = await fetch(`/app/billing/packages/${archivingPackage.id}/archive`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                },
            });

            const parsed = await safeJson<{ message?: string; errors?: Record<string, string[]> }>(res);
            if (!parsed.ok) {
                setArchiveError(parsed.errorMessage || 'Failed to archive package.');
                return;
            }

            setArchivingPackage(null);
            setArchiveError(null);
            router.reload({ only: ['packages'] });
        } catch (err: unknown) {
            setArchiveError(extractAxiosError(err, 'Network error while archiving package.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const packageColumns = useMemo<DataTableColumn<ClinicPackageItem>[]>(
        () => [
            {
                key: 'package_name',
                header: 'Package Name',
                kind: 'text',
                className: 'w-[23%]',
                sortValue: (pkg) => pkg.package_name,
                render: (pkg) => (
                    <div className="min-w-0">
                        <div className="font-bold text-slate-900 text-sm truncate" title={pkg.package_name}>{pkg.package_name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">ID: #{pkg.id}</div>
                    </div>
                ),
            },
            {
                key: 'created',
                header: 'Created',
                kind: 'date',
                className: 'w-[14%]',
                sortValue: (pkg) => pkg.created_at,
                render: (pkg) => (
                    <div className="min-w-0">
                        <span className="block font-medium text-slate-900 truncate" title={pkg.creator?.name || 'Clinic Admin'}>
                            {pkg.creator?.name ||
                                (pkg.creator?.first_name
                                    ? `${pkg.creator.first_name} ${pkg.creator.last_name}`
                                    : 'Clinic Admin')}
                        </span>
                        <span className="block text-[11px] text-slate-400 font-sans tabular-nums">
                            {pkg.created_at ? new Date(pkg.created_at).toLocaleDateString() : '—'}
                        </span>
                    </div>
                ),
            },
            {
                key: 'payment_type',
                header: 'Structure',
                kind: 'text',
                align: 'center',
                className: 'w-[12%] text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                sortValue: (pkg) => pkg.payment_type,
                render: (pkg) => (
                    <StatusBadge
                        dot
                        size="sm"
                        tone={pkg.payment_type === 'Installment' ? 'warning' : 'info'}
                    >
                        {pkg.payment_type}
                    </StatusBadge>
                ),
            },
            {
                key: 'contract_amount',
                header: 'Amount',
                kind: 'currency',
                align: 'right',
                className: 'w-[11%] text-right',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortValue: (pkg) => Number(pkg.contract_amount),
                render: (pkg) => (
                    <span className="font-bold text-slate-900 text-sm font-sans tabular-nums">
                        {formatPeso(pkg.contract_amount)}
                    </span>
                ),
            },
            {
                key: 'discount',
                header: 'Discount',
                kind: 'number',
                align: 'right',
                className: 'w-[12%] text-right',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortValue: (pkg) => Number(pkg.discount_percent),
                render: (pkg) =>
                    Number(pkg.discount_percent) > 0 ? (
                        <span className="font-sans tabular-nums font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-xs">
                            {Number(pkg.discount_percent)}% OFF
                        </span>
                    ) : (
                        <span className="text-slate-400">—</span>
                    ),
            },
            {
                key: 'enrollees',
                header: 'Enrollees',
                kind: 'number',
                align: 'center',
                className: 'w-[11%] text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                sortValue: (pkg) => pkg.patient_packages_count ?? 0,
                render: (pkg) => {
                    const isApplied = (pkg.patient_packages_count ?? 0) > 0;
                    return (
                        <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold font-sans tabular-nums ${
                                isApplied
                                    ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                    : 'bg-slate-100 text-slate-500'
                            }`}
                            title={
                                isApplied
                                    ? 'Active patient contracts lock pricing and payment structure'
                                    : undefined
                            }
                        >
                            {isApplied && <i className="bi bi-lock-fill text-[10px] text-purple-600" aria-hidden="true" />}
                            <span>
                                {pkg.patient_packages_count ?? 0} {isApplied ? 'Enrolled' : 'None'}
                            </span>
                        </span>
                    );
                },
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                align: 'center',
                className: 'w-[8.5%] text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                render: (pkg) => (
                    <StatusBadge tone={pkg.status === 'ARCHIVED' ? 'neutral' : 'success'} size="sm">
                        {pkg.status}
                    </StatusBadge>
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                align: 'center',
                className: 'w-[8.5%] text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                render: (pkg) => {
                    const isArchived = pkg.status === 'ARCHIVED';
                    if (!canMutate) {
                        return <span className="text-[11px] font-semibold text-slate-400">Read-Only</span>;
                    }

                    const actions: RowAction[] = [
                        {
                            key: 'edit',
                            label: 'Edit Package',
                            icon: <Pencil className="h-3.5 w-3.5" />,
                            testId: `btn-edit-package-${pkg.id}`,
                            onSelect: () => openEditModal(pkg),
                        },
                        ...(!isArchived
                            ? [
                                  {
                                      key: 'archive',
                                      label: 'Archive Package',
                                      icon: <Archive className="h-3.5 w-3.5" />,
                                      destructive: true,
                                      testId: `btn-archive-package-${pkg.id}`,
                                      onSelect: () => {
                                          setArchiveError(null);
                                          setArchivingPackage(pkg);
                                      },
                                  },
                              ]
                            : []),
                    ];

                    return (
                        <RowActionMenu
                            actions={actions}
                            label={`Open actions for package ${pkg.package_name}`}
                            testId={`btn-package-actions-${pkg.id}`}
                            align="center"
                        />
                    );
                },
            },
        ],
        [canMutate]
    );

    const packagesToolbar = (
        <TableToolbar
            embedded
            search={{
                value: search,
                onChange: setSearch,
                onSubmit: (val) => handleSearchSubmit(val),
                placeholder: 'Search package name...',
                label: 'Search packages',
                testId: 'packages-search-input',
            }}
            hasActiveFilters={search !== '' || statusFilter !== 'ALL' || paymentTypeFilter !== 'ALL'}
            onResetFilters={() => {
                setSearch('');
                handleFilterChange('ALL', 'ALL', '');
            }}
        >
            {/* Status Filter */}
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 text-xs">
                {(['ALL', 'ACTIVE', 'ARCHIVED'] as const).map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => handleFilterChange(s, paymentTypeFilter)}
                        className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                            statusFilter === s
                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        {s === 'ALL' ? 'All Status' : s}
                    </button>
                ))}
            </div>

            {/* Payment Type Filter */}
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 text-xs">
                {(['ALL', 'Installment', 'Full Payment'] as const).map((t) => (
                    <button
                        key={t}
                        type="button"
                        onClick={() => handleFilterChange(statusFilter, t)}
                        className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                            paymentTypeFilter === t
                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        {t === 'ALL' ? 'All Types' : t}
                    </button>
                ))}
            </div>
        </TableToolbar>
    );

    const packagesPaginationInertia = useMemo(
        () => ({
            url: '/app/billing/packages',
            params: {
                search: search || undefined,
                status: statusFilter !== 'ALL' ? statusFilter : undefined,
                payment_type: paymentTypeFilter !== 'ALL' ? paymentTypeFilter : undefined,
            },
            preserveState: true,
            preserveScroll: true,
            replace: true,
        }),
        [search, statusFilter, paymentTypeFilter]
    );

    return (
        <AppShellLayout activeSection="packages" title="Clinic Packages & Installment Plans">
            <Head title="Clinic Packages & Amortization Plans — DENTRA" />

            {/* Header */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs text-[#122a50] mb-6">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-[#0d9488] font-bold tracking-widest text-xs uppercase">Billing &amp; Financial Operations</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-slate-600 text-xs">Multi-Visit Treatment Contracts</span>
                        </div>
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#122a50] mt-1">
                            Clinic Packages & Installment Plans
                        </h1>
                        <p className="text-slate-600 text-xs mt-0.5">
                            Reusable orthodontic, cosmetic, and multi-visit treatment packages with structured installment plans.
                        </p>
                    </div>

                    <div className="flex items-center gap-3 w-full sm:w-auto">
                        {canMutate ? (
                            <button
                                type="button"
                                data-testid="btn-create-clinic-package"
                                data-sidebar-action="create-package-btn"
                                onClick={openCreateModal}
                                className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] md:min-h-9 w-full sm:w-auto bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold text-xs rounded-xl shadow-xs transition-all active:scale-95 cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                </svg>
                                <span>Create Package</span>
                            </button>
                        ) : (
                            <span
                                data-testid="packages-readonly-badge"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold"
                            >
                                Historical Read-Only View
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-6 w-full flex-1">
                {!isMobile ? (
                    <DataTable
                        caption="Clinic Packages and Installment Plans"
                        columns={packageColumns}
                        data={packages.data}
                        getRowKey={(pkg) => String(pkg.id)}
                        density="compact"
                        tableLayout="fixed"
                        testId="packages-table"
                        toolbar={packagesToolbar}
                        emptyState={{
                            icon: 'bi-box-seam',
                            title: 'No clinic packages found',
                            description: 'No clinic packages found matching the selected filters.',
                            actionLabel: canMutate ? 'Create your first clinic package' : undefined,
                            onAction: canMutate ? openCreateModal : undefined,
                            secondaryActionLabel:
                                search !== '' || statusFilter !== 'ALL' || paymentTypeFilter !== 'ALL'
                                    ? 'Clear filters'
                                    : undefined,
                            onSecondaryAction: () => {
                                setSearch('');
                                handleFilterChange('ALL', 'ALL', '');
                            },
                        }}
                        pagination={
                            <TablePagination
                                meta={packages}
                                pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                inertia={packagesPaginationInertia}
                                itemLabel="packages"
                                embedded
                                testId="packages-pagination"
                            />
                        }
                    />
                ) : (
                    <div className="w-full max-w-full min-w-0 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                        {packagesToolbar}

                        {/* Mobile Stacked Cards (< 768px, Fixes 84.2% Touch-Target Failure Rate) */}
                        <div className="divide-y divide-slate-100" data-testid="packages-mobile-cards-list">
                            {packages.data.length === 0 ? (
                                <div className="py-12 text-center text-slate-400 p-4">
                                    <i className="bi bi-box-seam text-3xl text-slate-300 block mb-2" aria-hidden="true" />
                                    <p className="font-medium text-xs">No clinic packages found matching the selected filters.</p>
                                    {canMutate && (
                                        <button
                                            type="button"
                                            onClick={openCreateModal}
                                            className="mt-3 text-blue-600 hover:text-blue-700 font-bold underline text-xs"
                                        >
                                            Create your first clinic package
                                        </button>
                                    )}
                                </div>
                            ) : (
                                packages.data.map((pkg) => {
                                    const isApplied = (pkg.patient_packages_count ?? 0) > 0;
                                    const isArchived = pkg.status === 'ARCHIVED';

                                    return (
                                        <div
                                            key={pkg.id}
                                            data-testid={`package-card-${pkg.id}`}
                                            className="p-4 space-y-3"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="font-bold text-slate-900 text-sm">{pkg.package_name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono">ID: #{pkg.id}</div>
                                                </div>
                                                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                                    <StatusBadge
                                                        tone={isArchived ? 'neutral' : 'success'}
                                                        size="sm"
                                                    >
                                                        {pkg.status}
                                                    </StatusBadge>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                                <div>
                                                    <div className="text-[10px] text-slate-500 font-bold uppercase">Structure</div>
                                                    <div className="mt-1">
                                                        <StatusBadge
                                                            dot
                                                            size="sm"
                                                            tone={pkg.payment_type === 'Installment' ? 'warning' : 'info'}
                                                        >
                                                            {pkg.payment_type}
                                                        </StatusBadge>
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className="text-[10px] text-slate-500 font-bold uppercase">Contract Amount</div>
                                                    <div className="font-sans tabular-nums tracking-tight font-bold text-slate-900 text-sm mt-0.5">
                                                        {formatPeso(pkg.contract_amount)}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between text-xs text-slate-600 bg-slate-50/70 p-2.5 rounded-xl border border-slate-100">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Discount:</span>
                                                    {Number(pkg.discount_percent) > 0 ? (
                                                        <span className="font-sans tabular-nums font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-[10px]">
                                                            {Number(pkg.discount_percent)}% OFF
                                                        </span>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-400">—</span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Enrollees:</span>
                                                    <span
                                                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold font-sans tabular-nums ${
                                                            isApplied
                                                                ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                                                : 'bg-slate-100 text-slate-500'
                                                        }`}
                                                    >
                                                        {pkg.patient_packages_count ?? 0} {isApplied ? 'Enrolled' : 'None'}
                                                    </span>
                                                </div>
                                            </div>

                                            {canMutate && (
                                                <div className="flex items-center gap-2 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => openEditModal(pkg)}
                                                        className="flex-1 min-h-[44px] px-3.5 py-2.5 text-slate-700 hover:text-blue-600 hover:bg-blue-50 border border-slate-200 rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 text-xs font-bold bg-white"
                                                    >
                                                        <i className="bi bi-pencil-square text-xs" aria-hidden="true" />
                                                        <span>Edit</span>
                                                    </button>

                                                    {!isArchived && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setArchiveError(null);
                                                                setArchivingPackage(pkg);
                                                            }}
                                                            className="flex-1 min-h-[44px] px-3.5 py-2.5 text-slate-700 hover:text-amber-700 hover:bg-amber-50 border border-slate-200 rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 text-xs font-bold bg-white"
                                                        >
                                                            <i className="bi bi-archive text-xs" aria-hidden="true" />
                                                            <span>Archive</span>
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {packages.data.length > 0 && (
                            <TablePagination
                                meta={packages}
                                pageSizeOptions={DEFAULT_PAGE_SIZE_OPTIONS}
                                inertia={packagesPaginationInertia}
                                itemLabel="packages"
                                embedded
                                testId="packages-pagination"
                            />
                        )}
                    </div>
                )}
            </div>

            {/* Create Package Modal */}
            {isCreateModalOpen && (
                <div
                    className="fixed inset-0 z-[1100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Create New Clinic Package"
                >
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                <span className="text-amber-500">❖</span> Create New Clinic Package
                            </h2>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setIsCreateModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 text-lg"
                            >
                                ✕
                            </button>
                        </div>

                        {formError && (
                            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium">
                                {formError}
                            </div>
                        )}

                        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Package Name <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    data-testid="input-package-name"
                                    id="packageName"
                                    value={formName}
                                    onChange={(e) => setFormName(e.target.value)}
                                    placeholder="e.g. Orthodontic Metal Braces Comprehensive"
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Payment Structure <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        data-testid="select-payment-type"
                                        value={formPaymentType}
                                        onChange={(e) => setFormPaymentType(e.target.value as any)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value="Installment">Installment (Monthly)</option>
                                        <option value="Full Payment">Full Payment</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Discount %</label>
                                    <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="0.01"
                                        data-testid="input-discount-percent"
                                        id="discountPercent"
                                        value={formDiscount}
                                        onChange={(e) => setFormDiscount(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Contract Amount (₱) <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="number"
                                    required
                                    min="0.01"
                                    step="0.01"
                                    data-testid="input-contract-amount"
                                    id="contractAmount"
                                    value={formAmount}
                                    onChange={(e) => setFormAmount(e.target.value)}
                                    placeholder="e.g. 50000.00"
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsCreateModalOpen(false)}
                                    className="px-4 py-2.5 min-h-[44px] md:min-h-9 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium cursor-pointer flex items-center justify-center"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-submit-create-package"
                                    disabled={isSubmitting}
                                    className="px-5 py-2.5 min-h-[44px] md:min-h-9 bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save Package'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Edit Package Modal (With Page 119 Contractual Edit-Lock Enforcement) */}
            {editingPackage && (
                <div
                    className="fixed inset-0 z-[1100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Edit Clinic Package"
                >
                    <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                <span>Edit Package: {editingPackage.package_name}</span>
                            </h2>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setEditingPackage(null)}
                                className="text-slate-400 hover:text-slate-600 text-lg"
                            >
                                ✕
                            </button>
                        </div>

                        {/* Page 119 Warning Notice */}
                        {(editingPackage.patient_packages_count ?? 0) > 0 ? (
                            <div className="mb-4 p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs flex items-start gap-2.5">
                                <svg className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                </svg>
                                <div>
                                    <div className="font-bold">Active Patient Contract Protection (Edit-Lock Active)</div>
                                    <div className="text-amber-800 mt-0.5">
                                        This package is applied to {editingPackage.patient_packages_count} patient(s). Its pricing, discount, and payment structure are locked to protect existing installment schedules.
                                    </div>
                                </div>
                            </div>
                        ) : null}

                        {formError && (
                            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium">
                                {formError}
                            </div>
                        )}

                        <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Package Name <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={formName}
                                    onChange={(e) => setFormName(e.target.value)}
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                        Payment Structure
                                    </label>
                                    <select
                                        disabled={(editingPackage.patient_packages_count ?? 0) > 0}
                                        value={formPaymentType}
                                        onChange={(e) => setFormPaymentType(e.target.value as any)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                                    >
                                        <option value="Installment">Installment (Monthly)</option>
                                        <option value="Full Payment">Full Payment</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Discount %</label>
                                    <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="0.01"
                                        disabled={(editingPackage.patient_packages_count ?? 0) > 0}
                                        value={formDiscount}
                                        onChange={(e) => setFormDiscount(e.target.value)}
                                        className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                    Contract Amount (₱)
                                </label>
                                <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    disabled={(editingPackage.patient_packages_count ?? 0) > 0}
                                    value={formAmount}
                                    onChange={(e) => setFormAmount(e.target.value)}
                                    className="w-full border border-slate-300 rounded-xl p-2.5 text-slate-900 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                                />
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setEditingPackage(null)}
                                    className="px-4 py-2.5 min-h-[44px] md:min-h-9 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium flex items-center justify-center"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="px-5 py-2.5 min-h-[44px] md:min-h-9 bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold rounded-xl shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Archive Confirmation Dialog */}
            {archivingPackage && (
                <div
                    className="fixed inset-0 z-[1100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Archive Clinic Package"
                >
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <h3 className="text-base font-bold text-slate-900 mb-2">
                            Archive Clinic Package?
                        </h3>
                        <p className="text-xs text-slate-600 mb-4 leading-relaxed">
                            Are you sure you want to archive <strong>"{archivingPackage.package_name}"</strong>? Active patient enrollments will remain valid, but this package will no longer be available for new enrollments.
                        </p>
                        {archiveError && (
                            <div
                                data-testid="archive-package-error"
                                className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium"
                            >
                                {archiveError}
                            </div>
                        )}
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    setArchiveError(null);
                                    setArchivingPackage(null);
                                }}
                                className="px-4 py-2.5 min-h-[44px] md:min-h-9 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 text-xs font-medium flex items-center justify-center"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                data-testid="btn-confirm-archive-package"
                                onClick={handleArchiveSubmit}
                                disabled={isSubmitting}
                                className="px-4 py-2.5 min-h-[44px] md:min-h-9 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl shadow-xs disabled:opacity-50 flex items-center justify-center cursor-pointer"
                            >
                                {isSubmitting ? 'Archiving...' : 'Yes, Archive Package'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}

