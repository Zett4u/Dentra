import React, { useState } from 'react';
import { Link } from '@inertiajs/react';
import type {
    AuthenticatedUser,
    BranchSharedContext,
    NavigationModel,
    TenantSharedContext,
} from '@/types/inertia';
import { AlertBanner } from './StateFeedback';

export interface AppShellLayoutProps {
    user: AuthenticatedUser | null;
    tenant: TenantSharedContext | null;
    branch: BranchSharedContext | null;
    navigation: NavigationModel | null;
    activeSection: 'foundation' | 'patients';
    children: React.ReactNode;
}

export const AppShellLayout: React.FC<AppShellLayoutProps> = ({
    user,
    tenant,
    branch,
    navigation,
    activeSection,
    children,
}) => {
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

    const navItems = navigation?.items ?? [];
    const banner = navigation?.banner ?? null;
    const isReadOnly = navigation?.is_read_only ?? false;

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
            <a
                href="#main-clinical-workspace"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-teal-800 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
            >
                Skip to main clinical workspace
            </a>

            {/* Top Enterprise Context & Tenancy Bar */}
            <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-900 text-white">
                <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setMobileSidebarOpen((prev) => !prev)}
                            aria-expanded={mobileSidebarOpen}
                            aria-controls="clinic-sidebar-nav"
                            aria-label="Toggle navigation menu"
                            className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 lg:hidden"
                        >
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                            </svg>
                        </button>
                        <div className="flex items-center gap-2.5">
                            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-sm font-bold tracking-tight text-white">
                                DV2
                            </span>
                            <div>
                                <p className="text-sm font-bold tracking-tight text-white">
                                    DENTRA V2
                                </p>
                                <p className="text-[11px] text-slate-300">
                                    Clinical Practice Platform
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Server-Authoritative Tenant, Branch, and Role Context */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {tenant && (
                            <span
                                data-testid="tenant-context-badge"
                                className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 font-medium text-slate-100 border border-slate-700"
                            >
                                <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                                <span>Tenant: {tenant.name}</span>
                            </span>
                        )}
                        {branch ? (
                            <span
                                data-testid="branch-context-badge"
                                className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-teal-950/90 px-2.5 py-1 font-medium text-teal-200 border border-teal-800"
                            >
                                <span>Branch: {branch.name}</span>
                                {branch.is_org_admin_bypass && (
                                    <span className="rounded bg-teal-800 px-1.5 py-0.5 text-[10px] uppercase">
                                        Org Bypass
                                    </span>
                                )}
                            </span>
                        ) : (
                            <span className="hidden sm:inline-flex items-center rounded-md bg-amber-950 px-2.5 py-1 font-medium text-amber-200 border border-amber-800">
                                Tenant-Wide Scope
                            </span>
                        )}
                        {tenant && (
                            <span
                                data-testid="role-context-badge"
                                className="inline-flex items-center rounded-md bg-slate-800 px-2.5 py-1 font-mono text-[11px] uppercase text-teal-300 border border-slate-700"
                            >
                                Role: {tenant.role}
                            </span>
                        )}
                        {user && (
                            <span className="hidden md:inline-flex items-center text-slate-300 pl-1">
                                {user.name}
                            </span>
                        )}
                    </div>
                </div>
            </header>

            <div className="mx-auto flex w-full max-w-7xl flex-1">
                {/* Sidebar Navigation */}
                <aside
                    id="clinic-sidebar-nav"
                    aria-label="Clinic Workspace Navigation"
                    className={[
                        'w-64 shrink-0 border-r border-slate-200 bg-white lg:block',
                        mobileSidebarOpen ? 'block fixed inset-y-14 left-0 z-40 shadow-xl' : 'hidden',
                    ].join(' ')}
                >
                    <div className="flex h-full flex-col justify-between p-4">
                        <div className="space-y-6">
                            {/* S1-05 Implementation Switcher */}
                            <div>
                                <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                    S1-05 Active Views
                                </p>
                                <nav className="mt-2 space-y-1" aria-label="S1-05 Active Views">
                                    <Link
                                        href="/app/foundation"
                                        aria-current={activeSection === 'foundation' ? 'page' : undefined}
                                        className={[
                                            'flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none',
                                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600',
                                            activeSection === 'foundation'
                                                ? 'bg-teal-50 text-teal-800 font-semibold'
                                                : 'text-slate-700 hover:bg-slate-100',
                                        ].join(' ')}
                                    >
                                        <span>Frontend Foundation PoC</span>
                                        <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                            S1-05
                                        </span>
                                    </Link>
                                    <Link
                                        href="/app/patients-shell"
                                        aria-current={activeSection === 'patients' ? 'page' : undefined}
                                        className={[
                                            'flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none',
                                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600',
                                            activeSection === 'patients'
                                                ? 'bg-teal-50 text-teal-800 font-semibold'
                                                : 'text-slate-700 hover:bg-slate-100',
                                        ].join(' ')}
                                    >
                                        <span>Patient Registry Shell</span>
                                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                            S1-06 Shell
                                        </span>
                                    </Link>
                                </nav>
                            </div>

                            {/* Server-Resolved Capability Navigation Matrix */}
                            <div>
                                <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                    Server Capability Menu
                                </p>
                                <ul className="mt-2 space-y-1">
                                    {navItems.map((item) => (
                                        <li key={item.id}>
                                            <div
                                                className={[
                                                    'flex items-center justify-between rounded-lg px-3 py-2 text-xs',
                                                    item.enabled
                                                        ? 'text-slate-700 bg-slate-50/70'
                                                        : 'text-slate-400 bg-slate-50 opacity-60',
                                                ].join(' ')}
                                            >
                                                <span className="font-medium">{item.label}</span>
                                                {item.badge ? (
                                                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                                        {item.badge}
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] text-emerald-700 font-mono">
                                                        Allowed
                                                    </span>
                                                )}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
                            <p className="font-semibold text-slate-800">Security Posture</p>
                            <p>Session: HttpOnly Cookie</p>
                            <p>Browser Token Storage: None</p>
                            {isReadOnly && (
                                <p className="font-semibold text-rose-700">
                                    Subscription Mode: Read-Only
                                </p>
                            )}
                        </div>
                    </div>
                </aside>

                {/* Main Workspace Content */}
                <div className="flex-1 min-w-0 flex flex-col">
                    {banner && (
                        <div className="px-4 pt-4 sm:px-6 lg:px-8">
                            <AlertBanner
                                tone={banner.type}
                                title={`Subscription Status: ${navigation?.subscription_state ?? 'Notice'}`}
                            >
                                {banner.message}
                            </AlertBanner>
                        </div>
                    )}
                    <main id="main-clinical-workspace" className="flex-1">
                        {children}
                    </main>
                </div>
            </div>
        </div>
    );
};

