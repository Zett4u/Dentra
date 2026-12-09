import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    EffectiveAccessProjection,
    NavigationModel,
    SharedInertiaProps,
    TenantSharedContext,
} from '@/types/inertia';
import { AlertBanner } from './StateFeedback';
import { RouteTransitionSkeleton, useDelayedLoading } from './ModuleSkeletons';
import { useClinicRealtime } from '@/hooks/useClinicRealtime';
import { MotionProvider } from '@/Components/mobile/MotionPrimitives';
import { MobileBottomNav } from '@/Components/mobile/MobileBottomNav';
import { formatRoleLabel, formatCapabilityLabel } from '@/lib/roleLabels';
import { NotificationBell } from '@/Components/ui/NotificationBell';
import { SubscriptionBadge } from '@/Components/ui/SubscriptionBadge';
import { Toaster } from '@/Components/ui/Toaster';
import { useIsMobile } from '@/hooks/useIsMobile';
import { SidebarNav, type SidebarNavItem, type SidebarNavSection } from './SidebarNav';
import {
    getEndpointForLogoutCleanup,
    registerPwaServiceWorker,
} from '@/lib/webPush';
import { bindNotificationAudioUnlock, playNotificationChime } from '@/lib/notificationSound';
import {
    getPwaInstallState,
    promptNativePwaInstall,
    subscribePwaInstallState,
    type PwaInstallState,
} from '@/lib/pwaInstall';
import { PwaInstallCard } from './PwaInstallCard';

export interface AppShellLayoutProps {
    user?: AuthenticatedUser | null;
    tenant?: TenantSharedContext | null;
    branch?: BranchSharedContext | null;
    capabilities?: Record<string, boolean> | null;
    navigation?: NavigationModel | null;
    effectiveAccess?: EffectiveAccessProjection | null;
    hideBottomNav?: boolean;
    contentClassName?: string;
    activeSection?:
    | 'home'
    | 'more'
    | 'notifications'
    | 'foundation'
    | 'dashboard'
    | 'overview'
    | 'patients'
    | 'calendar'
    | 'reception'
    | 'dcc'
    | 'follow-up'
    | 'packages'
    | 'packages-services'
    | 'billing'
    | 'audit'
    | 'admin-dashboard'
    | 'admin-workforce'
    | 'admin-staff'
    | 'admin-team'
    | 'admin-invitations'
    | 'admin-doctors'
    | 'admin-schedules'
    | 'admin-staff-matrix'
    | 'admin-branches'
    | 'admin-roles'
    | 'admin-reports'
    | 'admin-settings'
    | 'admin-preferences'
    | 'admin-exports'
    | 'platform-integrations'
    | 'platform-overview'
    | 'platform-connection'
    | 'platform-monitoring'
    | 'platform-accounts'
    | 'platform-clinics'
    | 'platform-support'
    | 'platform-audit'
    | 'platform-settings';
    title?: string;
    subtitle?: string;
    children: React.ReactNode;
}

const MenuDrawerIcon: React.FC<{ open: boolean }> = ({ open }) => (
    <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        {open ? (
            <>
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
            </>
        ) : (
            <>
                <path d="M4 6h16" />
                <path d="M4 12h16" />
                <path d="M4 18h16" />
            </>
        )}
    </svg>
);

type PersistentShellOverrides = Omit<AppShellLayoutProps, 'children'>;

interface PersistentShellContextValue {
    setShellOverrides: React.Dispatch<React.SetStateAction<PersistentShellOverrides>>;
}

const PersistentShellContext = React.createContext<PersistentShellContextValue | null>(null);

