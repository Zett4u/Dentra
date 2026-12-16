import React, { useState } from 'react';
import { getEndpointForLogoutCleanup } from '@/lib/webPush';
import { Link, router, usePage } from '@inertiajs/react';
import { preloadRouteHref } from '@/lib/routePreload';
import { m } from 'motion/react';
import {
    Home as LucideHome,
    CalendarDays as LucideCalendarDays,
    ClipboardList as LucideClipboardList,
    Users as LucideUsers,
    LayoutGrid as LucideLayoutGrid,
    LayoutDashboard as LucideLayoutDashboard,
    Building2 as LucideBuilding2,
    Activity as LucideActivity,
    BarChart3 as LucideBarChart3,
} from 'lucide-react';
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
import { CustomSelect } from '@/Components/ui/CustomSelect';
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

function renderTabIcon(iconName: string, isActive: boolean) {
    const iconClass = `w-5 h-5 shrink-0 transition-transform duration-200 motion-reduce:transition-none ease-out active:scale-95 ${
        isActive ? 'scale-105 text-[#0d9488]' : 'text-slate-600'
    }`;
    const strokeWidth = isActive ? 2.25 : 1.75;

    switch (iconName) {
        case 'Home':
        case 'bi-house-door':
        case 'bi-house-door-fill':
            return <LucideHome className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'CalendarDays':
        case 'bi-calendar2-week':
        case 'bi-calendar2-week-fill':
            return <LucideCalendarDays className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'ClipboardList':
        case 'bi-grid':
        case 'bi-grid-fill':
            return <LucideClipboardList className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'Users':
        case 'bi-person-vcard':
        case 'bi-person-vcard-fill':
        case 'bi-people':
        case 'bi-people-fill':
            return <LucideUsers className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'LayoutGrid':
        case 'bi-grid-3x3-gap':
        case 'bi-grid-3x3-gap-fill':
            return <LucideLayoutGrid className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'LayoutDashboard':
        case 'bi-grid-1x2':
        case 'bi-grid-1x2-fill':
            return <LucideLayoutDashboard className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'Building2':
        case 'bi-building':
        case 'bi-building-fill':
            return <LucideBuilding2 className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'BarChart3':
        case 'FileBarChart':
        case 'bi-bar-chart-line':
        case 'bi-bar-chart':
            return <LucideBarChart3 className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        case 'Activity':
        case 'bi-activity':
            return <LucideActivity className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
        default:
            return <LucideLayoutGrid className={iconClass} strokeWidth={strokeWidth} aria-hidden="true" />;
    }
}

/**
 * MobileBottomNav: Persistent native-style responsive bottom navigation.
 * - Visible on viewports < lg (< 1024px), resolving QC-RESP-05 768px tablet gap
 * - Fixed docking with z-[1030] and safe-area geometry (64px + env(safe-area-inset-bottom))
 * - Lucide icons with spring pill indicator (motion/react layoutId)
 * - Dynamic columns responding to Clinic Operations Mode (2 tabs for Team-Based Admin, 5 tabs for Solo Practice & Workforce)
 * - WCAG-compliant >= 44x44px touch targets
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

    const handleLogout = async () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        setIsMoreSheetOpen(false);
        const pushEndpoint = await getEndpointForLogoutCleanup();
        if (typeof document !== 'undefined') {
            document.cookie = 'dentra_sidebar_open=; path=/; max-age=0; SameSite=Lax';
        }
        router.flushAll?.();
        router.post('/logout', pushEndpoint ? { push_endpoint: pushEndpoint } : {}, {
            onFinish: () => setIsLoggingOut(false),
        });
    };

    const handleSwitchBranch = (branchId: number) => {
        if (isSwitchingContext || !branchId || branchId === resolvedBranch?.id) return;
        setIsSwitchingContext(true);
        router.flushAll?.();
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
        router.flushAll?.();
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
                <div
                    className="grid h-16 w-full max-w-lg mx-auto sm:max-w-xl overflow-hidden"
                    style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
                >
                    {tabs.map((tab) => {
                        const isActive = isMobileTabActive(tab, currentUrl, activeSection, tabs);

                        const content = (
                            <div className="relative flex flex-col items-center justify-center w-full h-full min-h-[44px] min-w-0 px-0.5 sm:px-1 py-1 cursor-pointer overflow-hidden">
                                {isActive && (
                                    <m.span
                                        layoutId="dentra-bottom-nav-indicator"
                                        className="absolute inset-x-1 sm:inset-x-1.5 inset-y-1.5 rounded-xl bg-teal-50/90 border border-teal-200/60 -z-10"
                                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                                    />
                                )}
                                {renderTabIcon(tab.icon, isActive)}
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
                                prefetch="hover"
                                cacheFor="15s"
                                onMouseEnter={() => preloadRouteHref(tab.href)}
                                onTouchStart={() => preloadRouteHref(tab.href)}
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
                                    <CustomSelect
                                        id="mobile-switch-tenant"
                                        disabled={isSwitchingContext}
                                        value={String(resolvedTenant.id)}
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

                            {availableBranches.length > 1 && resolvedBranch && (
                                <div>
                                    <label
                                        htmlFor="mobile-switch-branch"
                                        className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                    >
                                        Switch Active Branch
                                    </label>
                                    <CustomSelect
                                        id="mobile-switch-branch"
                                        disabled={isSwitchingContext}
                                        value={String(resolvedBranch.id)}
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
                                        prefetch="hover"
                                        cacheFor="15s"
                                        onMouseEnter={() => preloadRouteHref(item.href)}
                                        onTouchStart={() => preloadRouteHref(item.href)}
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
