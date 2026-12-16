import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Layouts/AppShellLayout';
import { PageTransition, TapScale } from '@/Components/mobile/MotionPrimitives';
import { formatRoleLabel } from '@/lib/roleLabels';
import { resolveWorkspaceRoute } from '@/lib/mobileNav';
import { SubscriptionBadge } from '@/Components/ui/SubscriptionBadge';
import { HomeAppBar } from '@/Components/Home/HomeAppBar';
import { DoctorHomeView } from '@/Components/Home/DoctorHomeView';
import { ReceptionistHomeView } from '@/Components/Home/ReceptionistHomeView';
import { AdminHomeView } from '@/Components/Home/AdminHomeView';
import type {
    DoctorExperienceData,
    ReceptionistExperienceData,
    AdminExperienceData,
} from '@/Components/Home/types';
import type { SharedInertiaProps } from '@/types/inertia';

export interface GreetingContext {
    dateLabel: string;
    isoDate: string;
    timezone: string;
    role: string;
    branchName: string;
    tenantName: string;
    workspaceRoute: string;
    workspaceLabel: string;
}

export interface SummaryCard {
    id: string;
    label: string;
    value: number;
    formattedValue?: string;
    unit?: string;
    icon: string;
    color: string;
    route: string;
}

export interface UpcomingAppointmentItem {
    id: number;
    patient_id: number;
    patient_name: string;
    scheduled_start_at: string | null;
    time_label: string;
    status: string;
    dentist_name: string;
    scheduling_type: string;
}

export interface HomeReminderItem {
    id: string;
    title: string;
    description: string;
    count: number;
    severity: 'urgent' | 'warning' | 'info';
    actionLabel: string;
    actionRoute: string;
}

export interface RecentActivityItem {
    id: string;
    label: string;
    detail: string;
    time: string;
    timestamp: string;
    statusBadge: 'success' | 'primary' | 'warning' | 'neutral' | 'info';
}

export interface HomeData {
    greetingContext: GreetingContext;
    summaryCards: SummaryCard[];
    metrics: Record<string, number>;
    upcomingAppointments: UpcomingAppointmentItem[];
    reminders: HomeReminderItem[];
    recentActivity: RecentActivityItem[];
    doctorExperience?: DoctorExperienceData | null;
    receptionistExperience?: ReceptionistExperienceData | null;
    adminExperience?: AdminExperienceData | null;
}

export interface HomePageProps {
    homeData: HomeData;
}

function formatAppointmentStatus(status: string): { label: string; className: string } {
    switch (status) {
        case 'confirmed':
            return {
                label: 'Confirmed',
                className: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
            };
        case 'checked_in':
            return {
                label: 'Checked In',
                className: 'bg-teal-50 text-teal-700 border-teal-200/80',
            };
        case 'in_progress':
            return {
                label: 'In Progress',
                className: 'bg-blue-50 text-blue-700 border-blue-200/80',
            };
        case 'completed':
            return {
                label: 'Completed',
                className: 'bg-slate-100 text-slate-700 border-slate-200/80',
            };
        case 'pending_confirmation':
            return {
                label: 'Pending Confirmation',
                className: 'bg-amber-50 text-amber-800 border-amber-200/80',
            };
        case 'needs_reschedule':
            return {
                label: 'Needs Reschedule',
                className: 'bg-orange-50 text-orange-800 border-orange-200/80',
            };
        default:
            return {
                label: status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
                className: 'bg-slate-50 text-slate-600 border-slate-200/80',
            };
    }
}

function getCardColorStyles(color: string): { bg: string; text: string; border: string } {
    switch (color) {
        case 'blue':
            return { bg: 'bg-sky-50/90', text: 'text-sky-700', border: 'border-sky-200/70' };
        case 'teal':
            return { bg: 'bg-teal-50/90', text: 'text-[#0d9488]', border: 'border-teal-200/70' };
        case 'amber':
            return { bg: 'bg-amber-50/90', text: 'text-amber-700', border: 'border-amber-200/70' };
        case 'indigo':
            return { bg: 'bg-[#122a50]/[0.07]', text: 'text-[#122a50]', border: 'border-[#122a50]/15' };
        case 'emerald':
            return { bg: 'bg-emerald-50/90', text: 'text-emerald-700', border: 'border-emerald-200/70' };
        default:
            return { bg: 'bg-slate-100/80', text: 'text-slate-700', border: 'border-slate-200/70' };
    }
}

