import { useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Layouts/AppShellLayout';
import { PageTransition, TapScale } from '@/Components/mobile/MotionPrimitives';
import { resolveMoreMenuSections } from '@/lib/mobileNav';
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

function formatRoleBadge(role?: string): string {
    if (!role) return 'Staff';
    switch (role.toLowerCase()) {
        case 'doctor':
            return 'Doctor';
        case 'dental_assistant':
            return 'Dental Assistant';
        case 'org_owner':
            return 'Clinic Owner';
        case 'admin':
            return 'Clinic Admin';
        case 'branch_admin':
            return 'Branch Admin';
        case 'staff':
            return 'Clinical Staff';
        default:
            return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    }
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
    const roleBadge = formatRoleBadge(activeRole);
    const clinicName = moreSummary?.tenantName || tenant?.name || 'Clinic';
    const branchName = moreSummary?.branchName || branch?.name || 'Main Branch';

    // Interactive Switchers Data
    const availableBranches = branch?.available_branches ?? (page.props.branches as Array<{ id: number; name: string }>) ?? [];
    const availableTenants = tenant?.available_tenants ?? (page.props.tenants as Array<{ id: number; name: string; role: string }>) ?? [];

    const handleSwitchBranch = (branchId: number) => {
        if (isSwitchingContext || !branchId || branchId === branch?.id) return;
        setIsSwitchingContext(true);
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
        router.post(
            '/app/context/switch-tenant',
            { tenant_id: tenantId },
            {
                onFinish: () => setIsSwitchingContext(false),
            }
        );
    };

    const handleLogout = () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        router.post('/logout', {}, {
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
                <div data-testid="mobile-more-page" className="max-w-2xl mx-auto space-y-6 pb-12">
                    {/* Profile & Clinic Context Card */}
                    <section
                        aria-label="User Profile and Clinic Context"
                        className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4"
                    >
                        <div className="flex items-center gap-3.5">
                            {/* Clinical Navy Avatar Tile */}
                            <div className="w-12 h-12 rounded-2xl bg-[#122a50] text-[#c5a059] flex items-center justify-center text-base font-bold shadow-xs shrink-0 select-none">
                                {userInitials}
                            </div>

                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-base font-bold text-slate-900 tracking-tight truncate">
                                        {userName}
                                    </h1>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                                        {roleBadge}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 truncate mt-0.5">{user?.email}</p>
                                <p className="text-xs font-semibold text-slate-600 flex items-center gap-1.5 mt-1 truncate">
                                    <i className="bi bi-buildings text-slate-400 text-xs shrink-0" aria-hidden="true" />
                                    <span>
                                        {clinicName} • {branchName}
                                    </span>
                                </p>
                            </div>
                        </div>

                        {/* Interactive Context Switchers (when multiple branches or tenants exist) */}
                        {(availableTenants.length > 1 || availableBranches.length > 1) && (
                            <div className="pt-3 border-t border-slate-100 space-y-3">
                                {availableTenants.length > 1 && tenant && (
                                    <div>
                                        <label
                                            htmlFor="more-switch-tenant"
                                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                        >
                                            Switch Clinic Organization
                                        </label>
                                        <select
                                            id="more-switch-tenant"
                                            disabled={isSwitchingContext}
                                            value={tenant.id}
                                            onChange={(e) => handleSwitchTenant(Number(e.target.value))}
                                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[44px] focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                                        >
                                            {availableTenants.map((t) => (
                                                <option key={t.id} value={t.id}>
                                                    {t.name} ({formatRoleBadge(t.role)})
                                                </option>
                                            ))}
                                        </select>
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
                                        <select
                                            id="more-switch-branch"
                                            disabled={isSwitchingContext}
                                            value={branch.id}
                                            onChange={(e) => handleSwitchBranch(Number(e.target.value))}
                                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[44px] focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                                        >
                                            {availableBranches.map((b) => (
                                                <option key={b.id} value={b.id}>
                                                    {b.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>

                    {/* Categorized Navigation List */}
                    <div className="space-y-6">
                        {sanitizedSections.map((section) => (
                            <section
                                key={section.id}
                                data-testid={`more-section-${section.id}`}
                                aria-labelledby={`more-heading-${section.id}`}
                                className="space-y-2"
                            >
                                <h2
                                    id={`more-heading-${section.id}`}
                                    className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1"
                                >
                                    {section.title}
                                </h2>

                                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 shadow-sm">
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
                                                    className="flex items-center gap-3.5 px-4 py-3 hover:bg-slate-50 active:bg-slate-100 transition-colors no-underline text-slate-800 min-h-[52px] group select-none"
                                                >
                                                    {/* Soft Clinical Icon Tile */}
                                                    <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#0d9488] group-hover:bg-teal-100/70 flex items-center justify-center shrink-0 transition-colors">
                                                        <i className={`bi ${item.icon} text-lg leading-none`} aria-hidden="true" />
                                                    </div>

                                                    <div className="min-w-0 flex-1">
                                                        <span className="text-sm font-semibold text-slate-900 group-hover:text-[#0d9488] transition-colors truncate block">
                                                            {item.label}
                                                        </span>
                                                        {'description' in item && Boolean(item.description) && (
                                                            <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                                                                {item.description}
                                                            </p>
                                                        )}
                                                    </div>

                                                    {/* Badge Count: ONLY rendered when > 0 */}
                                                    {badgeCount > 0 && (
                                                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-teal-600 text-white text-xs font-bold shrink-0 ml-auto mr-1">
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
                        <h2 id="more-account-title" className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
                            Account & Session
                        </h2>

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 shadow-sm p-3.5 space-y-3">
                            {canManageSettings && (
                                <TapScale>
                                    <Link
                                        href="/app/admin/settings"
                                        className="flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors no-underline text-slate-800 min-h-[44px] group"
                                    >
                                        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 group-hover:text-teal-700 flex items-center justify-center shrink-0 transition-colors">
                                            <i className="bi bi-gear text-base" aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <span className="text-sm font-semibold text-slate-900 group-hover:text-[#0d9488] transition-colors block truncate">
                                                Clinic Preferences & Settings
                                            </span>
                                            <span className="text-xs text-slate-500">Configure clinic defaults</span>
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
                                    className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-sm font-bold active:bg-rose-100 disabled:opacity-50 transition-colors min-h-[48px] select-none"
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
