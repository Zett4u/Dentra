import { useEffect } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import AdminDashboard from '@/Pages/Admin/Dashboard';
import { type AdminBaseProps, type DashboardOverviewData } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { formatCapabilityLabel, formatRoleLabel } from '@/lib/roleLabels';

export interface FoundationPageProps extends AdminBaseProps {
    dashboard?: DashboardOverviewData | null;
    architecture?: Record<string, unknown>;
}

export default function FoundationIndex(props: FoundationPageProps) {
    const {
        auth,
        tenant,
        branch,
        capabilities,
        navigation,
        effectiveAccess,
        isAdmin,
        dashboard = null,
    } = props;

    const resolvedRole =
        effectiveAccess?.role ??
        navigation?.effective_access?.role ??
        tenant?.role ??
        auth?.user?.role ??
        'staff';

    const resolvedIsAdmin =
        typeof isAdmin === 'boolean'
            ? isAdmin
            : Boolean(dashboard || ['org_owner', 'admin', 'branch_admin'].includes(resolvedRole));

    const isPlatformOperator = Boolean(
        auth?.user?.is_platform_operator ||
        auth?.user?.role === 'system' ||
        resolvedRole === 'super_admin'
    );

    useEffect(() => {
        if (typeof window !== 'undefined' && isPlatformOperator) {
            router.visit('/app/platform', { replace: true });
            return;
        }
        if (typeof window !== 'undefined' && resolvedIsAdmin && window.location.hash === '#team-section') {
            router.visit('/app/admin/staff', { replace: true });
        }
    }, [resolvedIsAdmin, isPlatformOperator]);

    if (isPlatformOperator) {
        return null;
    }

    if (resolvedIsAdmin) {
        return <AdminDashboard {...props} />;
    }

    const navItems = (navigation?.items ?? []).filter((item) => item.enabled);
    const permittedCapabilityList = Object.entries(capabilities ?? {})
        .filter(([, allowed]) => Boolean(allowed))
        .map(([cap]) => cap);

    const resolveItemHref = (route: string) => {
        const routeMap: Record<string, string> = {
            'dashboard': '/app/admin',
            'patients.index': '/app/patients',
            'appointments.index': '/app/calendar',
            'billing.invoices.index': '/app/billing',
            'reports.index': '/app/admin/reports',
            'exports.index': '/app/admin/exports',
        };
        return routeMap[route] ?? (route.startsWith('/') ? route : `/app/${route}`);
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="dashboard"
            title="Practice Workspace Overview"
        >
            <Head title="Practice Workspace · DENTRA" />

            <PageHeader
                eyebrow={`Clinical Workspace · ${tenant?.name || 'Dental Practice'}`}
                title="Practice Workspace & Role Summary"
                subtitle="Your active tenant, branch standing, and permitted clinical or operational modules."
            />

            <div className="space-y-6 mt-4" data-testid="non-admin-workspace-overview">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Active Branch</div>
                        <div className="text-lg font-bold text-slate-900 mt-1">{branch?.name ?? 'Main Clinic'}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{tenant?.name ?? 'Practice'}</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Your Standing</div>
                        <div className="text-lg font-bold text-slate-900 mt-1">
                            {formatRoleLabel(resolvedRole, effectiveAccess?.staff_category)}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                            Permissions: {permittedCapabilityList.length} enabled capability(ies)
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="permitted-capabilities-list">
                            {permittedCapabilityList.slice(0, 6).map((cap) => (
                                <span
                                    key={cap}
                                    data-capability={cap}
                                    className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium text-[11px]"
                                >
                                    {formatCapabilityLabel(cap)}
                                </span>
                            ))}
                        </div>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-[11px] font-bold uppercase text-slate-500">Available Modules</div>
                        <div className="text-lg font-bold text-slate-900 mt-1">{navItems.length}</div>
                        <div className="text-xs text-slate-500 mt-0.5">Scoped to your role &amp; subscription plan</div>
                    </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                    <h2 className="text-sm font-bold text-slate-900 mb-3">Quick Access</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {navItems.map((item) => (
                            <Link
                                key={item.id}
                                href={resolveItemHref(item.route)}
                                className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-[#122a50] hover:bg-slate-50 transition no-underline"
                            >
                                <i className={`bi ${item.icon} text-lg text-[#122a50]`} aria-hidden="true" />
                                <span className="text-xs font-bold text-slate-800">{item.label}</span>
                            </Link>
                        ))}
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}
