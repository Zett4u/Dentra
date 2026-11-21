import { useCallback, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import { ServiceCatalogPanel } from '@/Components/Admin/ServiceCatalogPanel';
import type { AdminBaseProps, FoundationProcedureTemplate } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ClinicPackagesPanel, type ClinicPackageItem } from '@/Pages/Billing/Packages';

type TabKey = 'packages' | 'services';

interface PackagesServicesProps extends AdminBaseProps {
    activeTab?: TabKey;
    packagesLocked?: boolean;
    packages: {
        data: ClinicPackageItem[];
        current_page: number;
        last_page: number;
        total: number;
        per_page: number;
        from?: number | null;
        to?: number | null;
    };
    filters?: { search?: string; status?: string; payment_type?: string };
    isReadOnly?: boolean;
    canManagePackages?: boolean;
    canManageCatalog?: boolean;
    procedureTemplates?: FoundationProcedureTemplate[];
}

const PAGE_URL = '/app/admin/packages-services';

/**
 * Unified Clinic Administrator console: ONE page, TWO management sections.
 *  - Clinic Packages (canonical `clinic_packages`)
 *  - Service & Procedure Fee Catalog (canonical `procedure_templates`)
 */
export default function PackagesServices({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions: _adminPermissions,
    seatGovernance = null,
    activeTab = 'packages',
    packagesLocked = false,
    packages,
    filters,
    isReadOnly = false,
    canManagePackages = false,
    canManageCatalog = false,
    procedureTemplates = [],
}: PackagesServicesProps) {
    const [tab, setTab] = useState<TabKey>(activeTab === 'services' ? 'services' : 'packages');

    const selectTab = useCallback((next: TabKey) => {
        setTab(next);
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.pathname = PAGE_URL;
            url.search = '';
            url.searchParams.set('tab', next);
            window.history.replaceState(window.history.state, '', url.toString());
        }
    }, []);

    const tabs: Array<{ key: TabKey; label: string; icon: string; count: number }> = [
        { key: 'packages', label: 'Clinic Packages', icon: 'bi-box-seam', count: packages?.total ?? 0 },
        { key: 'services', label: 'Clinic Services', icon: 'bi-card-checklist', count: procedureTemplates.length },
    ];

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="packages-services"
            title="Clinic Packages & Services"
        >
            <Head title="Clinic Packages & Services · Clinic Admin · DENTRA" />

            <div className="space-y-5 min-w-0 max-w-full" data-testid="packages-services-console">
                <header className="rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:px-5 shadow-2xs">
                    <nav className="flex items-center justify-between text-xs text-slate-500">
                        <div className="flex items-center gap-2 min-w-0">
                            <Link
                                href="/app/admin"
                                data-testid="breadcrumb-admin-home"
                                className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] hover:underline no-underline shrink-0"
                            >
                                <i className="bi bi-grid" aria-hidden="true" />
                                <span>Admin Overview</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="font-bold text-slate-800 truncate">Clinic Packages &amp; Services</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {seatGovernance && (
                                <span
                                    data-testid="admin-nav-plan-summary"
                                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 tabular-nums"
                                >
                                    <span>Plan: {seatGovernance.plan_code.replace('dentra_', '').replace('clinic-', '').toUpperCase()}</span>
                                    <span>•</span>
                                    <span>Seats: {seatGovernance.reserved_seats}/{seatGovernance.max_users}</span>
                                    {seatGovernance.subscription_version ? (
                                        <>
                                            <span>•</span>
                                            <span>v{seatGovernance.subscription_version}</span>
                                        </>
                                    ) : null}
                                </span>
                            )}
                            <Link
                                href="/app/admin"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition no-underline"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Back to Overview</span>
                            </Link>
                        </div>
                    </nav>
                </header>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div
                        role="tablist"
                        aria-label="Clinic Packages and Services sections"
                        className="flex items-center gap-1.5 overflow-x-auto min-w-0"
                    >
                        {tabs.map((t) => {
                            const isCurrent = tab === t.key;
                            return (
                                <button
                                    key={t.key}
                                    type="button"
                                    role="tab"
                                    id={`tab-${t.key}`}
                                    aria-selected={isCurrent}
                                    aria-controls={`panel-${t.key}`}
                                    data-testid={`tab-${t.key}`}
                                    onClick={() => selectTab(t.key)}
                                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition cursor-pointer whitespace-nowrap ${
                                        isCurrent
                                            ? 'bg-[#122a50] text-white shadow-xs'
                                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                                    }`}
                                >
                                    <i className={`bi ${t.icon}`} aria-hidden="true" />
                                    <span>{t.label}</span>
                                    <span
                                        className={`ml-1 text-[11px] px-1.5 py-0.5 rounded-full ${
                                            isCurrent ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                                        }`}
                                    >
                                        {t.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <p className="text-xs text-slate-500">
                        {tab === 'packages'
                            ? 'Reusable treatment packages, bundled procedures, and installment contracts.'
                            : 'Clinic procedure catalog and default service fees used by Quick Add and billing.'}
                    </p>
                </div>

                <section
                    role="tabpanel"
                    id="panel-packages"
                    aria-labelledby="tab-packages"
                    hidden={tab !== 'packages'}
                    data-testid="panel-packages"
                >
                    {tab === 'packages' &&
                        (packagesLocked ? (
                            <div
                                data-testid="packages-locked-notice"
                                className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
                            >
                                <strong>Clinic packages require a Pro plan.</strong> Upgrade your subscription to create
                                installment and multi-visit treatment packages. The Clinic Services catalog remains
                                available.
                            </div>
                        ) : (
                            <ClinicPackagesPanel
                                packages={packages}
                                filters={filters}
                                isReadOnly={isReadOnly}
                                canManagePackages={canManagePackages}
                                listingUrl={PAGE_URL}
                                listingParams={{ tab: 'packages' }}
                            />
                        ))}
                </section>

                <section
                    role="tabpanel"
                    id="panel-services"
                    aria-labelledby="tab-services"
                    hidden={tab !== 'services'}
                    data-testid="panel-services"
                >
                    {tab === 'services' && (
                        <ServiceCatalogPanel
                            procedureTemplates={procedureTemplates}
                            canManage={canManageCatalog && !isReadOnly}
                        />
                    )}
                </section>
            </div>
        </AppShellLayout>
    );
}
