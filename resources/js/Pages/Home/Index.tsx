import { useMemo } from 'react';
import { Head, Link, usePage } from '@inertiajs/react';
import { AppShellLayout } from '@/Layouts/AppShellLayout';
import { PageTransition, TapScale } from '@/Components/mobile/MotionPrimitives';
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
}

export interface HomePageProps {
    homeData: HomeData;
}

function formatRoleLabel(role?: string): string {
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

function formatAppointmentStatus(status: string): { label: string; className: string } {
    switch (status) {
        case 'confirmed':
            return {
                label: 'Confirmed',
                className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
            };
        case 'checked_in':
            return {
                label: 'Checked In',
                className: 'bg-teal-50 text-teal-700 border-teal-200',
            };
        case 'in_progress':
            return {
                label: 'In Progress',
                className: 'bg-blue-50 text-blue-700 border-blue-200',
            };
        case 'completed':
            return {
                label: 'Completed',
                className: 'bg-slate-100 text-slate-700 border-slate-200',
            };
        case 'pending_confirmation':
            return {
                label: 'Pending Confirmation',
                className: 'bg-amber-50 text-amber-700 border-amber-200',
            };
        case 'needs_reschedule':
            return {
                label: 'Needs Reschedule',
                className: 'bg-orange-50 text-orange-700 border-orange-200',
            };
        default:
            return {
                label: status.replace(/_/g, ' '),
                className: 'bg-slate-50 text-slate-600 border-slate-200',
            };
    }
}

function getCardColorStyles(color: string): { bg: string; text: string; border: string } {
    switch (color) {
        case 'blue':
            return { bg: 'bg-blue-50', text: 'text-blue-600', border: 'border-blue-100' };
        case 'teal':
            return { bg: 'bg-teal-50', text: 'text-teal-600', border: 'border-teal-100' };
        case 'amber':
            return { bg: 'bg-amber-50', text: 'text-amber-600', border: 'border-amber-100' };
        case 'indigo':
            return { bg: 'bg-indigo-50', text: 'text-indigo-600', border: 'border-indigo-100' };
        case 'emerald':
            return { bg: 'bg-emerald-50', text: 'text-emerald-600', border: 'border-emerald-100' };
        default:
            return { bg: 'bg-slate-50', text: 'text-slate-600', border: 'border-slate-100' };
    }
}

export default function HomeIndex({ homeData }: HomePageProps) {
    const page = usePage<SharedInertiaProps>();
    const user = page.props.auth?.user;
    const tenant = page.props.tenant;
    const branch = page.props.branch;
    const effectiveAccess = page.props.effectiveAccess;
    const capabilities = page.props.capabilities ?? {};

    const greetingContext = homeData?.greetingContext;
    const summaryCards = homeData?.summaryCards ?? [];
    const upcomingAppointments = homeData?.upcomingAppointments ?? [];
    const reminders = homeData?.reminders ?? [];
    const recentActivity = homeData?.recentActivity ?? [];

    const timeGreeting = useMemo(() => {
        const hour = new Date().getHours();
        if (hour < 12) return 'Good morning';
        if (hour < 17) return 'Good afternoon';
        return 'Good evening';
    }, []);

    const userFirstName = user?.first_name || user?.name?.split(' ')[0] || 'Doctor';
    const roleLabel = formatRoleLabel(greetingContext?.role || effectiveAccess?.role || user?.role);
    const activeClinicName = greetingContext?.tenantName || tenant?.name || 'Clinic';
    const activeBranchName = greetingContext?.branchName || branch?.name || 'Main Branch';

    // Permission-filtered Quick Actions
    const role = (effectiveAccess?.role ?? tenant?.role ?? user?.role ?? 'staff').toLowerCase();
    const isAdmin = Boolean(effectiveAccess?.is_admin) || ['org_owner', 'admin', 'branch_admin'].includes(role);
    const serverModules = effectiveAccess?.modules;

    const canCalendar = serverModules?.calendar ?? (capabilities['appointments.view'] ?? true);
    const canPatients = serverModules?.patients ?? (capabilities['patients.view'] ?? true);
    const canFollowUps = serverModules
        ? serverModules.follow_up
        : Boolean(capabilities['appointments.view'] || capabilities['reminders.manage'] || capabilities['reminders.view']);
    const canBilling = (serverModules ? serverModules.billing : true) &&
        Boolean(capabilities['billing.view'] || capabilities['billing.process_payment'] || effectiveAccess?.actions?.billing_view);
    const canPackages = (serverModules ? serverModules.packages : true) &&
        Boolean(capabilities['billing.view'] || effectiveAccess?.actions?.packages_view);
    const canReports = Boolean(isAdmin || capabilities['reports.view']);

    const quickActions = [
        {
            id: 'workspace',
            label: greetingContext?.workspaceLabel || 'Workspace',
            href: greetingContext?.workspaceRoute || '/app/calendar',
            icon: 'bi-grid',
            color: 'teal',
            enabled: true,
        },
        {
            id: 'calendar',
            label: 'Appointments Calendar',
            href: '/app/calendar',
            icon: 'bi-calendar2-week',
            color: 'blue',
            enabled: canCalendar,
        },
        {
            id: 'patients',
            label: 'Patient Directory',
            href: '/app/patients',
            icon: 'bi-person-vcard',
            color: 'indigo',
            enabled: canPatients,
        },
        {
            id: 'follow-ups',
            label: 'Follow-Up Center',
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
            label: 'Clinic Packages',
            href: '/app/billing/packages',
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
    ].filter((action) => action.enabled);

    return (
        <AppShellLayout activeSection={'home' as any} title="Home">
            <Head title="Home — DENTRA V2" />

            <PageTransition>
                <div data-testid="mobile-home-page" className="space-y-6 pb-12">
                    {/* Header Hero Card: Compact Navy #122a50 + Teal #0d9488 accent */}
                    <section
                        aria-label="Clinic Overview Hero"
                        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#122a50] via-[#102444] to-[#0d1a33] p-4 sm:p-5 text-white shadow-md border border-[#1e3b6a]"
                    >
                        {/* Decorative subtle background glow */}
                        <div
                            className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-teal-500/15 blur-3xl"
                            aria-hidden="true"
                        />
                        <div
                            className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-blue-500/10 blur-3xl"
                            aria-hidden="true"
                        />

                        <div className="relative z-10 flex flex-col gap-3.5 sm:gap-4">
                            {/* Context Row: Date, Role Pill, and Active Clinic/Branch Chip */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                                    {greetingContext?.dateLabel || new Date().toLocaleDateString('en-US', {
                                        weekday: 'long',
                                        month: 'long',
                                        day: 'numeric',
                                        year: 'numeric',
                                    })}
                                </span>

                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 backdrop-blur-xs border border-white/15 text-[11px] font-semibold text-slate-200">
                                        <i className="bi bi-shield-check text-teal-400 text-[10px]" aria-hidden="true" />
                                        {roleLabel}
                                    </span>
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-500/15 border border-teal-400/25 text-[11px] font-semibold text-teal-200">
                                        <i className="bi bi-building text-[10px]" aria-hidden="true" />
                                        {activeClinicName} • {activeBranchName}
                                    </span>
                                </div>
                            </div>

                            {/* Greeting & Primary CTA Row */}
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-0.5">
                                <div>
                                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                                        {timeGreeting}, {userFirstName}
                                    </h1>
                                    <p className="text-xs text-slate-300 mt-0.5">
                                        Clinical command center for daily operations and patient care.
                                    </p>
                                </div>

                                {greetingContext?.workspaceRoute && (
                                    <TapScale className="w-full sm:w-auto shrink-0">
                                        <Link
                                            href={greetingContext.workspaceRoute}
                                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors min-h-[44px] w-full sm:w-auto text-center"
                                        >
                                            <i className="bi bi-arrow-right-circle text-base" aria-hidden="true" />
                                            <span>Open {greetingContext.workspaceLabel || 'Workspace'}</span>
                                        </Link>
                                    </TapScale>
                                )}
                            </div>
                        </div>
                    </section>

                    {/* Actionable Reminders Section (Only rendered when reminders exist) */}
                    {reminders.length > 0 && (
                        <section aria-labelledby="home-reminders-title" data-testid="home-reminders" className="space-y-2.5">
                            <div className="flex items-center justify-between px-1">
                                <h2 id="home-reminders-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                    Actionable Reminders
                                </h2>
                                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                    {reminders.length} Active
                                </span>
                            </div>

                            <div className="grid grid-cols-1 gap-2.5">
                                {reminders.map((reminder) => {
                                    const severityStyles =
                                        reminder.severity === 'urgent'
                                            ? 'bg-rose-50/90 border-rose-200/90 text-rose-900'
                                            : reminder.severity === 'warning'
                                              ? 'bg-amber-50/90 border-amber-200/90 text-amber-900'
                                              : 'bg-sky-50/90 border-sky-200/90 text-sky-900';

                                    const iconClass =
                                        reminder.severity === 'urgent'
                                            ? 'bi-exclamation-octagon-fill text-rose-600'
                                            : reminder.severity === 'warning'
                                              ? 'bi-exclamation-triangle-fill text-amber-600'
                                              : 'bi-info-circle-fill text-sky-600';

                                    return (
                                        <div
                                            key={reminder.id}
                                            data-testid={`home-reminder-${reminder.id}`}
                                            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border ${severityStyles} shadow-xs transition-colors`}
                                        >
                                            <div className="flex items-start gap-3">
                                                <i className={`bi ${iconClass} text-lg leading-none shrink-0 mt-0.5`} aria-hidden="true" />
                                                <div>
                                                    <h3 className="text-sm font-bold leading-snug">{reminder.title}</h3>
                                                    <p className="text-xs text-slate-600 mt-0.5">{reminder.description}</p>
                                                </div>
                                            </div>

                                            <TapScale className="shrink-0 self-end sm:self-center">
                                                <Link
                                                    href={reminder.actionRoute}
                                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200/80 text-xs font-bold text-slate-800 hover:text-[#0d9488] hover:border-teal-300 shadow-xs transition-colors min-h-[44px]"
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

                    {/* Daily Overview KPI Grid: 2×2 on mobile, 4-col on desktop */}
                    <section aria-labelledby="home-summary-title" className="space-y-2.5">
                        <div className="flex items-center justify-between px-1">
                            <h2 id="home-summary-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Daily Overview
                            </h2>
                            <span className="text-[11px] text-slate-400 font-medium">Real-time counts</span>
                        </div>

                        <div data-testid="home-summary-grid" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                            {summaryCards.length === 0 ? (
                                <div className="col-span-2 lg:col-span-4 p-6 rounded-2xl border border-slate-200 bg-white text-center text-slate-500 text-xs">
                                    No operational metrics available for this view.
                                </div>
                            ) : (
                                summaryCards.map((card) => {
                                    const colorStyle = getCardColorStyles(card.color);
                                    const displayValue =
                                        card.formattedValue !== undefined ? card.formattedValue : card.value;

                                    return (
                                        <TapScale key={card.id} className="h-full">
                                            <Link
                                                href={card.route}
                                                data-testid={`home-kpi-${card.id}`}
                                                className="flex flex-col justify-between p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 hover:border-teal-400 shadow-xs hover:shadow-sm transition-all h-full min-h-[76px] no-underline group select-none"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div
                                                        className={`w-9 h-9 rounded-xl ${colorStyle.bg} ${colorStyle.text} border ${colorStyle.border} flex items-center justify-center shrink-0`}
                                                    >
                                                        <i className={`bi ${card.icon} text-base`} aria-hidden="true" />
                                                    </div>
                                                    <i
                                                        className="bi bi-arrow-up-right text-xs text-slate-300 group-hover:text-teal-600 transition-colors"
                                                        aria-hidden="true"
                                                    />
                                                </div>

                                                <div className="mt-3">
                                                    <span className="tabular-nums font-bold text-xl sm:text-2xl text-slate-900 tracking-tight leading-none">
                                                        {displayValue}
                                                    </span>
                                                    <p className="text-xs font-medium text-slate-500 mt-1 line-clamp-1 group-hover:text-slate-800 transition-colors">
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

                    {/* Quick Actions Grid: Permission-Filtered touch tiles (>= 44px) */}
                    <section aria-labelledby="home-quick-actions-title" className="space-y-2.5">
                        <div className="flex items-center justify-between px-1">
                            <h2 id="home-quick-actions-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Quick Actions
                            </h2>
                            <span className="text-[11px] text-slate-400 font-medium">Authorized modules</span>
                        </div>

                        <div data-testid="home-quick-actions" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
                            {quickActions.map((action) => (
                                <TapScale key={action.id} className="h-full">
                                    <Link
                                        href={action.href}
                                        data-testid={`home-quick-action-${action.id}`}
                                        className="flex items-center gap-3 p-3 rounded-xl bg-white border border-slate-200 hover:border-teal-400 hover:bg-teal-50/20 active:bg-slate-50 transition-all min-h-[48px] h-full no-underline text-slate-800 group"
                                    >
                                        <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#0d9488] group-hover:bg-teal-100 flex items-center justify-center shrink-0 transition-colors">
                                            <i className={`bi ${action.icon} text-base`} aria-hidden="true" />
                                        </div>
                                        <span className="text-xs font-semibold text-slate-800 group-hover:text-[#0d9488] truncate flex-1 transition-colors">
                                            {action.label}
                                        </span>
                                        <i className="bi bi-chevron-right text-[10px] text-slate-300 group-hover:text-teal-600 shrink-0 transition-colors" aria-hidden="true" />
                                    </Link>
                                </TapScale>
                            ))}
                        </div>
                    </section>

                    {/* Upcoming Appointments Section */}
                    <section aria-labelledby="home-upcoming-appointments-title" className="space-y-2.5">
                        <div className="flex items-center justify-between px-1">
                            <h2 id="home-upcoming-appointments-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Upcoming Appointments
                            </h2>
                            {canCalendar && (
                                <Link
                                    href="/app/calendar"
                                    className="text-xs font-semibold text-[#0d9488] hover:text-[#0f766e] inline-flex items-center gap-1"
                                >
                                    <span>View Calendar</span>
                                    <i className="bi bi-arrow-right text-[10px]" aria-hidden="true" />
                                </Link>
                            )}
                        </div>

                        <div data-testid="home-upcoming-appointments" className="space-y-2.5">
                            {upcomingAppointments.length === 0 ? (
                                <div className="p-8 rounded-2xl border border-slate-200 bg-white text-center flex flex-col items-center justify-center gap-2">
                                    <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-100 text-slate-400 flex items-center justify-center text-xl">
                                        <i className="bi bi-calendar-x" aria-hidden="true" />
                                    </div>
                                    <h3 className="text-sm font-bold text-slate-800">No upcoming appointments today</h3>
                                    <p className="text-xs text-slate-500 max-w-sm">
                                        Your schedule is clear or no further visits are scheduled for today.
                                    </p>
                                    {canCalendar && (
                                        <TapScale className="mt-2">
                                            <Link
                                                href="/app/calendar"
                                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-[#0d9488] hover:bg-teal-100 transition-colors min-h-[44px]"
                                            >
                                                <span>Open Calendar</span>
                                                <i className="bi bi-arrow-right" aria-hidden="true" />
                                            </Link>
                                        </TapScale>
                                    )}
                                </div>
                            ) : (
                                upcomingAppointments.map((appt) => {
                                    const statusBadge = formatAppointmentStatus(appt.status);

                                    return (
                                        <div
                                            key={appt.id}
                                            data-testid={`home-appointment-${appt.id}`}
                                            className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 hover:border-teal-400/80 shadow-xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                        >
                                            <div className="flex items-start sm:items-center gap-3">
                                                <div className="px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200/80 text-xs font-bold font-mono text-slate-700 shrink-0 text-center min-w-[70px]">
                                                    {appt.time_label}
                                                </div>

                                                <div className="space-y-0.5 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <Link
                                                            href={
                                                                canPatients
                                                                    ? `/app/patients?patient_id=${appt.patient_id}`
                                                                    : '/app/calendar'
                                                            }
                                                            className="text-sm font-bold text-slate-900 hover:text-[#0d9488] transition-colors truncate"
                                                        >
                                                            {appt.patient_name}
                                                        </Link>
                                                        <span
                                                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadge.className}`}
                                                        >
                                                            {statusBadge.label}
                                                        </span>
                                                    </div>

                                                    <p className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                                                        <i className="bi bi-person-badge text-slate-400 text-[11px]" aria-hidden="true" />
                                                        <span>{appt.dentist_name}</span>
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                                <TapScale>
                                                    <Link
                                                        href={
                                                            canPatients
                                                                ? `/app/patients?patient_id=${appt.patient_id}`
                                                                : '/app/calendar'
                                                        }
                                                        className="inline-flex items-center justify-center px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors min-h-[44px]"
                                                    >
                                                        Patient Record
                                                    </Link>
                                                </TapScale>
                                                {canCalendar && (
                                                    <TapScale>
                                                        <Link
                                                            href="/app/calendar"
                                                            className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-xs font-bold text-[#0d9488] transition-colors min-h-[44px]"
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
                    <section aria-labelledby="home-activity-title" className="space-y-2.5">
                        <div className="flex items-center justify-between px-1">
                            <h2 id="home-activity-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Recent Activity
                            </h2>
                            <span className="text-[11px] text-slate-400 font-medium">Audit & Queue Trail</span>
                        </div>

                        {recentActivity.length === 0 ? (
                            <div className="p-6 rounded-2xl border border-slate-200 bg-white text-center text-slate-400 text-xs">
                                No recent activity recorded for today.
                            </div>
                        ) : (
                            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
                                {recentActivity.map((activity) => {
                                    const dotColor =
                                        activity.statusBadge === 'success'
                                            ? 'bg-emerald-500'
                                            : activity.statusBadge === 'warning'
                                              ? 'bg-amber-500'
                                              : activity.statusBadge === 'primary'
                                                ? 'bg-teal-500'
                                                : 'bg-slate-400';

                                    return (
                                        <div key={activity.id} className="flex items-center justify-between gap-3 p-3.5 sm:p-4">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <span className={`w-2 h-2 rounded-full ${dotColor} shrink-0`} aria-hidden="true" />
                                                <div className="min-w-0">
                                                    <h3 className="text-xs font-bold text-slate-800 truncate">{activity.label}</h3>
                                                    <p className="text-[11px] text-slate-500 truncate">{activity.detail}</p>
                                                </div>
                                            </div>

                                            <span className="text-[11px] font-mono text-slate-400 shrink-0">
                                                {activity.time}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </div>
            </PageTransition>
        </AppShellLayout>
    );
}
