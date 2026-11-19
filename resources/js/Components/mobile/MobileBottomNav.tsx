import React, { useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { m } from 'motion/react';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    EffectiveAccessProjection,
    SharedInertiaProps,
    TenantSharedContext,
} from '@/types/inertia';
import {
    isMobileTabActive,
    isPlatformOperatorUser,
    resolveMobileTabs,
    resolveMoreMenuSections,
    type MobileTabItem,
} from '@/lib/mobileNav';
import { BottomSheet } from './BottomSheet';
import { formatRoleLabel } from '@/lib/roleLabels';

export interface MobileBottomNavProps {
    user?: AuthenticatedUser | null;
    tenant?: TenantSharedContext | null;
    branch?: BranchSharedContext | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    capabilities?: Record<string, boolean> | null;
    activeSection?: string;
    onOpenMore?: () => void;
}

/**
 * MobileBottomNav: Persistent native-style 5-tab bottom navigation.
 * - Visible on viewports < lg (< 1024px), resolving QC-RESP-05 768px tablet gap
 * - Fixed docking with z-[1030] and safe-area geometry (64px + env(safe-area-inset-bottom))
 * - motion/react layoutId="dentra-bottom-nav-indicator" spring pill
 * - WCAG-compliant >= 44x44px touch targets
 * - Clinic 5 tabs: Home, Calendar, Workspace, Patients, More
 * - Platform Super Admin 5 tabs: Overview, Clinics, Accounts, Monitoring, More
 */
