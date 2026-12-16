import { useState } from 'react';
import { getEndpointForLogoutCleanup } from '@/lib/webPush';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Layouts/AppShellLayout';
import { PageTransition, TapScale } from '@/Components/mobile/MotionPrimitives';
import { resolveMoreMenuSections } from '@/lib/mobileNav';
import { formatRoleLabel } from '@/lib/roleLabels';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { PwaInstallCard } from '@/Components/ui/PwaInstallCard';
import type { SharedInertiaProps } from '@/types/inertia';

export interface MoreSectionItem {
    id: string;
    label: string;
    href: string;
    icon: string;
    badge?: number | string | null;
    description?: string;
    isDestructive?: boolean;
}

export interface MoreSection {
    id: string;
    title: string;
    items: MoreSectionItem[];
}

export interface MoreSummary {
    role: string;
    branchName: string;
    tenantName: string;
    counts: {
        pendingFollowUpsCount: number;
        pendingInvitationsCount: number;
    };
    sections: MoreSection[];
}

export interface MorePageProps {
    moreSummary?: MoreSummary;
}

export default function MoreIndex({ moreSummary }: MorePageProps) {
    const page = usePage<SharedInertiaProps>();
    const user = page.props.auth?.user;
    const tenant = page.props.tenant;
    const branch = page.props.branch;
    const effectiveAccess = page.props.effectiveAccess;
    const capabilities = page.props.capabilities ?? {};

    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isSwitchingContext, setIsSwitchingContext] = useState(false);

    const activeRole = moreSummary?.role || effectiveAccess?.role || tenant?.role || user?.role || 'staff';
    const roleBadge = formatRoleLabel(activeRole, effectiveAccess?.staff_category);
    const clinicName = moreSummary?.tenantName || tenant?.name || 'Clinic';
    const branchName = moreSummary?.branchName || branch?.name || 'Main Branch';

    // Interactive Switchers Data
    const availableBranches = branch?.available_branches ?? (page.props.branches as Array<{ id: number; name: string }>) ?? [];
    const availableTenants = tenant?.available_tenants ?? (page.props.tenants as Array<{ id: number; name: string; role: string }>) ?? [];

    const handleSwitchBranch = (branchId: number) => {
        if (isSwitchingContext || !branchId || branchId === branch?.id) return;
        setIsSwitchingContext(true);
        router.flushAll?.();
        router.post(
            '/app/context/switch-branch',
            { branch_id: branchId },
            {
                preserveScroll: true,
                onFinish: () => setIsSwitchingContext(false),
            }
        );
    };

    const handleSwitchTenant = (tenantId: number) => {
        if (isSwitchingContext || !tenantId || tenantId === tenant?.id) return;
        setIsSwitchingContext(true);
        router.flushAll?.();
        router.post(
            '/app/context/switch-tenant',
            { tenant_id: tenantId },
            {
                onFinish: () => setIsSwitchingContext(false),
            }
        );
    };

    const handleLogout = async () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        const pushEndpoint = await getEndpointForLogoutCleanup();
        if (typeof document !== 'undefined') {
            document.cookie = 'dentra_sidebar_open=; path=/; max-age=0; SameSite=Lax';
        }
        router.flushAll?.();
        router.post('/logout', pushEndpoint ? { push_endpoint: pushEndpoint } : {}, {
            onFinish: () => setIsLoggingOut(false),
        });
    };

    // Resolve navigation sections from server moreSummary or fallback to resolveMoreMenuSections
    const rawSections =
        moreSummary?.sections && moreSummary.sections.length > 0
            ? moreSummary.sections
            : resolveMoreMenuSections({
                  user,
                  tenant,
                  branch,
                  role: activeRole,
                  effectiveAccess,
                  capabilities,
              });

    // Enforce strict security filter: NEVER show /app/platform/*, Inventory, Payroll, or Insurance!
    const sanitizedSections = rawSections
        .map((section) => ({
            ...section,
            items: section.items.filter((item) => {
                const href = item.href.toLowerCase();
                const label = item.label.toLowerCase();
                if (href.startsWith('/app/platform') || href.includes('platform')) return false;
                if (label.includes('inventory') || label.includes('payroll') || label.includes('insurance')) {
                    return false;
                }
                return true;
            }),
        }))
        .filter((section) => section.items.length > 0);

    // User initials for profile avatar
    const userName = user?.name || 'Clinician';
    const userInitials = userName
        .trim()
        .split(/\s+/)
        .map((w) => w[0] ?? '')
        .slice(0, 2)
        .join('')
        .toUpperCase() || 'DC';

    const isAdmin = Boolean(effectiveAccess?.is_admin) || ['org_owner', 'admin', 'branch_admin'].includes(activeRole.toLowerCase());
    const canManageSettings = isAdmin || Boolean(capabilities['settings.manage']);

    return (
        <AppShellLayout activeSection={'more' as any} title="More">
            <Head title="More — DENTRA V2" />

            <PageTransition>
                <div data-testid="mobile-more-page" className="max-w-2xl mx-auto space-y-5 sm:space-y-6 pb-10">
                    {/* Profile & Clinic Context Card */}
                    <section
                        aria-label="User Profile and Clinic Context"
                        className="dentra-glass-surface rounded-2xl border border-slate-200/80 p-3.5 sm:p-5 space-y-4"
                    >
                        <div className="flex items-start sm:items-center gap-3 sm:gap-3.5">
                            {/* Clinical Navy Avatar Tile */}
                            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#122a50] text-[#c5a059] flex items-center justify-center text-sm sm:text-base font-bold shadow-xs shrink-0 select-none">
                                {userInitials}
                            </div>

                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                    <h1 className="text-sm sm:text-base font-bold text-[#122a50] tracking-tight break-words">
                                        {userName}
                                    </h1>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200/80 text-teal-800 text-[11px] font-semibold shrink-0">
                                        {roleBadge}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 truncate mt-0.5">{user?.email}</p>
                                <p className="text-xs font-medium text-slate-600 flex items-center gap-1.5 mt-1 min-w-0">
                                    <i className="bi bi-buildings text-[#0d9488] text-xs shrink-0" aria-hidden="true" />
                                    <span className="truncate">
                                        {clinicName} • {branchName}
                                    </span>
                                </p>
                            </div>
                        </div>

                        {/* Interactive Context Switchers (when multiple branches or tenants exist) */}
                        {(availableTenants.length > 1 || availableBranches.length > 1) && (
                            <div className="pt-3 border-t border-slate-200/70 space-y-3">
                                {availableTenants.length > 1 && tenant && (
                                    <div>
                                        <label
                                            htmlFor="more-switch-tenant"
                                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                        >
                                            Switch Clinic Organization
                                        </label>
                                        <CustomSelect
                                            id="more-switch-tenant"
                                            disabled={isSwitchingContext}
                                            value={String(tenant.id)}
                                            onChange={(val) => handleSwitchTenant(Number(val))}
                                            ariaLabel="Switch Clinic Organization"
                                            sheetTitle="Switch Clinic Organization"
                                            searchable={availableTenants.length >= 6}
                                            options={availableTenants.map((t) => ({
                                                value: String(t.id),
                                                label: `${t.name} (${formatRoleLabel(t.role)})`,
                                            }))}
                                        />
                                    </div>
                                )}

                                {availableBranches.length > 1 && branch && (
                                    <div>
                                        <label
                                            htmlFor="more-switch-branch"
                                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                        >
                                            Switch Active Branch
                                        </label>
                                        <CustomSelect
                                            id="more-switch-branch"
                                            disabled={isSwitchingContext}
                                            value={String(branch.id)}
                                            onChange={(val) => handleSwitchBranch(Number(val))}
                                            ariaLabel="Switch Active Branch"
                                            sheetTitle="Switch Active Branch"
                                            searchable={availableBranches.length >= 6}
                                            options={availableBranches.map((b) => ({
                                                value: String(b.id),
                                                label: b.name,
                                            }))}
                                        />
                                    </div>
                                )}
                            </div>
                        )}
                    </section>

                    {/* Categorized Navigation List */}
                    <div className="space-y-5 sm:space-y-6">
                        {sanitizedSections.map((section) => (
                            <section
                                key={section.id}
                                data-testid={`more-section-${section.id}`}
                                aria-labelledby={`more-heading-${section.id}`}
                                className="space-y-2"
                            >
                                <h2
                                    id={`more-heading-${section.id}`}
                                    className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1"
                                >
                                    {section.title}
                                </h2>

                                <div className="dentra-glass-surface rounded-2xl border border-slate-200/80 overflow-hidden divide-y divide-slate-100/90">
                                    {section.items.map((item) => {
                                        const badgeCount =
                                            typeof item.badge === 'number'
                                                ? item.badge
                                                : typeof item.badge === 'string' && !isNaN(Number(item.badge))
                                                  ? Number(item.badge)
                                                  : 0;

                                        return (
                                            <TapScale key={item.id}>
                                                <Link
                                                    href={item.href}
                                                    data-testid={`more-item-${item.id}`}
                                                    className="flex items-center gap-3 px-3.5 sm:px-4 py-3 hover:bg-white/80 active:bg-slate-100/80 transition-colors no-underline text-slate-800 min-h-[52px] group select-none"
                                                >
                                                    {/* Soft Clinical Icon Tile */}
                                                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-50/90 border border-teal-200/60 text-[#0d9488] group-hover:bg-teal-100/70 flex items-center justify-center shrink-0 transition-colors">
                                                        <i className={`bi ${item.icon} text-base sm:text-lg leading-none`} aria-hidden="true" />
                                                    </div>

                                                    <div className="min-w-0 flex-1">
                                                        <span className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-[#0d9488] transition-colors leading-snug break-words block">
                                                            {item.label}
                                                        </span>
                                                        {'description' in item && Boolean(item.description) && (
                                                            <p className="text-[11px] sm:text-xs text-slate-500 line-clamp-2 mt-0.5 leading-snug">
                                                                {item.description}
                                                            </p>
                                                        )}
                                                    </div>

                                                    {/* Badge Count: ONLY rendered when > 0 */}
                                                    {badgeCount > 0 && (
                                                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-[#0d9488] text-white text-[11px] font-bold shrink-0 ml-auto mr-1">
                                                            {badgeCount}
                                                        </span>
                                                    )}

                                                    <i
                                                        className="bi bi-chevron-right text-xs text-slate-400 group-hover:text-slate-600 shrink-0 ml-auto transition-colors"
                                                        aria-hidden="true"
                                                    />
                                                </Link>
                                            </TapScale>
                                        );
                                    })}
                                </div>
                            </section>
                        ))}
                    </div>

                    {/* Account & Session Section */}
                    <section aria-labelledby="more-account-title" className="space-y-2">
                        <h2 id="more-account-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1">
                            Account &amp; Session
                        </h2>

                        <div className="dentra-glass-surface rounded-2xl border border-slate-200/80 overflow-hidden p-3 sm:p-3.5 space-y-3">
                            <PwaInstallCard
                                appName={tenant?.short_name || clinicName || 'DENTRA'}
                                logoUrl={tenant?.logo_url ?? null}
                                mode="contextual"
                            />

                            {canManageSettings && (
                                <TapScale>
                                    <Link
                                        href="/app/admin/settings"
                                        className="flex items-center gap-3 px-2.5 sm:px-3 py-2.5 rounded-xl hover:bg-white/80 active:bg-slate-100/80 transition-colors no-underline text-slate-800 min-h-[44px] group"
                                    >
                                        <div className="w-9 h-9 rounded-xl bg-slate-100/90 border border-slate-200/70 text-slate-600 group-hover:text-[#0d9488] flex items-center justify-center shrink-0 transition-colors">
                                            <i className="bi bi-gear text-base" aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <span className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-[#0d9488] transition-colors block leading-snug">
                                                Clinic Preferences &amp; Settings
                                            </span>
                                            <span className="text-[11px] sm:text-xs text-slate-500">Configure clinic defaults</span>
                                        </div>
                                        <i className="bi bi-chevron-right text-xs text-slate-400 shrink-0" aria-hidden="true" />
                                    </Link>
                                </TapScale>
                            )}

                            {/* CSRF-safe POST /logout Button */}
                            <TapScale>
                                <button
                                    type="button"
                                    disabled={isLoggingOut}
                                    onClick={handleLogout}
                                    data-testid="more-logout-btn"
                                    className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-rose-200 bg-rose-50/90 text-rose-700 text-xs sm:text-sm font-bold hover:bg-rose-100/80 active:bg-rose-100 disabled:opacity-50 transition-colors min-h-[48px] select-none cursor-pointer"
                                >
                                    <i className="bi bi-box-arrow-right text-base text-rose-600" aria-hidden="true" />
                                    <span>{isLoggingOut ? 'Signing Out...' : 'Sign Out of Clinic Session'}</span>
                                </button>
                            </TapScale>
                        </div>
                    </section>
                </div>
            </PageTransition>
        </AppShellLayout>
    );
}
