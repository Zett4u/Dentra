import React, { useState } from 'react';
import * as InertiaReact from '@inertiajs/react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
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

    const handleFilterChange = (newStatus: string, newType: string) => {
        setStatusFilter(newStatus);
        setPaymentTypeFilter(newType);
        router.get(
            '/app/billing/packages',
            {
                search: search || undefined,
                status: newStatus !== 'ALL' ? newStatus : undefined,
                payment_type: newType !== 'ALL' ? newType : undefined,
            },
            { preserveState: true, replace: true }
        );
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        router.get(
            '/app/billing/packages',
            {
                search: search || undefined,
                status: statusFilter !== 'ALL' ? statusFilter : undefined,
                payment_type: paymentTypeFilter !== 'ALL' ? paymentTypeFilter : undefined,
            },
            { preserveState: true, replace: true }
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

            {/* Controls & Filter Bar */}
            <div className="bg-white border-b border-slate-200">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Search Input */}
                    <form onSubmit={handleSearchSubmit} className="relative max-w-md w-full">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search package name..."
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl py-2.5 pl-9 pr-4 text-base sm:text-xs min-h-[44px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                        />
                        <svg className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                    </form>

                    {/* Filter Segmented Controls */}
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                        {/* Status Filter */}
                        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200">
                            {(['ALL', 'ACTIVE', 'ARCHIVED'] as const).map((s) => (
                                <button
                                    key={s}
                                    type="button"
                                    onClick={() => handleFilterChange(s, paymentTypeFilter)}
                                    className={`px-3 py-1.5 min-h-[44px] md:min-h-8 rounded-lg font-medium transition-colors flex items-center justify-center ${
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
                        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200">
                            {(['ALL', 'Installment', 'Full Payment'] as const).map((t) => (
                                <button
                                    key={t}
                                    type="button"
                                    onClick={() => handleFilterChange(statusFilter, t)}
                                    className={`px-3 py-1.5 min-h-[44px] md:min-h-8 rounded-lg font-medium transition-colors flex items-center justify-center ${
                                        paymentTypeFilter === t
                                            ? 'bg-white text-slate-900 shadow-xs font-bold'
                                            : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    {t === 'ALL' ? 'All Types' : t}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full flex-1">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                    {/* Desktop Table View */}
                    {!isMobile && (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-slate-700">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                                <tr>
                                    <th className="py-3.5 px-4">Package Name</th>
                                    <th className="py-3.5 px-4 text-left">Created Date & Creator</th>
                                    <th className="py-3.5 px-4">Payment Structure</th>
                                    <th className="py-3.5 px-4 text-right">Contract Amount</th>
                                    <th className="py-3.5 px-4 text-center">Discount</th>
                                    <th className="py-3.5 px-4 text-center">Active Enrollees</th>
                                    <th className="py-3.5 px-4 text-center">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {packages.data.length === 0 ? (
                                    <tr>
                                        <td colSpan={8} className="py-12 text-center text-slate-400">
                                            <svg className="w-10 h-10 mx-auto text-slate-300 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                            </svg>
                                            <p className="font-medium">No clinic packages found matching the selected filters.</p>
                                            {canMutate && (
                                                <button
                                                    type="button"
                                                    onClick={openCreateModal}
                                                    className="mt-3 text-blue-600 hover:text-blue-700 font-bold underline"
                                                >
                                                    Create your first clinic package
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ) : (
                                    packages.data.map((pkg) => {
                                        const isApplied = (pkg.patient_packages_count ?? 0) > 0;
                                        const isArchived = pkg.status === 'ARCHIVED';

                                        return (
                                            <tr key={pkg.id} className="hover:bg-slate-50/70 transition-colors">
                                                <td className="py-3.5 px-4">
                                                    <div className="font-bold text-slate-900 text-sm">{pkg.package_name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono">ID: #{pkg.id}</div>
                                                </td>
                                                <td className="py-3.5 px-4 text-left">
                                                    <span className="block font-medium text-slate-900">
                                                        {pkg.creator?.name || (pkg.creator?.first_name ? `${pkg.creator.first_name} ${pkg.creator.last_name}` : 'Clinic Admin')}
                                                    </span>
                                                    <span className="block text-[10px] text-slate-400 font-mono">
                                                        {pkg.created_at ? new Date(pkg.created_at).toLocaleDateString() : '—'}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span
                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                                                            pkg.payment_type === 'Installment'
                                                                ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                                                : 'bg-teal-50 text-teal-900 border border-teal-200'
                                                        }`}
                                                    >
                                                        <span className={`w-1.5 h-1.5 rounded-full ${pkg.payment_type === 'Installment' ? 'bg-amber-600' : 'bg-[#0d9488]'}`} />
                                                        {pkg.payment_type}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 text-sm">
                                                    {formatPeso(pkg.contract_amount)}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    {Number(pkg.discount_percent) > 0 ? (
                                                        <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                                            {Number(pkg.discount_percent)}% OFF
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400">—</span>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                                            isApplied
                                                                ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                                                : 'bg-slate-100 text-slate-500'
                                                        }`}
                                                        title={isApplied ? 'Active patient contracts lock pricing and payment structure' : undefined}
                                                    >
                                                        {isApplied && (
                                                            <svg className="w-3 h-3 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                                            </svg>
                                                        )}
                                                        {pkg.patient_packages_count ?? 0} {isApplied ? 'Enrolled' : 'None'}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        className={`inline-flex px-2 py-0.5 rounded-full font-bold text-[10px] uppercase tracking-wide ${
                                                            isArchived
                                                                ? 'bg-slate-200 text-slate-600'
                                                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                        }`}
                                                    >
                                                        {pkg.status}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    {canMutate ? (
                                                        <div className="inline-flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-edit-package-${pkg.id}`}
                                                                onClick={() => openEditModal(pkg)}
                                                                className="px-2.5 py-1.5 text-slate-700 hover:text-blue-600 hover:bg-blue-50 border border-slate-200 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1 text-xs font-semibold"
                                                                title="Edit Package"
                                                            >
                                                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                                </svg>
                                                                <span>Edit</span>
                                                            </button>

                                                            {!isArchived && (
                                                                <button
                                                                    type="button"
                                                                    data-testid={`btn-archive-package-${pkg.id}`}
                                                                    onClick={() => {
                                                                        setArchiveError(null);
                                                                        setArchivingPackage(pkg);
                                                                    }}
                                                                    className="px-2.5 py-1.5 text-slate-700 hover:text-amber-700 hover:bg-amber-50 border border-slate-200 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1 text-xs font-semibold"
                                                                    title="Archive Package"
                                                                >
                                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
                                                                    </svg>
                                                                    <span>Archive</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] font-semibold text-slate-400">Read-Only</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                    )}

                    {/* Mobile Stacked Cards (< 768px, Fixes 84.2% Touch-Target Failure Rate) */}
                    {isMobile && (
                    <div className="divide-y divide-slate-100" data-testid="packages-mobile-cards-list">
                        {packages.data.length === 0 ? (
                            <div className="py-12 text-center text-slate-400 p-4">
                                <svg className="w-10 h-10 mx-auto text-slate-300 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                </svg>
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
                                                <span
                                                    className={`inline-flex px-2 py-0.5 rounded-full font-bold text-[10px] uppercase tracking-wide ${
                                                        isArchived
                                                            ? 'bg-slate-200 text-slate-600'
                                                            : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                    }`}
                                                >
                                                    {pkg.status}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                            <div>
                                                <div className="text-[10px] text-slate-500 font-bold uppercase">Structure</div>
                                                <span
                                                    className={`inline-flex items-center gap-1.5 mt-0.5 px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                                        pkg.payment_type === 'Installment'
                                                            ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                                            : 'bg-teal-50 text-teal-900 border border-teal-200'
                                                    }`}
                                                >
                                                    <span className={`w-1.5 h-1.5 rounded-full ${pkg.payment_type === 'Installment' ? 'bg-amber-600' : 'bg-[#0d9488]'}`} />
                                                    {pkg.payment_type}
                                                </span>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-[10px] text-slate-500 font-bold uppercase">Contract Amount</div>
                                                <div className="font-mono font-bold text-slate-900 text-sm mt-0.5 tabular-nums">
                                                    {formatPeso(pkg.contract_amount)}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between text-xs text-slate-600">
                                            <div className="flex items-center gap-2">
                                                {Number(pkg.discount_percent) > 0 ? (
                                                    <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-[10px]">
                                                        {Number(pkg.discount_percent)}% OFF
                                                    </span>
                                                ) : (
                                                    <span className="text-[11px] text-slate-400">Standard Pricing</span>
                                                )}
                                                <span
                                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                                        isApplied
                                                            ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                                            : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                >
                                                    {pkg.patient_packages_count ?? 0} {isApplied ? 'Enrolled' : 'Enrollees'}
                                                </span>
                                            </div>
                                            <div className="text-[10px] text-slate-400 font-mono">
                                                {pkg.created_at ? new Date(pkg.created_at).toLocaleDateString() : '—'}
                                            </div>
                                        </div>

                                        {canMutate && (
                                            <div className="flex items-center gap-2 pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(pkg)}
                                                    className="flex-1 min-h-[44px] px-3.5 py-2.5 text-slate-700 hover:text-blue-600 hover:bg-blue-50 border border-slate-200 rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 text-xs font-bold bg-white"
                                                >
                                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                    </svg>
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
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
                                                        </svg>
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
                    )}

                    {/* Pagination Footer */}
                    {packages.last_page > 1 && (
                        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
                            <div>
                                Showing page <span className="font-bold">{packages.current_page}</span> of{' '}
                                <span className="font-bold">{packages.last_page}</span> ({packages.total} total)
                            </div>
                            <div className="flex items-center gap-2 w-full sm:w-auto">
                                {packages.current_page > 1 && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            router.get(
                                                '/app/billing/packages',
                                                {
                                                    search: search || undefined,
                                                    status: statusFilter !== 'ALL' ? statusFilter : undefined,
                                                    payment_type: paymentTypeFilter !== 'ALL' ? paymentTypeFilter : undefined,
                                                    page: packages.current_page - 1,
                                                },
                                                { preserveState: true, replace: true }
                                            )
                                        }
                                        className="flex-1 sm:flex-none px-4 py-2 min-h-[44px] md:min-h-8 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 font-bold flex items-center justify-center"
                                    >
                                        Previous
                                    </button>
                                )}
                                {packages.current_page < packages.last_page && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            router.get(
                                                '/app/billing/packages',
                                                {
                                                    search: search || undefined,
                                                    status: statusFilter !== 'ALL' ? statusFilter : undefined,
                                                    payment_type: paymentTypeFilter !== 'ALL' ? paymentTypeFilter : undefined,
                                                    page: packages.current_page + 1,
                                                },
                                                { preserveState: true, replace: true }
                                            )
                                        }
                                        className="flex-1 sm:flex-none px-4 py-2 min-h-[44px] md:min-h-8 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 font-bold flex items-center justify-center"
                                    >
                                        Next
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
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