export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
    user,
    tenant,
    branch,
    effectiveAccess,
    capabilities,
    activeSection,
}) => {
    const page = usePage<SharedInertiaProps>();
    const currentUrl = page.url || '/';

    const resolvedUser = user !== undefined ? user : (page.props.auth?.user ?? null);
    const resolvedTenant = tenant !== undefined ? tenant : (page.props.tenant ?? null);
    const resolvedBranch = branch !== undefined ? branch : (page.props.branch ?? null);
    const resolvedEffectiveAccess =
        effectiveAccess !== undefined ? effectiveAccess : (page.props.effectiveAccess ?? null);
    const resolvedCapabilities =
        capabilities !== undefined ? capabilities : (page.props.capabilities ?? null);

    const isPlatform = isPlatformOperatorUser(resolvedUser);
    const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isSwitchingContext, setIsSwitchingContext] = useState(false);

    const tabs: MobileTabItem[] = resolveMobileTabs({
        user: resolvedUser,
        tenant: resolvedTenant,
        branch: resolvedBranch,
        role: resolvedEffectiveAccess?.role ?? resolvedTenant?.role ?? resolvedBranch?.role,
        effectiveAccess: resolvedEffectiveAccess,
        capabilities: resolvedCapabilities,
        isVerifiedDentist: resolvedEffectiveAccess?.is_verified_dentist,
        currentPath: currentUrl,
        activeSection,
    });

    const moreSections = resolveMoreMenuSections({
        user: resolvedUser,
        tenant: resolvedTenant,
        branch: resolvedBranch,
        role: resolvedEffectiveAccess?.role ?? resolvedTenant?.role ?? resolvedBranch?.role,
        effectiveAccess: resolvedEffectiveAccess,
        capabilities: resolvedCapabilities,
    });

    const handleLogout = () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        setIsMoreSheetOpen(false);
        router.post('/logout', {}, {
            onFinish: () => setIsLoggingOut(false),
        });
    };

    const handleSwitchBranch = (branchId: number) => {
        if (isSwitchingContext || !branchId || branchId === resolvedBranch?.id) return;
        setIsSwitchingContext(true);
        router.post(
            '/app/context/switch-branch',
            { branch_id: branchId },
            {
                preserveScroll: true,
                onFinish: () => {
                    setIsSwitchingContext(false);
                    setIsMoreSheetOpen(false);
                },
            }
        );
    };

    const handleSwitchTenant = (tenantId: number) => {
        if (isSwitchingContext || !tenantId || tenantId === resolvedTenant?.id) return;
        setIsSwitchingContext(true);
        router.post(
            '/app/context/switch-tenant',
            { tenant_id: tenantId },
            {
                onFinish: () => {
                    setIsSwitchingContext(false);
                    setIsMoreSheetOpen(false);
                },
            }
        );
    };

    const availableBranches = resolvedBranch?.available_branches ?? [];
    const availableTenants = resolvedTenant?.available_tenants ?? [];

    return (
        <>
            <nav
                role="navigation"
                aria-label="Mobile Bottom Navigation"
                data-testid="mobile-bottom-nav"
                className="fixed bottom-0 inset-x-0 z-[1030] lg:hidden border-t border-slate-200/80 bg-white/92 backdrop-blur-md shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-safe select-none"
            >
                <div className="grid grid-cols-5 h-16 w-full max-w-lg mx-auto sm:max-w-xl overflow-hidden">
                    {tabs.map((tab) => {
                        const isActive = isMobileTabActive(tab, currentUrl, activeSection);
                        const iconClass = isActive && tab.activeIcon ? tab.activeIcon : tab.icon;

                        const content = (
                            <div className="relative flex flex-col items-center justify-center w-full h-full min-h-[44px] min-w-0 px-0.5 sm:px-1 py-1 cursor-pointer overflow-hidden">
                                {isActive && (
                                    <m.span
                                        layoutId="dentra-bottom-nav-indicator"
                                        className="absolute inset-x-1 sm:inset-x-1.5 inset-y-1.5 rounded-xl bg-teal-50/90 border border-teal-200/60 -z-10"
                                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                                    />
                                )}
                                <i
                                    className={`bi ${iconClass} flex h-5 w-5 items-center justify-center text-[1.0625rem] sm:text-lg leading-none transition-transform duration-100 ease-out active:scale-90 ${
                                        isActive ? 'text-[#0d9488]' : 'text-slate-600'
                                    }`}
                                    aria-hidden="true"
                                />
                                <span
                                    className={`mt-1 text-[10.5px] sm:text-[11px] tracking-tight leading-tight truncate max-w-full px-0.5 ${
                                        isActive
                                            ? 'font-bold text-[#122a50]'
                                            : 'font-medium text-slate-600'
                                    }`}
                                >
                                    {tab.label}
                                </span>
                            </div>
                        );

                        if (tab.isSheetTrigger) {
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    data-testid={`mobile-tab-${tab.id}`}
                                    onClick={() => setIsMoreSheetOpen(true)}
                                    aria-expanded={isMoreSheetOpen}
                                    aria-label={`Open ${tab.label} menu`}
                                    className="w-full h-full min-w-0 overflow-hidden flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-inset"
                                >
                                    {content}
                                </button>
                            );
                        }

                        return (
                            <Link
                                key={tab.id}
                                href={tab.href}
                                data-testid={`mobile-tab-${tab.id}`}
                                aria-current={isActive ? 'page' : undefined}
                                className="w-full h-full min-w-0 overflow-hidden flex items-center justify-center no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-inset"
                            >
                                {content}
                            </Link>
                        );
                    })}
                </div>
            </nav>

            {/* More Menu Bottom Sheet */}
            <BottomSheet
                isOpen={isMoreSheetOpen}
                onClose={() => setIsMoreSheetOpen(false)}
                title={isPlatform ? 'Platform Operations & Settings' : 'Clinic Navigation Hub'}
                subtitle={
                    isPlatform
                        ? 'Super Admin governance & system controls'
                        : `${resolvedTenant?.name ?? 'Clinic'} • More operations & settings`
                }
                icon={
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#122a50] text-[#c5a059] text-sm">
                        <i className="bi bi-grid-3x3-gap-fill" aria-hidden="true" />
                    </div>
                }
                testId="mobile-more-bottom-sheet"
            >
                <div className="space-y-5 py-1">
                    {/* Organization / Branch Switchers on Mobile */}
                    {!isPlatform && (availableTenants.length > 1 || availableBranches.length > 1) && (
                        <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                            {availableTenants.length > 1 && resolvedTenant && (
                                <div>
                                    <label
                                        htmlFor="mobile-switch-tenant"
                                        className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                    >
                                        Switch Clinic Organization
                                    </label>
                                    <select
                                        id="mobile-switch-tenant"
                                        disabled={isSwitchingContext}
                                        value={resolvedTenant.id}
                                        onChange={(e) => handleSwitchTenant(Number(e.target.value))}
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                                    >
                                        {availableTenants.map((t) => (
                                            <option key={t.id} value={t.id}>
                                                {t.name} ({formatRoleLabel(t.role)})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {availableBranches.length > 1 && resolvedBranch && (
                                <div>
                                    <label
                                        htmlFor="mobile-switch-branch"
                                        className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                    >
                                        Switch Active Branch
                                    </label>
                                    <select
                                        id="mobile-switch-branch"
                                        disabled={isSwitchingContext}
                                        value={resolvedBranch.id}
                                        onChange={(e) => handleSwitchBranch(Number(e.target.value))}
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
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

                    {/* Permission-filtered Sections */}
                    {moreSections.map((section) => (
                        <div key={section.id}>
                            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1 mb-2">
                                {section.title}
                            </h4>
                            <div className="grid grid-cols-1 gap-1">
                                {section.items.map((item) => (
                                    <Link
                                        key={item.id}
                                        href={item.href}
                                        onClick={() => setIsMoreSheetOpen(false)}
                                        data-testid={`mobile-more-item-${item.id}`}
                                        className="flex items-center gap-3 px-3.5 py-3 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 active:bg-slate-100 transition-colors no-underline text-slate-800 min-h-[44px]"
                                    >
                                        <i
                                            className={`bi ${item.icon} text-lg w-5 text-center leading-none text-[#0d9488] shrink-0`}
                                            aria-hidden="true"
                                        />
                                        <span className="flex-1 text-sm font-semibold truncate">
                                            {item.label}
                                        </span>
                                        <i
                                            className="bi bi-chevron-right text-xs text-slate-400 shrink-0"
                                            aria-hidden="true"
                                        />
                                    </Link>
                                ))}
                            </div>
                        </div>
                    ))}

                    {/* Single Canonical Sign Out Action */}
                    <div className="pt-2 border-t border-slate-100">
                        <button
                            type="button"
                            disabled={isLoggingOut}
                            onClick={handleLogout}
                            data-testid="mobile-more-logout-button"
                            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-sm font-bold active:bg-rose-100 disabled:opacity-50 transition-colors min-h-[44px]"
                        >
                            <i className="bi bi-box-arrow-right text-base text-rose-600" aria-hidden="true" />
                            <span>{isLoggingOut ? 'Signing Out...' : 'Sign Out of Clinic Session'}</span>
                        </button>
                    </div>
                </div>
            </BottomSheet>
        </>
    );
};