const AppShellLayoutChrome: React.FC<AppShellLayoutProps> = ({
    user,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    activeSection = 'foundation',
    title,
    hideBottomNav,
    contentClassName,
    children,
}) => {
    const page = usePage<SharedInertiaProps>();
    const isEncounterWorkspace =
        typeof page.url === 'string' && page.url.startsWith('/app/clinical/encounters/');
    const isCompactCalendarBell = useIsMobile(1024);
    const shouldHideBottomNav = Boolean(hideBottomNav || isEncounterWorkspace);

    const resolvedUser = user !== undefined ? user : (page.props.auth?.user ?? null);
    const resolvedTenant = tenant !== undefined ? tenant : (page.props.tenant ?? null);
    const resolvedBranch = branch !== undefined ? branch : (page.props.branch ?? null);
    const resolvedNavigation = navigation !== undefined ? navigation : (page.props.navigation ?? null);
    const resolvedCapabilities = capabilities !== undefined ? capabilities : (page.props.capabilities ?? null);
    const resolvedEffectiveAccess =
        effectiveAccess !== undefined
            ? effectiveAccess
            : (page.props.effectiveAccess ?? resolvedNavigation?.effective_access ?? null);

    const { subscriptionAlert, dismissAlert } = useClinicRealtime({
        tenantId: resolvedTenant?.id,
        branchId: resolvedBranch?.id,
        effectiveAccess: resolvedEffectiveAccess,
        notificationPreferences: page.props.notificationPreferences ?? null,
    });

    const sidebarCookieKey = resolvedUser?.id
        ? `dentra_sidebar_open_u${resolvedUser.id}`
        : 'dentra_sidebar_open_session';

    const readSidebarCookie = (key: string): boolean => {
        if (typeof document === 'undefined') return false;
        const cookies = document.cookie.split('; ');
        // Honor legacy explicit cookie only during opt-in tests, not if cleared; Wait:
        // Do NOT read legacy unscoped 1-year `dentra_sidebar_open=true` so prior logins/sessions cannot leave the sidebar expanded across roles.
        return cookies.some((c) => c === `${key}=true`);
    };

    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
    // Sidebar always starts collapsed by default across all roles; user-scoped session toggle preserves manual expand during active session.
    const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => readSidebarCookie(sidebarCookieKey));
    const sidebarToggledRef = useRef<boolean>(false);
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isSwitchingContext, setIsSwitchingContext] = useState(false);
    const [navigatingPath, setNavigatingPath] = useState<string | null>(null);
    const [pwaInstallState, setPwaInstallState] = useState<PwaInstallState>(() => getPwaInstallState());
    const showRouteSkeleton = useDelayedLoading(navigatingPath !== null, 150);

    useEffect(() => {
        if (typeof router?.on !== 'function') {
            return;
        }
        const removeStart = router.on('start', (event) => {
            const visit = (event as { detail?: { visit?: { url?: URL | string; only?: string[] } } })?.detail?.visit;
            if (!visit || (Array.isArray(visit.only) && visit.only.length > 0)) {
                return;
            }
            const urlObj = visit.url instanceof URL ? visit.url : null;
            setNavigatingPath(urlObj ? urlObj.pathname : String(visit.url ?? ''));
        });
        const removeFinish = router.on('finish', () => {
            setNavigatingPath(null);
            setMobileSidebarOpen(false);
            setUserMenuOpen(false);
        });
        return () => {
            removeStart();
            removeFinish();
        };
    }, []);
    const logoUrl = resolvedTenant?.logo_url ?? null;
    const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
    const logoLoadError = Boolean(logoUrl && failedLogoUrl === logoUrl);
    const handleLogoImageRef = (el: HTMLImageElement | null) => {
        if (el && el.complete && el.naturalWidth === 0 && logoUrl && failedLogoUrl !== logoUrl) {
            setFailedLogoUrl(logoUrl);
        }
    };

    const navDrawerToggleRef = useRef<HTMLButtonElement | null>(null);
    const userMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const userMenuButtonRef = useRef<HTMLButtonElement | null>(null);

    const handleLogout = async () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        setUserMenuOpen(false);
        setMobileSidebarOpen(false);
        const pushEndpoint = await getEndpointForLogoutCleanup();
        if (typeof document !== 'undefined') {
            document.cookie = `${sidebarCookieKey}=; path=/; max-age=0; SameSite=Lax`;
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
        router.post('/app/context/switch-branch', { branch_id: branchId }, {
            preserveScroll: true,
            onFinish: () => {
                setIsSwitchingContext(false);
                setUserMenuOpen(false);
            },
        });
    };

    const handleSwitchTenant = (tenantId: number) => {
        if (isSwitchingContext || !tenantId || tenantId === resolvedTenant?.id) return;
        setIsSwitchingContext(true);
        router.flushAll?.();
        router.post('/app/context/switch-tenant', { tenant_id: tenantId }, {
            onFinish: () => {
                setIsSwitchingContext(false);
                setUserMenuOpen(false);
            },
        });
    };

    const availableBranches = resolvedBranch?.available_branches ?? [];
    const availableTenants = resolvedTenant?.available_tenants ?? [];

    useEffect(() => {
        if (typeof document === 'undefined') return;
        // Clear any legacy unscoped persistent cookie so every role starts collapsed on new sessions
        if (document.cookie.split('; ').some((c) => c.startsWith('dentra_sidebar_open='))) {
            document.cookie = 'dentra_sidebar_open=; path=/; max-age=0; SameSite=Lax';
        }
        if (sidebarToggledRef.current) {
            document.cookie = `${sidebarCookieKey}=${desktopSidebarOpen ? 'true' : 'false'}; path=/; SameSite=Lax`;
        }
    }, [desktopSidebarOpen, sidebarCookieKey]);

    useEffect(() => {
        sidebarToggledRef.current = false;
        setDesktopSidebarOpen(readSidebarCookie(sidebarCookieKey));
    }, [sidebarCookieKey]);

    // Keep Service Worker active for PWA installability & background push (never auto-prompts permission)
    const pushAlertContextRef = useRef({
        tenantId: resolvedTenant?.id ?? null,
        notificationPreferences: page.props.notificationPreferences ?? null,
    });
    pushAlertContextRef.current = {
        tenantId: resolvedTenant?.id ?? null,
        notificationPreferences: page.props.notificationPreferences ?? null,
    };

    useEffect(() => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

        if (resolvedUser?.id) {
            bindNotificationAudioUnlock();
            void registerPwaServiceWorker().catch(() => {});
        }

        const onSwMessage = (event: MessageEvent) => {
            const msg = event.data as {
                type?: unknown;
                url?: unknown;
                tenant_id?: unknown;
                notification_id?: unknown;
                priority?: unknown;
            } | null;
            if (!msg) return;

            if (msg.type === 'dentra:push-received') {
                const { tenantId: activeTenantId, notificationPreferences: activePrefs } = pushAlertContextRef.current;
                const msgTenantId = typeof msg.tenant_id === 'number' ? msg.tenant_id : null;
                if (msgTenantId !== null && activeTenantId && msgTenantId !== activeTenantId) {
                    return;
                }
                const notifId = typeof msg.notification_id === 'number' ? msg.notification_id : null;
                const priority = typeof msg.priority === 'string' ? msg.priority : 'normal';
                playNotificationChime(priority, activePrefs, false, notifId);
                window.dispatchEvent(new CustomEvent('dentra:notification-created', { detail: msg }));
                return;
            }

            if (msg.type !== 'dentra:push-navigate' || typeof msg.url !== 'string') {
                return;
            }
            const safeUrl = msg.url.trim();
            if (safeUrl.startsWith('/app/') && !safeUrl.startsWith('//') && !safeUrl.includes('\\')) {
                router.visit(safeUrl);
            }
        };

        navigator.serviceWorker.addEventListener('message', onSwMessage);
        const unsubInstall = subscribePwaInstallState(() => {
            setPwaInstallState(getPwaInstallState());
        });
        return () => {
            navigator.serviceWorker.removeEventListener('message', onSwMessage);
            unsubInstall();
        };
    }, [resolvedUser?.id]);

    // Lock body scroll when mobile slide-in navigation drawer is open
    useEffect(() => {
        if (typeof document === 'undefined' || !mobileSidebarOpen) return;
        const previousOverflow = document.body.style.overflow === 'hidden' ? '' : document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [mobileSidebarOpen]);

    // Close mobile drawer automatically if viewport resizes to desktop (>= 1024px)
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const mql = window.matchMedia('(min-width: 1024px)');
        const updateDeviceCookie = (isDesktop: boolean) => {
            if (typeof document !== 'undefined') {
                document.cookie = `device_type=${isDesktop ? 'desktop' : 'mobile'}; path=/; max-age=31536000; SameSite=Lax`;
            }
        };
        updateDeviceCookie(mql.matches);
        const handleChange = (e: MediaQueryListEvent) => {
            if (e.matches) {
                setMobileSidebarOpen(false);
            }
            updateDeviceCookie(e.matches);
        };
        mql.addEventListener('change', handleChange);
        return () => mql.removeEventListener('change', handleChange);
    }, []);

    useEffect(() => {
        if (!mobileSidebarOpen && !userMenuOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                const wasMenuOpen = userMenuOpen;
                const wasDrawerOpen = mobileSidebarOpen;
                setMobileSidebarOpen(false);
                setUserMenuOpen(false);
                if (wasMenuOpen) {
                    userMenuButtonRef.current?.focus();
                } else if (wasDrawerOpen) {
                    navDrawerToggleRef.current?.focus();
                }
            }
        };
        const onPointerDown = (e: MouseEvent) => {
            if (
                userMenuOpen &&
                userMenuContainerRef.current &&
                !userMenuContainerRef.current.contains(e.target as Node)
            ) {
                setUserMenuOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        document.addEventListener('mousedown', onPointerDown);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('mousedown', onPointerDown);
        };
    }, [mobileSidebarOpen, userMenuOpen]);

    const banner = resolvedNavigation?.banner ?? null;
    // Legacy V1 shows no informational trial banner; only surface warnings/errors.
    const showBanner = banner !== null && banner.type !== 'info' && banner.type !== 'notice';

    const brandName = resolvedTenant?.name ?? 'Dental Clinic';
    const brandInitials = useMemo(() => {
        if (!brandName) return 'DC';
        const words = brandName.trim().split(/\s+/);
        if (words.length === 1 && words[0]) return words[0].slice(0, 3).toUpperCase();
        return words.map((w) => w[0] ?? '').slice(0, 3).join('').toUpperCase();
    }, [brandName]);

    const userName = resolvedUser?.name ?? 'Signed-in user';
    const userInitials = useMemo(() => {
        if (!userName) return 'U';
        const parts = userName.trim().split(/\s+/).filter(Boolean);
        const firstWord = parts[0];
        const lastWord = parts[parts.length - 1];
        if (parts.length >= 2 && firstWord && lastWord) {
            const first = firstWord[0] ?? '';
            const last = lastWord[0] ?? '';
            return `${first}${last}`.toUpperCase() || 'U';
        }
        return userName.slice(0, 2).toUpperCase() || 'U';
    }, [userName]);
    const shortName = useMemo(() => {
        const honorifics = new Set([
            'dr',
            'dra',
            'mr',
            'mrs',
            'ms',
            'prof',
            'atty',
            'engr',
            'rev',
        ]);
        const [first, second] = userName.trim().split(/\s+/).filter(Boolean);
        if (first && second && honorifics.has(first.replace(/\.$/, '').toLowerCase())) {
            return `${first} ${second}`;
        }
        return first || userName;
    }, [userName]);
    const isPlatformOperator = Boolean(resolvedUser?.is_platform_operator || resolvedUser?.role === 'system');
    const effectiveRole =
        resolvedEffectiveAccess?.role ??
        resolvedTenant?.role ??
        resolvedBranch?.role ??
        'staff';
    const staffCategory =
        resolvedEffectiveAccess?.staff_category ??
        resolvedTenant?.staff_category ??
        null;
    const formattedRole = formatRoleLabel(
        isPlatformOperator ? 'super_admin' : effectiveRole,
        staffCategory
    );

    const canViewSubscriptionSummary =
        !isPlatformOperator && ['org_owner', 'clinic_owner', 'admin'].includes(effectiveRole);
    const resolvedSubscriptionSummary = canViewSubscriptionSummary
        ? (page.props.subscriptionSummary ?? null)
        : null;
    const unreadNotificationsCount =
        typeof page.props.unreadNotificationsCount === 'number'
            ? page.props.unreadNotificationsCount
            : 0;

    const pageTitle =
        title ??
        (activeSection === 'home'
            ? 'Home'
            : activeSection === 'more'
                ? 'More'
                : activeSection === 'patients'
                    ? 'Patient Records'
                    : activeSection === 'calendar'
                        ? 'Calendar'
                        : activeSection === 'follow-up'
                            ? 'Follow-Up Center'
                            : activeSection === 'billing'
                                ? 'Billing & Settlements'
                                : activeSection === 'packages' || activeSection === 'packages-services'
                                    ? 'Clinic Packages & Services'
                                    : activeSection === 'audit'
                                        ? 'Audit Logs'
                                        : activeSection === 'admin-dashboard'
                                            ? 'Clinic Admin Dashboard'
                                            : activeSection === 'admin-workforce' ||
                                                activeSection === 'admin-staff' ||
                                                activeSection === 'admin-team' ||
                                                activeSection === 'admin-invitations' ||
                                                activeSection === 'admin-staff-matrix' ||
                                                activeSection === 'admin-doctors' ||
                                                activeSection === 'admin-schedules' ||
                                                activeSection === 'admin-roles'
                                                ? 'Workforce Management'
                                                : activeSection === 'admin-branches'
                                                    ? 'Branch Management'
                                                    : activeSection === 'admin-reports'
                                                        ? 'Management Reports'
                                                        : activeSection === 'admin-exports'
                                                            ? 'Clinic Data'
                                                            : activeSection === 'admin-settings' || activeSection === 'admin-preferences'
                                                                ? 'Clinic Settings'
                                                                : activeSection === 'platform-overview'
                                                                    ? 'Platform Overview'
                                                                    : activeSection === 'platform-connection' || activeSection === 'platform-integrations'
                                                                        ? 'Xoftware X Connection'
                                                                        : activeSection === 'platform-monitoring'
                                                                            ? 'DENTRA Monitoring'
                                                                            : activeSection === 'platform-accounts'
                                                                                ? 'Account Management'
                                                                                : activeSection === 'platform-clinics'
                                                                                    ? 'Clinics & Branches'
                                                                                    : activeSection === 'platform-support'
                                                                                        ? 'Support & Messages'
                                                                                        : activeSection === 'platform-audit'
                                                                                            ? 'Audit & Security'
                                                                                            : activeSection === 'platform-settings'
                                                                                                ? 'Platform Settings'
                                                                                                : activeSection === 'notifications'
                                                                                                    ? 'Notification & Action Center'
                                                                                                    : 'Dashboard');

    const userCaps = useMemo(() => resolvedCapabilities || {}, [resolvedCapabilities]);
    const isAdmin = resolvedEffectiveAccess
        ? resolvedEffectiveAccess.is_admin
        : ['org_owner', 'admin', 'branch_admin'].includes(effectiveRole);
    const isDoctor = effectiveRole === 'doctor';
    const serverModules = resolvedEffectiveAccess?.modules;

    const opsMode = resolvedEffectiveAccess?.operations_mode ?? resolvedTenant?.operations_mode ?? 'team_based';
    const isSoloMode = opsMode === 'solo_practice';

    // Server-authoritative effective-access module visibility (with deterministic fallback for isolated unit tests)
    // Doctor accounts use dedicated clinical workspaces (DCC / Calendar / Follow-ups); Reception is hidden for doctor role
    const canSeeReception = (!isDoctor || isAdmin) && (serverModules
        ? Boolean(serverModules.reception)
        : (isAdmin ? isSoloMode : Boolean(userCaps['queue.view'] || userCaps['queue.manage'])));
    const canSeeDcc = serverModules
        ? Boolean(serverModules.dcc)
        : ((isDoctor || (isAdmin && isSoloMode)) && Boolean(userCaps['visits.open'] || userCaps['clinical_records.read'] || isSoloMode));
    const canSeeCalendar = serverModules
        ? serverModules.calendar
        : Boolean(userCaps['appointments.view'] || userCaps['appointments.create']);
    const canSeeFollowUp = serverModules
        ? serverModules.follow_up
        : Boolean(userCaps['appointments.view'] || userCaps['reminders.manage'] || userCaps['patients.view']);
    const canSeePatients = serverModules
        ? serverModules.patients
        : Boolean(userCaps['patients.list'] || userCaps['patients.view']);
    const canSeeBilling = serverModules
        ? serverModules.billing
        : Boolean(userCaps['billing.view'] || userCaps['billing.process_payment'] || userCaps['billing.write']);
    const canSeeAdmin = serverModules
        ? serverModules.admin
        : Boolean(isAdmin || userCaps['users.manage'] || userCaps['branches.manage'] || userCaps['settings.manage'] || userCaps['data.export']);
    const canSeeAudit = serverModules?.audit !== undefined
        ? Boolean(serverModules.audit)
        : Boolean(resolvedTenant);
    const isTenantWideAdminRole = ['org_owner', 'admin'].includes(effectiveRole);
    // Package + service fee catalog MANAGEMENT is a Clinic Administrator-only console. Patient-facing package
    // information (enrollment/balances) is governed separately by the `packages` module and is NOT affected.
    const canSeePackageManagement =
        serverModules?.package_management !== undefined
            ? Boolean(serverModules.package_management)
            : Boolean(canSeeAdmin && isTenantWideAdminRole && (serverModules?.packages ?? true));
    const canSeeReports =
        serverModules?.reports !== undefined
            ? Boolean(serverModules.reports)
            : Boolean(canSeeAdmin && (userCaps['reports.view'] ?? true));
    const canSeeExports =
        serverModules?.exports !== undefined
            ? Boolean(serverModules.exports)
            : Boolean(canSeeAdmin && (userCaps['data.export'] ?? true));
    const canSeeSettings = Boolean(canSeeAdmin && isTenantWideAdminRole);

    const isAdminDashboardActive =
        activeSection === 'admin-dashboard' ||
        activeSection === 'foundation' ||
        activeSection === 'dashboard';
    const isNonAdminDashboardActive =
        activeSection === 'foundation' ||
        activeSection === 'dashboard' ||
        activeSection === 'overview';

    const canSeeDashboard = Boolean(resolvedTenant);

    const mobileHomeHref = isPlatformOperator ? '/app/platform' : '/app/home';
    const desktopHomeHref = isPlatformOperator
        ? '/app/platform'
        : isAdmin && canSeeAdmin && canSeeDashboard
            ? '/app/admin'
            : isDoctor && canSeeDcc
                ? '/app/dcc'
                : canSeeReception
                    ? '/app/staff/dashboard'
                    : canSeeDashboard
                        ? '/app/foundation'
                        : canSeeCalendar
                            ? '/app/calendar'
                            : '/app/patients';

    const clinicalItems: SidebarNavItem[] = [
        ...(canSeeDashboard
            ? [
                {
                    id: 'home',
                    label: 'Home',
                    href: '/app/home',
                    icon: 'bi-house-door',
                    active: activeSection === 'home',
                    implemented: true,
                    mobileOnly: true,
                },
            ]
            : []),
        ...(!isAdmin && canSeeDashboard
            ? [
                {
                    id: 'dashboard',
                    label: 'Dashboard',
                    href: isDoctor ? '/app/dcc' : canSeeReception ? '/app/staff/dashboard' : '/app/foundation',
                    icon: 'bi-speedometer2',
                    active: isNonAdminDashboardActive,
                    implemented: true,
                    mobileOnly: true,
                },
            ]
            : []),
        ...(canSeeReception ? [{ id: 'reception', label: 'Reception', href: '/app/staff/dashboard', icon: 'bi-clipboard2-pulse', active: activeSection === 'reception', implemented: true }] : []),
        ...(canSeeDcc ? [{ id: 'dcc', label: 'Doctor Command Center', href: '/app/dcc', icon: 'bi-hospital', active: activeSection === 'dcc', implemented: true }] : []),
        ...(canSeeCalendar ? [{ id: 'calendar', label: 'Calendar', href: '/app/calendar', icon: 'bi-calendar-week', active: activeSection === 'calendar', implemented: true }] : []),
        ...(canSeeFollowUp ? [{ id: 'follow-up', label: 'Follow-Up Center', href: '/app/follow-ups', icon: 'bi-clock-history', active: activeSection === 'follow-up', implemented: true }] : []),
    ];

    const isAllInOneAdmin = Boolean(isAdmin && isSoloMode);
    // Only treat as strictly non-clinical admin when neither solo mode nor individual All-in-One/clinical modules are enabled
    const isTeamBasedAdmin = Boolean(isAdmin && !isSoloMode && !canSeeDcc && !canSeeReception);

    const patientAndBillingItems: SidebarNavItem[] = [
        ...(canSeePatients ? [{ id: 'patient-records', label: 'Patient Records', href: '/app/patients', icon: 'bi-person-vcard', active: activeSection === 'patients', implemented: true }] : []),
        ...(canSeePackageManagement && !isAdmin && !isAllInOneAdmin ? [{ id: 'clinic-packages', label: 'Clinic Packages', href: '/app/billing/packages', icon: 'bi-box-seam', active: activeSection === 'packages', implemented: true }] : []),
        ...(canSeeBilling ? [{ id: 'billing', label: 'Billing', href: '/app/billing', icon: 'bi-cash-coin', active: activeSection === 'billing', implemented: true }] : []),
    ];

    const adminItems: SidebarNavItem[] = [
        ...(canSeeDashboard && isTeamBasedAdmin
            ? [
                {
                    id: 'home',
                    label: 'Home',
                    href: '/app/home',
                    icon: 'bi-house-door',
                    active: activeSection === 'home',
                    implemented: true,
                    mobileOnly: true,
                },
            ]
            : []),
        ...(canSeeAdmin
            ? [
                ...(canSeeDashboard
                    ? [
                        {
                            id: 'dashboard',
                            label: 'Admin Overview',
                            href: '/app/admin',
                            icon: 'bi-speedometer2',
                            active: isAdminDashboardActive,
                            implemented: true,
                        },
                    ]
                    : []),
                {
                    id: 'admin-workforce',
                    label: 'Workforce Management',
                    href: '/app/admin/workforce',
                    icon: 'bi-people',
                    active:
                        activeSection === 'admin-workforce' ||
                        activeSection === 'admin-staff' ||
                        activeSection === 'admin-team' ||
                        activeSection === 'admin-doctors' ||
                        activeSection === 'admin-schedules' ||
                        activeSection === 'admin-invitations' ||
                        activeSection === 'admin-staff-matrix' ||
                        activeSection === 'admin-roles',
                    implemented: true,
                },
                {
                    id: 'admin-branches',
                    label: 'Branch Management',
                    href: '/app/admin/branches',
                    icon: 'bi-building',
                    active: activeSection === 'admin-branches',
                    implemented: true,
                },
                ...(canSeePackageManagement
                    ? [
                        {
                            id: 'admin-packages-services',
                            label: 'Clinic Packages & Services',
                            href: '/app/admin/packages-services',
                            icon: 'bi-box-seam',
                            active: activeSection === 'packages' || activeSection === 'packages-services',
                            implemented: true,
                        },
                    ]
                    : []),
                ...(canSeeReports
                    ? [
                        {
                            id: 'admin-reports',
                            label: 'Management Reports',
                            href: '/app/admin/reports',
                            icon: 'bi-bar-chart-line',
                            active: activeSection === 'admin-reports',
                            implemented: true,
                        },
                    ]
                    : []),
                ...(canSeeExports
                    ? [
                        {
                            id: 'admin-exports',
                            label: 'Clinic Data',
                            href: '/app/admin/exports',
                            icon: 'bi-cloud-arrow-down',
                            active: activeSection === 'admin-exports',
                            implemented: true,
                        },
                    ]
                    : []),
                ...(canSeeSettings
                    ? [
                        {
                            id: 'admin-settings',
                            label: 'Clinic Settings',
                            href: '/app/admin/settings',
                            icon: 'bi-sliders2',
                            active: activeSection === 'admin-settings' || activeSection === 'admin-preferences',
                            implemented: true,
                        },
                    ]
                    : []),
            ]
            : []),
        ...(canSeeAudit ? [{ id: 'audit-logs', label: 'Audit Logs', href: '/app/audit-logs', icon: 'bi-shield-check', active: activeSection === 'audit', implemented: true }] : []),
    ];

    const platformItems: SidebarNavItem[] = isPlatformOperator
        ? [
            {
                id: 'platform-overview',
                label: 'Overview',
                href: '/app/platform',
                icon: 'bi-grid-1x2',
                active: activeSection === 'platform-overview' || activeSection === 'overview',
                implemented: true,
            },
            {
                id: 'platform-clinics',
                label: 'Clinics & Branches',
                href: '/app/platform/clinics',
                icon: 'bi-building',
                active: activeSection === 'platform-clinics',
                implemented: true,
            },
            {
                id: 'platform-accounts',
                label: 'Account Management',
                href: '/app/platform/accounts',
                icon: 'bi-people',
                active: activeSection === 'platform-accounts',
                implemented: true,
            },
            {
                id: 'platform-support',
                label: 'Support & Messages',
                href: '/app/platform/support',
                icon: 'bi-chat-left-text',
                active: activeSection === 'platform-support',
                implemented: true,
            },
            {
                id: 'platform-monitoring',
                label: 'Monitoring',
                href: '/app/platform/monitoring',
                icon: 'bi-activity',
                active: activeSection === 'platform-monitoring' || activeSection === 'platform-audit',
                implemented: true,
            },
        ]
        : [];

    const platformSystemItems: SidebarNavItem[] = isPlatformOperator
        ? [
            {
                id: 'platform-settings',
                label: 'Platform Settings',
                href: '/app/platform/settings',
                icon: 'bi-sliders2',
                active: activeSection === 'platform-settings' || activeSection === 'platform-connection',
                implemented: true,
            },
        ]
        : [];

    const patientSectionLabel = 'Records';

    // In Team-Based mode, administrators focus strictly on administration;
    // Clinical Operations and Records are omitted for administrators (role-based separation).
    // In Solo Practice / All-in-One mode, administrators handle clinical operations and administration.

    const sections: SidebarNavSection[] = isPlatformOperator
        ? [
            { label: 'Platform Operations', items: platformItems },
            { label: 'System & Settings', items: platformSystemItems },
        ]
        : isTeamBasedAdmin
        ? [
            ...(adminItems.length > 0 ? [{ label: 'Administration', items: adminItems }] : []),
        ]
        : [
            ...(clinicalItems.length > 0 ? [{ label: 'Clinical Operations', items: clinicalItems }] : []),
            ...(patientAndBillingItems.length > 0 ? [{ label: patientSectionLabel, items: patientAndBillingItems }] : []),
            ...(adminItems.length > 0 ? [{ label: canSeeAdmin ? 'Administration' : 'Governance & Audit', items: adminItems }] : []),
        ];

    const capabilityPills = useMemo(() => {
        if (isPlatformOperator) {
            return [
                {
                    key: 'platform.governance',
                    label: formatCapabilityLabel('platform.governance'),
                    tone: 'bg-purple-50 text-purple-700 border-purple-200/70',
                },
                {
                    key: 'platform.clinics',
                    label: formatCapabilityLabel('platform.clinics'),
                    tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
                },
                {
                    key: 'platform.monitoring',
                    label: formatCapabilityLabel('platform.monitoring'),
                    tone: 'bg-teal-50 text-teal-700 border-teal-200/70',
                },
            ];
        }

        const candidates: Array<{ active: boolean; slug: string; tone: string }> = [
            {
                active: canSeeReception,
                slug: userCaps['queue.manage'] ? 'queue.manage' : 'queue.view',
                tone: 'bg-sky-50 text-sky-700 border-sky-200/70',
            },
            {
                active: canSeeDcc,
                slug: userCaps['clinical_records.write'] ? 'clinical_records.write' : 'clinical_records.read',
                tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
            },
            {
                active: canSeeCalendar,
                slug: userCaps['appointments.create'] ? 'appointments.create' : 'appointments.view',
                tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
            },
            {
                active: canSeePatients,
                slug: 'patients.view',
                tone: 'bg-teal-50 text-teal-700 border-teal-200/70',
            },
            {
                active: canSeeBilling,
                slug: 'billing.view',
                tone: 'bg-amber-50 text-amber-800 border-amber-200/70',
            },
            {
                active: canSeeAdmin,
                slug: 'users.manage',
                tone: 'bg-slate-100 text-slate-700 border-slate-200/80',
            },
            {
                active: canSeeSettings,
                slug: 'settings.manage',
                tone: 'bg-slate-100 text-slate-700 border-slate-200/80',
            },
            {
                active: canSeeReports,
                slug: 'reports.view',
                tone: 'bg-violet-50 text-violet-700 border-violet-200/70',
            },
        ];

        const seen = new Set<string>();
        const result: Array<{ key: string; label: string; tone: string }> = [];
        for (const candidate of candidates) {
            if (!candidate.active) continue;
            const label = formatCapabilityLabel(candidate.slug);
            if (seen.has(label)) continue;
            seen.add(label);
            result.push({ key: candidate.slug, label, tone: candidate.tone });
        }
        return result;
    }, [
        isPlatformOperator,
        canSeeReception,
        canSeeDcc,
        canSeeCalendar,
        canSeePatients,
        canSeeBilling,
        canSeeAdmin,
        canSeeSettings,
        canSeeReports,
        userCaps,
    ]);

    const toggleSidebar = () => {
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setMobileSidebarOpen((prev) => !prev);
        } else {
            sidebarToggledRef.current = true;
            setDesktopSidebarOpen((prev) => !prev);
        }
    };

    return (
        <MotionProvider>
            <div
                style={{
                    '--app-sidebar-width': desktopSidebarOpen ? '268px' : '72px',
                } as React.CSSProperties}
                className={`min-h-screen max-w-full overflow-x-clip ${activeSection === 'calendar' ? 'h-screen overflow-hidden' : ''} bg-[#f7fafc] text-[#122a50] flex flex-col font-sans`}
            >
                <a
                    href="#main-clinical-workspace"
                    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[1200] focus:rounded-lg focus:bg-[#122a50] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
                >
                    Skip to main clinical workspace
                </a>

                <div className={`flex flex-1 min-w-0 ${activeSection === 'calendar' ? 'h-full min-h-0 overflow-hidden' : 'min-h-screen'}`}>
                    <SidebarNav
                        sections={sections}
                        desktopSidebarOpen={desktopSidebarOpen}
                        mobileSidebarOpen={mobileSidebarOpen}
                        onToggleSidebar={toggleSidebar}
                        onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
                        isPlatformOperator={isPlatformOperator}
                        brandName={brandName}
                        brandInitials={brandInitials}
                        formattedRole={formattedRole}
                        logoUrl={logoUrl}
                        logoLoadError={logoLoadError}
                        onLogoError={() => {
                            if (logoUrl) setFailedLogoUrl(logoUrl);
                        }}
                        onLogoRef={handleLogoImageRef}
                        mobileHomeHref={mobileHomeHref}
                        desktopHomeHref={desktopHomeHref}
                        branchName={resolvedBranch?.name ?? null}
                    />

                    {/* Responsive Main Shell Column */}
                    <div className={`flex flex-1 min-w-0 flex-col ${activeSection === 'calendar' ? 'h-full min-h-0 overflow-hidden' : ''}`}>
                        {/* Frosted-Glass Application Header (<= 64px) */}
                        <header
                            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
                            className={`dentra-glass-header sticky top-0 z-[1020] ${activeSection === 'calendar' ? 'hidden lg:flex' : 'flex'
                                } h-16 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-slate-200/80 bg-white/85 backdrop-blur-md px-2.5 sm:px-5 lg:px-6`}
                        >
                            {/* LEFT: Mobile Drawer Trigger (< lg) + Compact Brand Mark (< lg) + Current Page Title */}
                            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5 overflow-hidden">
                                <button
                                    ref={navDrawerToggleRef}
                                    type="button"
                                    data-testid="nav-drawer-toggle"
                                    onClick={() => {
                                        setMobileSidebarOpen((prev) => {
                                            if (!prev) setUserMenuOpen(false);
                                            return !prev;
                                        });
                                    }}
                                    aria-expanded={mobileSidebarOpen}
                                    aria-controls="clinic-sidebar-nav"
                                    aria-label="Toggle navigation menu"
                                    className="hidden"
                                >
                                    <MenuDrawerIcon open={mobileSidebarOpen} />
                                </button>

                                <Link
                                    href={mobileHomeHref}
                                    data-testid="header-brand-link"
                                    aria-label={isPlatformOperator ? 'DENTRA Platform Control Center' : `${brandName} home`}
                                    className="flex lg:hidden shrink-0 items-center gap-2 rounded-xl p-1 hover:bg-slate-900/5 transition-colors no-underline focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                                >
                                    {isPlatformOperator ? (
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-950 text-purple-200 text-[11px] font-bold tracking-tight shadow-2xs">
                                            XOP
                                        </span>
                                    ) : logoUrl && !logoLoadError ? (
                                        <img
                                            ref={handleLogoImageRef}
                                            src={logoUrl}
                                            alt={brandName}
                                            onError={() => setFailedLogoUrl(logoUrl)}
                                            className="h-8 w-8 shrink-0 rounded-lg object-contain bg-white border border-slate-200/90 p-0.5 shadow-2xs"
                                        />
                                    ) : (
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#122a50] text-[#c5a059] text-[11px] font-bold tracking-tight shadow-2xs">
                                            {brandInitials}
                                        </span>
                                    )}
                                </Link>

                                {resolvedSubscriptionSummary && activeSection !== 'calendar' && (
                                    <Link
                                        href={resolvedSubscriptionSummary.upgrade_route || '/app/admin/preferences'}
                                        data-testid="mobile-subscription-days"
                                        className="inline-flex lg:hidden items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition-colors no-underline"
                                        aria-label={`Subscription: ${resolvedSubscriptionSummary.days_remaining !== null &&
                                            Number.isFinite(resolvedSubscriptionSummary.days_remaining)
                                            ? `${resolvedSubscriptionSummary.days_remaining} days left`
                                            : resolvedSubscriptionSummary.status
                                            }`}
                                    >
                                        <span
                                            className={`h-2 w-2 shrink-0 rounded-full ${resolvedSubscriptionSummary.status === 'active'
                                                ? 'bg-emerald-500'
                                                : resolvedSubscriptionSummary.status === 'trial'
                                                    ? 'bg-teal-500'
                                                    : 'bg-amber-500'
                                                }`}
                                            aria-hidden="true"
                                        />
                                        <span className="text-[#122a50] font-bold">
                                            {resolvedSubscriptionSummary.days_remaining !== null &&
                                                Number.isFinite(resolvedSubscriptionSummary.days_remaining)
                                                ? resolvedSubscriptionSummary.days_remaining === 1
                                                    ? '1 day left'
                                                    : `${resolvedSubscriptionSummary.days_remaining} days left`
                                                : (resolvedSubscriptionSummary.renewal_date_label || resolvedSubscriptionSummary.plan_label)}
                                        </span>
                                    </Link>
                                )}

                                <span className="hidden lg:inline-block h-5 w-px shrink-0 bg-slate-200/90" aria-hidden="true" />

                                <h1
                                    className="hidden lg:block truncate min-w-0 text-sm sm:text-[0.9375rem] font-semibold tracking-tight text-[#122a50]"
                                    title={typeof pageTitle === 'string' ? pageTitle : undefined}
                                >
                                    {pageTitle}
                                    {activeSection === 'patients' && (
                                        <span className="sr-only"> — Patient Registry</span>
                                    )}
                                </h1>
                            </div>

                            {/* RIGHT: Subscription Indicator (Authorized Owners/Admins) + NotificationBell + Account Menu */}
                            <div
                                className={`${activeSection === 'calendar' ? 'hidden lg:flex' : 'flex'
                                    } items-center gap-1.5 sm:gap-2.5 shrink-0`}
                            >
                                {resolvedSubscriptionSummary && (
                                    <div className="hidden md:inline-flex shrink-0">
                                        <SubscriptionBadge
                                            subscription={resolvedSubscriptionSummary}
                                            variant="compact"
                                            className="hidden md:inline-flex"
                                        />
                                    </div>
                                )}

                                {!isPlatformOperator && !(activeSection === 'calendar' && isCompactCalendarBell) && (
                                    <NotificationBell initialUnreadCount={unreadNotificationsCount} />
                                )}

                                <div ref={userMenuContainerRef} className="relative flex items-center shrink-0">
                                    <button
                                        ref={userMenuButtonRef}
                                        type="button"
                                        data-testid="user-menu-button"
                                        onClick={() => {
                                            setUserMenuOpen((prev) => {
                                                if (!prev) setMobileSidebarOpen(false);
                                                return !prev;
                                            });
                                        }}
                                        aria-expanded={userMenuOpen}
                                        aria-controls="user-menu-panel"
                                        aria-haspopup="menu"
                                        aria-label="Account and clinic session menu"
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center sm:justify-start gap-2 rounded-full sm:rounded-xl border border-slate-200/90 bg-white/80 hover:bg-slate-100/90 active:bg-slate-200/70 px-1.5 sm:px-2.5 py-1 text-sm font-semibold text-slate-900 shadow-2xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                                    >
                                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-xs font-bold text-[#c5a059]">
                                            {userName.charAt(0).toUpperCase() || 'U'}
                                        </span>
                                        <span
                                            className="hidden lg:inline max-w-28 md:max-w-36 truncate text-xs font-semibold text-slate-900"
                                            title={userName}
                                        >
                                            {shortName}
                                        </span>
                                        <svg
                                            width="14"
                                            height="14"
                                            viewBox="0 0 20 20"
                                            fill="currentColor"
                                            aria-hidden="true"
                                            focusable="false"
                                            className={`hidden lg:inline shrink-0 text-slate-500 transition-transform duration-150 ${userMenuOpen ? 'rotate-180' : ''
                                                }`}
                                        >
                                            <path
                                                fillRule="evenodd"
                                                d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                                                clipRule="evenodd"
                                            />
                                        </svg>
                                    </button>

                                    {/* Rebuilt Premium Account, Clinic/Branch Context & Session Menu */}
                                    <div
                                        id="user-menu-panel"
                                        role="menu"
                                        data-testid="user-menu-panel"
                                        hidden={!userMenuOpen}
                                        inert={!userMenuOpen}
                                        aria-hidden={!userMenuOpen}
                                        className={
                                            userMenuOpen
                                                ? 'dentra-scrollbar-hidden absolute right-0 top-full z-[1070] mt-2 w-[min(calc(100vw-1.5rem),22rem)] max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl'
                                                : 'hidden'
                                        }
                                    >
                                        {/* A. Identity Header: [Avatar] User Name [Role Badge] / email underneath */}
                                        <div className="border-b border-slate-200/80 bg-slate-50/90 p-4">
                                            <div className="flex items-center gap-3">
                                                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-sm font-bold text-[#c5a059] shadow-2xs">
                                                    {userInitials}
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                                                        <span
                                                            className="text-sm font-bold text-[#122a50] leading-snug break-words"
                                                            data-testid="user-menu-name"
                                                            title={userName}
                                                        >
                                                            {userName}
                                                        </span>
                                                        <span
                                                            data-testid="role-context-badge"
                                                            className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${isPlatformOperator
                                                                ? 'bg-purple-50 text-purple-800 border-purple-200/80'
                                                                : 'bg-teal-50 text-teal-800 border-teal-200/80'
                                                                }`}
                                                        >
                                                            {formattedRole}
                                                        </span>
                                                    </div>
                                                    {resolvedUser?.email && (
                                                        <div
                                                            className="truncate text-xs text-slate-500 mt-0.5"
                                                            data-testid="user-menu-email"
                                                            title={resolvedUser.email}
                                                        >
                                                            {resolvedUser.email}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* B. Organization Context & Switchers */}
                                        <div className="flex flex-col gap-2.5 border-b border-slate-200/80 px-4 py-3 bg-white">
                                            {isPlatformOperator ? (
                                                <div className="space-y-1">
                                                    <span
                                                        data-testid="tenant-context-badge"
                                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700"
                                                    >
                                                        <span className="h-2 w-2 rounded-full bg-purple-500 shrink-0" aria-hidden="true" />
                                                        <span className="truncate">Central Xoftware X Control Plane</span>
                                                    </span>
                                                    <div className="text-[11px] text-slate-500">
                                                        Authenticated via Central OIDC &amp; Verified MFA
                                                    </div>
                                                </div>
                                            ) : (
                                                resolvedTenant && (
                                                    <div className="space-y-2">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span
                                                                data-testid="tenant-context-badge"
                                                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 max-w-full"
                                                            >
                                                                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                                                                <span className="truncate">Clinic: {resolvedTenant.name}</span>
                                                            </span>
                                                        </div>
                                                        {availableTenants.length > 1 && (
                                                            <div>
                                                                <label
                                                                    htmlFor="switch-tenant-select"
                                                                    className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                                                >
                                                                    Switch Clinic Organization
                                                                </label>
                                                                <select
                                                                    id="switch-tenant-select"
                                                                    data-testid="switch-tenant-select"
                                                                    disabled={isSwitchingContext}
                                                                    value={resolvedTenant.id}
                                                                    onChange={(e) => handleSwitchTenant(Number(e.target.value))}
                                                                    className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0d9488] focus:outline-none cursor-pointer"
                                                                >
                                                                    {availableTenants.map((t) => (
                                                                        <option key={t.id} value={t.id}>
                                                                            {t.name} ({formatRoleLabel(t.role)})
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            )}

                                            {resolvedBranch && (
                                                <div className="space-y-2 pt-1 border-t border-slate-100">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span
                                                            data-testid="branch-context-badge"
                                                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 max-w-full"
                                                        >
                                                            <i className="bi bi-geo-alt-fill text-amber-600 text-[11px] shrink-0" aria-hidden="true" />
                                                            <span className="truncate">Branch: {resolvedBranch.name}</span>
                                                        </span>
                                                    </div>
                                                    {availableBranches.length > 1 && (
                                                        <div>
                                                            <label
                                                                htmlFor="switch-branch-select"
                                                                className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                                                            >
                                                                Switch Active Branch
                                                            </label>
                                                            <select
                                                                id="switch-branch-select"
                                                                data-testid="switch-branch-select"
                                                                disabled={isSwitchingContext}
                                                                value={resolvedBranch.id}
                                                                onChange={(e) => handleSwitchBranch(Number(e.target.value))}
                                                                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0d9488] focus:outline-none cursor-pointer"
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

                                            {/* Compact Subscription Indicator for Mobile Owners/Admins */}
                                            {resolvedSubscriptionSummary && (
                                                <div className="md:hidden pt-1">
                                                    <SubscriptionBadge
                                                        subscription={resolvedSubscriptionSummary}
                                                        variant="compact"
                                                        className="md:hidden w-full"
                                                    />
                                                </div>
                                            )}
                                        </div>

                                        {/* C. Operational Capabilities */}
                                        <div className="border-b border-slate-200/80 px-4 py-3 bg-white" data-testid="user-menu-capabilities">
                                            <div className="mb-2 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                <span>{isPlatformOperator ? 'Platform Authority' : 'Operational Capabilities'}</span>
                                                <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-teal-800">
                                                    {isPlatformOperator
                                                        ? 'Zero-PHI Operations'
                                                        : isDoctor && Boolean(userCaps['queue.manage'])
                                                            ? 'All-in-One Dentist'
                                                            : formattedRole}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap gap-1">
                                                {capabilityPills.map((cap) => (
                                                    <span
                                                        key={cap.key}
                                                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium ${cap.tone}`}
                                                    >
                                                        {cap.label}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>

                                        {/* D. Account Actions */}
                                        <div className="p-2 space-y-1 bg-white">
                                            {isPlatformOperator ? (
                                                <>
                                                    <Link
                                                        href="/app/platform"
                                                        data-testid="menu-platform-control-link"
                                                        onClick={() => setUserMenuOpen(false)}
                                                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-purple-900 hover:bg-purple-50 transition-colors no-underline"
                                                    >
                                                        <i className="bi bi-shield-lock text-sm text-purple-600" aria-hidden="true" />
                                                        <span>Platform Control Center</span>
                                                    </Link>
                                                    <Link
                                                        href="/app/platform/settings"
                                                        data-testid="menu-platform-settings-link"
                                                        onClick={() => setUserMenuOpen(false)}
                                                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors no-underline"
                                                    >
                                                        <i className="bi bi-sliders2 text-sm text-slate-500" aria-hidden="true" />
                                                        <span>Platform Settings</span>
                                                    </Link>
                                                </>
                                            ) : (
                                                <>
                                                    {/* My Profile */}
                                                    <Link
                                                        href="/app/profile"
                                                        data-testid="menu-my-profile-link"
                                                        onClick={() => setUserMenuOpen(false)}
                                                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-[#122a50] transition-colors no-underline"
                                                    >
                                                        <i className="bi bi-person-circle text-sm text-slate-500" aria-hidden="true" />
                                                        <span>My Profile</span>
                                                    </Link>

                                                    {/* Clinic Administration & Team, when authorized */}
                                                    {canSeeAdmin && (
                                                        <Link
                                                            href="/app/admin/staff"
                                                            data-testid="menu-clinic-admin-link"
                                                            onClick={() => setUserMenuOpen(false)}
                                                            className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-[#122a50] transition-colors no-underline"
                                                        >
                                                            <i className="bi bi-people text-sm text-slate-500" aria-hidden="true" />
                                                            <span>Clinic Administration &amp; Team</span>
                                                        </Link>
                                                    )}

                                                    {canSeeSettings && (
                                                        <Link
                                                            href="/app/admin/settings"
                                                            data-testid="menu-clinic-settings-link"
                                                            onClick={() => setUserMenuOpen(false)}
                                                            className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors no-underline"
                                                        >
                                                            <i className="bi bi-sliders2 text-sm text-slate-500" aria-hidden="true" />
                                                            <span>Clinic Preferences &amp; Settings</span>
                                                        </Link>
                                                    )}

                                                    {!pwaInstallState.isInstalled && (
                                                        pwaInstallState.canPromptInstall ? (
                                                            <button
                                                                type="button"
                                                                data-testid="menu-install-pwa"
                                                                onClick={() => {
                                                                    setUserMenuOpen(false);
                                                                    void promptNativePwaInstall();
                                                                }}
                                                                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#122a50] hover:bg-teal-50/70 transition-colors text-left cursor-pointer"
                                                            >
                                                                <i className="bi bi-download text-sm text-[#0d9488]" aria-hidden="true" />
                                                                <span className="truncate">Install {resolvedTenant?.short_name || resolvedTenant?.name || 'DENTRA'}</span>
                                                            </button>
                                                        ) : (
                                                            <Link
                                                                href="/app/settings/app"
                                                                data-testid="menu-install-pwa"
                                                                onClick={() => setUserMenuOpen(false)}
                                                                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#122a50] hover:bg-teal-50/70 transition-colors no-underline"
                                                            >
                                                                <i className="bi bi-download text-sm text-[#0d9488]" aria-hidden="true" />
                                                                <span className="truncate">Install {resolvedTenant?.short_name || resolvedTenant?.name || 'DENTRA'}</span>
                                                            </Link>
                                                        )
                                                    )}
                                                </>
                                            )}

                                            {/* Visually Distinct Destructive Sign Out */}
                                            <div className="pt-1 mt-1 border-t border-slate-100">
                                                <button
                                                    type="button"
                                                    data-testid="menu-logout-button"
                                                    disabled={isLoggingOut}
                                                    onClick={handleLogout}
                                                    className="flex min-h-[42px] w-full items-center gap-2.5 rounded-xl border border-rose-200/80 bg-rose-50/80 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100/80 active:bg-rose-100 transition-colors text-left disabled:opacity-50 cursor-pointer"
                                                >
                                                    <i className="bi bi-box-arrow-right text-sm text-rose-600" aria-hidden="true" />
                                                    <span>{isLoggingOut ? 'Signing Out...' : 'Sign Out'}</span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </header>

                        {subscriptionAlert && (
                            <div className="px-4 pt-4 sm:px-6" data-testid="realtime-subscription-alert">
                                <AlertBanner
                                    tone={subscriptionAlert.tone}
                                    title={subscriptionAlert.title}
                                    action={
                                        <button
                                            type="button"
                                            onClick={dismissAlert}
                                            className="text-xs font-semibold underline hover:opacity-80 cursor-pointer"
                                        >
                                            Dismiss
                                        </button>
                                    }
                                >
                                    {subscriptionAlert.message}
                                </AlertBanner>
                            </div>
                        )}

                        {showBanner && banner && (
                            <div className="px-4 pt-4 sm:px-6">
                                <AlertBanner
                                    tone={banner.type}
                                    title={`Subscription Status: ${resolvedNavigation?.subscription_state ?? 'Notice'}`}
                                >
                                    {banner.message}
                                </AlertBanner>
                            </div>
                        )}

                        {(Boolean(resolvedEffectiveAccess?.is_read_only ?? resolvedNavigation?.effective_access?.is_read_only ?? resolvedNavigation?.is_read_only) ||
                            resolvedEffectiveAccess?.subscription_state === 'expired' ||
                            resolvedEffectiveAccess?.subscription_state === 'suspended' ||
                            resolvedNavigation?.subscription_state === 'expired' ||
                            resolvedNavigation?.subscription_state === 'suspended') && (
                                <div className="px-4 pt-4 sm:px-6" data-testid="subscription-expired-banner">
                                    <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 sm:p-5 shadow-xs">
                                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                                            <div className="flex items-start gap-3">
                                                <div className="rounded-xl bg-amber-100 p-2.5 text-amber-700 shrink-0">
                                                    <i className="bi bi-exclamation-triangle-fill text-xl" />
                                                </div>
                                                <div>
                                                    <h3 className="text-sm font-bold text-amber-900">
                                                        Your DENTRA subscription has expired.
                                                    </h3>
                                                    <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                                                        Your clinic data is preserved and available in <strong>read-only mode</strong>. You can review your records and securely download your business data. Contact your subscription administrator or renew your plan to restore normal operations.
                                                    </p>
                                                </div>
                                            </div>
                                            {canSeeExports && (
                                                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                                                    <Link
                                                        href="/app/admin/exports?scope=business"
                                                        data-testid="btn-banner-download-business-data"
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-900 hover:bg-amber-800 text-white text-xs font-bold shadow-2xs transition-colors no-underline cursor-pointer"
                                                    >
                                                        <i className="bi bi-download" />
                                                        <span>Download Business Data</span>
                                                    </Link>
                                                    <Link
                                                        href="/app/admin/exports?scope=branch"
                                                        data-testid="btn-banner-download-branch-data"
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-400 bg-white hover:bg-amber-50 text-amber-900 text-xs font-bold shadow-2xs transition-colors no-underline cursor-pointer"
                                                    >
                                                        <i className="bi bi-building-down" />
                                                        <span>Download Branch Data</span>
                                                    </Link>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                        {(activeSection === 'home'
                            || activeSection === 'dashboard'
                            || activeSection === 'admin-dashboard'
                            || activeSection === 'overview'
                            || activeSection === 'dcc') && (
                            <PwaInstallCard
                                appName={resolvedTenant?.short_name || resolvedTenant?.name || 'DENTRA'}
                                logoUrl={logoUrl}
                                mode="banner"
                            />
                        )}

                        <main
                            id="main-clinical-workspace"
                            className={
                                contentClassName !== undefined
                                    ? contentClassName
                                    : activeSection === 'calendar'
                                        ? [
                                            'flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden p-0',
                                            !shouldHideBottomNav ? 'pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0' : '',
                                        ]
                                            .filter(Boolean)
                                            .join(' ')
                                        : [
                                            'flex-1 min-w-0 overflow-x-hidden p-4 sm:p-6 lg:p-8',
                                            !shouldHideBottomNav ? 'pb-24 lg:pb-8' : '',
                                        ]
                                            .filter(Boolean)
                                            .join(' ')
                            }
                        >
                            {showRouteSkeleton && navigatingPath ? (
                                <RouteTransitionSkeleton path={navigatingPath} />
                            ) : (
                                children
                            )}
                        </main>
                    </div>
                </div>

                {!shouldHideBottomNav && (
                    <MobileBottomNav
                        user={resolvedUser}
                        tenant={resolvedTenant}
                        branch={resolvedBranch}
                        effectiveAccess={resolvedEffectiveAccess}
                        capabilities={resolvedCapabilities}
                        activeSection={activeSection}
                    />
                )}
                <Toaster />
            </div>
        </MotionProvider>
    );
};

export const PersistentAppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [shellOverrides, setShellOverrides] = useState<PersistentShellOverrides>({});
    const contextValue = useMemo(() => ({ setShellOverrides }), []);

    return (
        <PersistentShellContext.Provider value={contextValue}>
            <AppShellLayoutChrome {...shellOverrides}>{children}</AppShellLayoutChrome>
        </PersistentShellContext.Provider>
    );
};

export const AppShellLayout: React.FC<AppShellLayoutProps> = (props) => {
    const persistentCtx = useContext(PersistentShellContext);
    const {
        user,
        tenant,
        branch,
        capabilities,
        navigation,
        effectiveAccess,
        activeSection,
        title,
        subtitle,
        hideBottomNav,
        contentClassName,
        children,
    } = props;

    useLayoutEffect(() => {
        if (!persistentCtx) return;
        persistentCtx.setShellOverrides((prev) => {
            if (
                prev.user === user &&
                prev.tenant === tenant &&
                prev.branch === branch &&
                prev.capabilities === capabilities &&
                prev.navigation === navigation &&
                prev.effectiveAccess === effectiveAccess &&
                prev.activeSection === activeSection &&
                prev.title === title &&
                prev.subtitle === subtitle &&
                prev.hideBottomNav === hideBottomNav &&
                prev.contentClassName === contentClassName
            ) {
                return prev;
            }
            return {
                user,
                tenant,
                branch,
                capabilities,
                navigation,
                effectiveAccess,
                activeSection,
                title,
                subtitle,
                hideBottomNav,
                contentClassName,
            };
        });
    }, [
        persistentCtx,
        user,
        tenant,
        branch,
        capabilities,
        navigation,
        effectiveAccess,
        activeSection,
        title,
        subtitle,
        hideBottomNav,
        contentClassName,
    ]);

    useLayoutEffect(() => {
        if (!persistentCtx) return;
        return () => {
            persistentCtx.setShellOverrides({});
        };
    }, [persistentCtx]);

    if (persistentCtx) {
        return <>{children}</>;
    }

    return <AppShellLayoutChrome {...props} />;
};