function resolveDefaultWorkspaceLabel(role: string, explicitLabel?: string): string {
    if (explicitLabel && explicitLabel.trim().length > 0) {
        return explicitLabel.trim();
    }
    switch (role.toLowerCase()) {
        case 'doctor':
        case 'dentist':
            return 'Doctor Command Center';
        case 'org_owner':
        case 'clinic_owner':
        case 'admin':
        case 'branch_admin':
            return 'Admin Dashboard';
        default:
            return 'Reception Desk';
    }
}

function isSafeClinicRoute(route?: string | null): boolean {
    if (!route) return false;
    const normalized = route.trim().toLowerCase();
    return normalized.startsWith('/app/') && !normalized.startsWith('/app/platform');
}

const HONORIFIC_PREFIXES = new Set([
    'dr',
    'dr.',
    'dra',
    'dra.',
    'mr',
    'mr.',
    'mrs',
    'mrs.',
    'ms',
    'ms.',
    'miss',
    'prof',
    'prof.',
    'atty',
    'atty.',
    'engr',
    'engr.',
    'rev',
    'rev.',
]);

function resolveGreetingName(firstName?: string | null, fullName?: string | null): string {
    const trimmedFirst = firstName?.trim();
    if (trimmedFirst && !HONORIFIC_PREFIXES.has(trimmedFirst.toLowerCase())) {
        return trimmedFirst;
    }

    const [firstPart, secondPart] = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
    if (!firstPart) {
        return trimmedFirst || 'Clinician';
    }

    if (secondPart && HONORIFIC_PREFIXES.has(firstPart.toLowerCase())) {
        return `${firstPart} ${secondPart}`;
    }

    return firstPart;
}

export default function HomeIndex({ homeData }: HomePageProps) {
    const page = usePage<SharedInertiaProps>();
    const user = page.props.auth?.user;
    const tenant = page.props.tenant;
    const branch = page.props.branch;
    const effectiveAccess = page.props.effectiveAccess;
    const capabilities = page.props.capabilities ?? {};
    const subscriptionSummary = page.props.subscriptionSummary ?? null;

    const [isNavigating, setIsNavigating] = useState(false);

    useEffect(() => {
        if (typeof router?.on !== 'function') return;
        const removeStart = router.on('start', (event) => {
            const visit = (event as { detail?: { visit?: { only?: string[] } } })?.detail?.visit;
            if (!visit || (Array.isArray(visit.only) && visit.only.length > 0)) {
                return;
            }
            setIsNavigating(true);
        });
        const removeFinish = router.on('finish', () => setIsNavigating(false));
        return () => {
            if (typeof removeStart === 'function') removeStart();
            if (typeof removeFinish === 'function') removeFinish();
        };
    }, []);

    const greetingContext = homeData?.greetingContext;
    const summaryCards = homeData?.summaryCards ?? [];
    const upcomingAppointments = homeData?.upcomingAppointments ?? [];
    const reminders = homeData?.reminders ?? [];
    const recentActivity = homeData?.recentActivity ?? [];

    const initialMode = homeData?.adminExperience?.activeMode ?? 'all_in_one';
    const [adminMode, setAdminMode] = useState<'all_in_one' | 'team_based'>(initialMode);

    useEffect(() => {
        if (homeData?.adminExperience?.activeMode) {
            setAdminMode(homeData.adminExperience.activeMode);
        }
    }, [homeData?.adminExperience?.activeMode]);

    const handleModeChange = async (nextMode: 'all_in_one' | 'team_based') => {
        setAdminMode(nextMode);
        const targetOpsMode = nextMode === 'all_in_one' ? 'solo_practice' : 'team_based';
        try {
            await axios.post('/app/foundation/preferences', {
                operations_mode: targetOpsMode,
            });
        } catch {
            // Fallback for tests or disconnected mode
        }
        router.visit('/app/home', {
            data: { admin_mode: nextMode },
            preserveScroll: true,
        });
    };

    const handleBranchChange = (nextBranchId: number) => {
        router.flushAll?.();
        router.post(
            '/app/context/switch-branch',
            { branch_id: nextBranchId },
            {
                preserveScroll: true,
            }
        );
    };

    const timeGreeting = useMemo(() => {
        const hour = new Date().getHours();
        if (hour < 12) return 'Good morning';
        if (hour < 17) return 'Good afternoon';
        return 'Good evening';
    }, []);

    const userFirstName = resolveGreetingName(user?.first_name, user?.name);
    const rawRole = greetingContext?.role || effectiveAccess?.role || tenant?.role || user?.role || 'staff';
    const roleLabel = formatRoleLabel(rawRole, effectiveAccess?.staff_category);
    const activeClinicName = greetingContext?.tenantName || tenant?.name || 'Clinic';
    const activeBranchName = greetingContext?.branchName || branch?.name || 'Main Branch';

    const role = rawRole.toLowerCase();
    const isDentalAssistant = effectiveAccess?.staff_category === 'dental_assistant';
    const isAdmin = Boolean(effectiveAccess?.is_admin) || ['org_owner', 'admin', 'branch_admin'].includes(role);
    const serverModules = effectiveAccess?.modules;

    const canCalendar = serverModules?.calendar ?? (capabilities['appointments.view'] ?? true);
    const canPatients = serverModules?.patients ?? (capabilities['patients.view'] ?? true);
    const canFollowUps = serverModules
        ? serverModules.follow_up
        : Boolean(capabilities['appointments.view'] || capabilities['reminders.manage'] || capabilities['reminders.view']);
    const canBilling =
        (serverModules ? serverModules.billing : true) &&
        Boolean(capabilities['billing.view'] || capabilities['billing.process_payment'] || effectiveAccess?.actions?.billing_view);
    const isTenantWideAdmin = ['org_owner', 'admin'].includes(role);
    const canPackages =
        serverModules?.package_management !== undefined
            ? Boolean(serverModules.package_management)
            : Boolean(
                  isTenantWideAdmin &&
                      (serverModules ? serverModules.packages : true) &&
                      Boolean(capabilities['billing.view'] || effectiveAccess?.actions?.packages_view)
              );
    const canReports =
        serverModules?.reports !== undefined
            ? Boolean(serverModules.reports)
            : Boolean(isAdmin || capabilities['reports.view']);

    const workspaceHref = isSafeClinicRoute(greetingContext?.workspaceRoute)
        ? greetingContext!.workspaceRoute
        : resolveWorkspaceRoute({
            role,
            effectiveAccess,
            capabilities,
        });
    const workspaceLabel = resolveDefaultWorkspaceLabel(role, greetingContext?.workspaceLabel);

    const quickActions = [
        {
            id: 'workspace',
            label: workspaceLabel,
            href: workspaceHref,
            icon: 'bi-grid-1x2',
            color: 'indigo',
            enabled: isSafeClinicRoute(workspaceHref),
        },
        {
            id: 'calendar',
            label: 'Appointments',
            href: '/app/calendar',
            icon: 'bi-calendar2-week',
            color: 'blue',
            enabled: canCalendar,
        },
        {
            id: 'patients',
            label: 'Patient Records',
            href: '/app/patients',
            icon: 'bi-person-vcard',
            color: 'teal',
            enabled: canPatients,
        },
        {
            id: 'follow-ups',
            label: 'Follow-up Center',
            href: '/app/follow-ups',
            icon: 'bi-clock-history',
            color: 'amber',
            enabled: canFollowUps,
        },
        {
            id: 'billing',
            label: 'Billing & POS',
            href: '/app/billing',
            icon: 'bi-cash-coin',
            color: 'emerald',
            enabled: canBilling,
        },
        {
            id: 'packages',
            label: 'Clinic Packages & Services',
            href: '/app/admin/packages-services',
            icon: 'bi-box-seam',
            color: 'teal',
            enabled: canPackages,
        },
        {
            id: 'reports',
            label: 'Practice Reports',
            href: '/app/admin/reports',
            icon: 'bi-bar-chart-line',
            color: 'indigo',
            enabled: canReports,
        },
    ].filter((action) => action.enabled && isSafeClinicRoute(action.href));

    const dateDisplay =
        greetingContext?.dateLabel ||
        new Date().toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
        });

    const hasDedicatedRoleExperience = Boolean(
        (isAdmin && homeData?.adminExperience) ||
        (role === 'doctor' && homeData?.doctorExperience) ||
        ((role === 'staff' || isDentalAssistant) && homeData?.receptionistExperience)
    );

    return (
        <AppShellLayout activeSection={'home' as any} title="Home">
            <Head title="Home — DENTRA V2" />

            <PageTransition>
                <div data-testid="mobile-home-page" className="space-y-5 sm:space-y-6 pb-12">
                    {/* Compact Native App-Style Top Header Bar */}
                    <HomeAppBar
                        clinicName={activeClinicName}
                        branchName={activeBranchName}
                        roleLabel={roleLabel}
                        userGreeting={`${timeGreeting}, ${userFirstName}`}
                        dateLabel={dateDisplay}
                    />

                    {/* Authorized Owner/Admin Subscription Summary */}
                    {subscriptionSummary && (
                        <div className="md:hidden">
                            <SubscriptionBadge subscription={subscriptionSummary} variant="card" />
                        </div>
                    )}

                    {/* 1. Dedicated Doctor Home Experience */}
                    {role === 'doctor' && homeData?.doctorExperience && (
                        <DoctorHomeView
                            data={homeData.doctorExperience}
                            workspaceUrl={workspaceHref}
                        />
                    )}

                    {/* 2. Dedicated Receptionist Home Experience */}
                    {(role === 'staff' || isDentalAssistant) && homeData?.receptionistExperience && (
                        <ReceptionistHomeView
                            data={homeData.receptionistExperience}
                            receptionUrl={workspaceHref}
                        />
                    )}

                    {/* 3 & 4. Dedicated Administrator Home Experience (All-in-One and Team-Based Modes) */}
                    {isAdmin && homeData?.adminExperience && (
                        <AdminHomeView
                            data={homeData.adminExperience}
                            mode={adminMode}
                            onModeChange={handleModeChange}
                            onBranchChange={handleBranchChange}
                        />
                    )}

                    {/* Daily Overview Summary KPI Cards & Quick Actions (Fallback when no dedicated role experience) */}
                    {!hasDedicatedRoleExperience && (
                        <>
                            <section aria-labelledby="home-summary-title" className="space-y-2.5">
                                <div className="flex items-center justify-between px-0.5">
                                    <h2 id="home-summary-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                        Daily Overview
                                    </h2>
                                    <span className="text-[11px] text-slate-500 font-medium">Live branch metrics</span>
                                </div>

                                <div
                                    data-testid="home-summary-grid"
                                    className={`grid ${
                                        summaryCards.length === 5
                                            ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                                            : summaryCards.length === 3
                                              ? 'grid-cols-1 sm:grid-cols-3'
                                              : 'grid-cols-2 lg:grid-cols-4'
                                    } gap-3 sm:gap-4`}
                                >
                                    {isNavigating ? (
                                        Array.from({ length: Math.max(summaryCards.length, 4) }).map((_, idx) => (
                                            <div
                                                key={`kpi-skeleton-${idx}`}
                                                className="dentra-glass-surface rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 min-h-[112px] sm:min-h-[120px] flex flex-col justify-between"
                                                aria-hidden="true"
                                            >
                                                <div className="dentra-skeleton h-8 w-8 rounded-xl" />
                                                <div className="space-y-2 mt-3">
                                                    <div className="dentra-skeleton h-6 w-20 rounded-md" />
                                                    <div className="dentra-skeleton h-3.5 w-28 rounded-md" />
                                                </div>
                                            </div>
                                        ))
                                    ) : summaryCards.length === 0 ? (
                                        <div className="col-span-2 lg:col-span-4 dentra-glass-surface p-6 rounded-2xl border border-slate-200/80 text-center text-slate-500 text-xs">
                                            No operational metrics available for your current view.
                                        </div>
                                    ) : (
                                        summaryCards.map((card) => {
                                            const colorStyle = getCardColorStyles(card.color);
                                            const displayValue =
                                                card.formattedValue !== undefined ? card.formattedValue : card.value;
                                            const targetRoute = isSafeClinicRoute(card.route) ? card.route : workspaceHref;

                                            return (
                                                <TapScale key={card.id} className="h-full">
                                                    <Link
                                                        href={targetRoute}
                                                        data-testid={`home-kpi-${card.id}`}
                                                        className="dentra-glass-surface flex flex-col justify-between p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 hover:border-teal-400/80 hover:shadow-sm transition-all h-full min-h-[112px] sm:min-h-[120px] no-underline group select-none"
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <div
                                                                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl ${colorStyle.bg} ${colorStyle.text} border ${colorStyle.border} flex items-center justify-center shrink-0`}
                                                            >
                                                                <i className={`bi ${card.icon} text-sm sm:text-base`} aria-hidden="true" />
                                                            </div>
                                                            <i
                                                                className="bi bi-arrow-up-right text-xs text-slate-300 group-hover:text-[#0d9488] transition-colors shrink-0"
                                                                aria-hidden="true"
                                                            />
                                                        </div>

                                                        <div className="mt-2.5 min-w-0">
                                                            <div className="tabular-nums font-bold text-lg sm:text-xl lg:text-2xl text-[#122a50] tracking-tight leading-tight break-words">
                                                                {displayValue}
                                                            </div>
                                                            <p className="text-[11px] sm:text-xs font-medium text-slate-600 mt-1 line-clamp-2 leading-snug group-hover:text-slate-900 transition-colors">
                                                                {card.label}
                                                            </p>
                                                        </div>
                                                    </Link>
                                                </TapScale>
                                            );
                                        })
                                    )}
                                </div>
                            </section>

                            {/* Quick Actions Grid: Full Readable Labels (Zero Truncation Clipping) */}
                            <section aria-labelledby="home-quick-actions-title" className="space-y-2.5">
                                <div className="flex items-center justify-between px-0.5">
                                    <h2 id="home-quick-actions-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Quick Actions
                                    </h2>
                                    <span className="text-[11px] text-slate-400 font-medium">Authorized modules</span>
                                </div>

                                <div data-testid="home-quick-actions" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
                                    {quickActions.map((action) => {
                                        const colorStyle = getCardColorStyles(action.color);
                                        return (
                                            <TapScale key={action.id} className="h-full">
                                                <Link
                                                    href={action.href}
                                                    data-testid={`home-quick-action-${action.id}`}
                                                    className="dentra-glass-surface flex flex-col justify-between gap-2.5 p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 hover:border-teal-400/80 hover:shadow-xs active:bg-slate-50/90 transition-all min-h-[76px] sm:min-h-[82px] h-full no-underline text-slate-800 group"
                                                >
                                                    <div className="flex items-center justify-between w-full gap-2">
                                                        <div
                                                            className={`w-8 h-8 rounded-xl ${colorStyle.bg} ${colorStyle.text} border ${colorStyle.border} flex items-center justify-center shrink-0 transition-colors`}
                                                        >
                                                            <i className={`bi ${action.icon} text-sm`} aria-hidden="true" />
                                                        </div>
                                                        <i
                                                            className="bi bi-chevron-right text-[10px] text-slate-300 group-hover:text-[#0d9488] shrink-0 transition-colors"
                                                            aria-hidden="true"
                                                        />
                                                    </div>
                                                    <span className="text-xs sm:text-[13px] font-semibold text-slate-800 group-hover:text-[#0d9488] leading-tight break-words transition-colors">
                                                        {action.label}
                                                    </span>
                                                </Link>
                                            </TapScale>
                                        );
                                    })}
                                </div>
                            </section>
                        </>
                    )}

                    {/* Actionable Reminders Section (Rendered only when real reminders exist) */}
                    {reminders.length > 0 && (
                        <section aria-labelledby="home-reminders-title" data-testid="home-reminders" className="space-y-2.5">
                            <div className="flex items-center justify-between px-0.5">
                                <h2 id="home-reminders-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Actionable Reminders
                                </h2>
                                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-amber-100/90 text-amber-800 border border-amber-200/80 text-[10px] font-bold">
                                    {reminders.length} Active
                                </span>
                            </div>

                            <div className="grid grid-cols-1 gap-2.5">
                                {reminders.map((reminder) => {
                                    const severityAccent =
                                        reminder.severity === 'urgent'
                                            ? 'border-l-4 border-l-rose-500 border-rose-200/70'
                                            : reminder.severity === 'warning'
                                                ? 'border-l-4 border-l-amber-500 border-amber-200/70'
                                                : 'border-l-4 border-l-sky-500 border-sky-200/70';

                                    const iconTile =
                                        reminder.severity === 'urgent'
                                            ? 'bg-rose-50 text-rose-600 border-rose-200/70'
                                            : reminder.severity === 'warning'
                                                ? 'bg-amber-50 text-amber-600 border-amber-200/70'
                                                : 'bg-sky-50 text-sky-600 border-sky-200/70';

                                    const iconClass =
                                        reminder.severity === 'urgent'
                                            ? 'bi-exclamation-octagon-fill'
                                            : reminder.severity === 'warning'
                                                ? 'bi-exclamation-triangle-fill'
                                                : 'bi-info-circle-fill';

                                    const safeActionRoute = isSafeClinicRoute(reminder.actionRoute)
                                        ? reminder.actionRoute
                                        : workspaceHref;

                                    return (
                                        <div
                                            key={reminder.id}
                                            data-testid={`home-reminder-${reminder.id}`}
                                            className={`dentra-glass-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border ${severityAccent} transition-colors`}
                                        >
                                            <div className="flex items-start gap-3 min-w-0">
                                                <div
                                                    className={`w-8 h-8 rounded-xl border ${iconTile} flex items-center justify-center shrink-0 mt-0.5`}
                                                >
                                                    <i className={`bi ${iconClass} text-sm leading-none`} aria-hidden="true" />
                                                </div>
                                                <div className="min-w-0">
                                                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                                                        {reminder.title}
                                                    </h3>
                                                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                                        {reminder.description}
                                                    </p>
                                                </div>
                                            </div>

                                            <TapScale className="shrink-0 w-full sm:w-auto">
                                                <Link
                                                    href={safeActionRoute}
                                                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/90 border border-slate-200 text-xs font-semibold text-[#122a50] hover:text-[#0d9488] hover:border-teal-300 shadow-2xs transition-colors min-h-[44px] w-full sm:w-auto no-underline"
                                                >
                                                    <span>{reminder.actionLabel}</span>
                                                    <i className="bi bi-chevron-right text-[10px]" aria-hidden="true" />
                                                </Link>
                                            </TapScale>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {/* Upcoming Appointments & Recent Activity Responsive Grid */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-start">
                        {/* Upcoming Appointments Section */}
                        <section aria-labelledby="home-upcoming-appointments-title" className="xl:col-span-7 space-y-2.5">
                            <div className="flex items-center justify-between px-0.5">
                                <h2 id="home-upcoming-appointments-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Upcoming Appointments
                                </h2>
                                {canCalendar && (
                                    <Link
                                        href="/app/calendar"
                                        className="text-xs font-semibold text-[#0d9488] hover:text-[#0f766e] inline-flex items-center gap-1 no-underline"
                                    >
                                        <span>View Calendar</span>
                                        <i className="bi bi-arrow-right text-[10px]" aria-hidden="true" />
                                    </Link>
                                )}
                            </div>

                            <div data-testid="home-upcoming-appointments" className="space-y-2.5">
                                {upcomingAppointments.length === 0 ? (
                                    <div className="dentra-glass-surface p-7 sm:p-8 rounded-2xl border border-slate-200/80 text-center flex flex-col items-center justify-center gap-2">
                                        <div className="w-11 h-11 rounded-2xl bg-slate-100/80 border border-slate-200/70 text-slate-400 flex items-center justify-center text-lg">
                                            <i className="bi bi-calendar-check" aria-hidden="true" />
                                        </div>
                                        <h3 className="text-sm font-bold text-slate-800">No upcoming appointments today</h3>
                                        <p className="text-xs text-slate-500 max-w-sm">
                                            Your schedule is clear or no further visits are scheduled for today.
                                        </p>
                                        {canCalendar && (
                                            <TapScale className="mt-1.5">
                                                <Link
                                                    href="/app/calendar"
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 border border-teal-200 text-xs font-semibold text-[#0d9488] hover:bg-teal-100 transition-colors min-h-[44px] no-underline"
                                                >
                                                    <span>Open Calendar</span>
                                                    <i className="bi bi-arrow-right text-[11px]" aria-hidden="true" />
                                                </Link>
                                            </TapScale>
                                        )}
                                    </div>
                                ) : (
                                    upcomingAppointments.map((appt) => {
                                        const statusBadge = formatAppointmentStatus(appt.status);
                                        const primaryHref = canPatients
                                            ? `/app/patients?patient_id=${appt.patient_id}`
                                            : '/app/calendar';

                                        return (
                                            <div
                                                key={appt.id}
                                                data-testid={`home-appointment-${appt.id}`}
                                                className="dentra-glass-surface p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 hover:border-teal-400/70 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                            >
                                                <div className="flex items-start sm:items-center gap-3 min-w-0">
                                                    <div className="px-2.5 py-1.5 rounded-xl bg-[#122a50]/[0.06] border border-[#122a50]/12 text-[11px] font-bold tabular-nums text-[#122a50] shrink-0 text-center min-w-[72px]">
                                                        {appt.time_label}
                                                    </div>

                                                    <div className="space-y-1 min-w-0">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <Link
                                                                href={primaryHref}
                                                                className="text-sm font-bold text-slate-900 hover:text-[#0d9488] transition-colors break-words no-underline"
                                                            >
                                                                {appt.patient_name}
                                                            </Link>
                                                            <span
                                                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadge.className}`}
                                                            >
                                                                {statusBadge.label}
                                                            </span>
                                                        </div>

                                                        <p className="text-xs text-slate-500 flex items-center gap-1.5 min-w-0">
                                                            <i className="bi bi-person-badge text-slate-400 text-[11px] shrink-0" aria-hidden="true" />
                                                            <span className="truncate">{appt.dentist_name}</span>
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                                                    <TapScale className="flex-1 sm:flex-initial">
                                                        <Link
                                                            href={primaryHref}
                                                            className="inline-flex items-center justify-center px-3 py-2 rounded-xl bg-slate-100/80 hover:bg-slate-200/80 text-xs font-semibold text-slate-700 transition-colors min-h-[44px] w-full sm:w-auto no-underline"
                                                        >
                                                            {canPatients ? 'Patient Record' : 'Open Visit'}
                                                        </Link>
                                                    </TapScale>
                                                    {canCalendar && (
                                                        <TapScale className="flex-1 sm:flex-initial">
                                                            <Link
                                                                href="/app/calendar"
                                                                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-teal-50/90 hover:bg-teal-100 text-xs font-semibold text-[#0d9488] border border-teal-200/60 transition-colors min-h-[44px] w-full sm:w-auto no-underline"
                                                            >
                                                                <span>Calendar</span>
                                                                <i className="bi bi-arrow-right text-[10px]" aria-hidden="true" />
                                                            </Link>
                                                        </TapScale>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </section>

                        {/* Recent Activity Feed */}
                        <section aria-labelledby="home-activity-title" className="xl:col-span-5 space-y-2.5">
                            <div className="flex items-center justify-between px-0.5">
                                <h2 id="home-activity-title" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Recent Activity
                                </h2>
                                <Link
                                    href="/app/audit-logs"
                                    className="text-[11px] font-bold text-teal-700 hover:text-teal-900 transition no-underline flex items-center gap-1"
                                >
                                    <span>Full Audit Trail</span>
                                    <span aria-hidden="true">&rarr;</span>
                                </Link>
                            </div>

                            {recentActivity.length === 0 ? (
                                <div className="dentra-glass-surface p-6 rounded-2xl border border-slate-200/80 text-center text-slate-500 text-xs">
                                    No recent activity recorded for today.
                                </div>
                            ) : (
                                <div className="dentra-glass-surface rounded-2xl border border-slate-200/80 divide-y divide-slate-100/90 overflow-hidden">
                                    {recentActivity.map((activity) => {
                                        const dotColor =
                                            activity.statusBadge === 'success'
                                                ? 'bg-emerald-500'
                                                : activity.statusBadge === 'warning'
                                                    ? 'bg-amber-500'
                                                    : activity.statusBadge === 'primary'
                                                        ? 'bg-[#0d9488]'
                                                        : 'bg-slate-400';

                                        return (
                                            <div key={activity.id} className="flex items-center justify-between gap-3 p-3.5 sm:p-4">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <span className={`w-2 h-2 rounded-full ${dotColor} shrink-0`} aria-hidden="true" />
                                                    <div className="min-w-0">
                                                        <h3 className="text-xs font-bold text-slate-800 leading-snug break-words">
                                                            {activity.label}
                                                        </h3>
                                                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                                            {activity.detail}
                                                        </p>
                                                    </div>
                                                </div>

                                                <span className="text-[11px] tabular-nums text-slate-400 shrink-0 font-medium">
                                                    {activity.time}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                    </div>
                </div>
            </PageTransition>
        </AppShellLayout>
    );
}
