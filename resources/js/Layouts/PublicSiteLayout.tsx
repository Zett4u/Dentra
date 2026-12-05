import React, { useEffect, useRef, useState } from 'react';
import { Link } from '@inertiajs/react';
import DentraLogo from '@/Components/ui/DentraLogo';

export type PublicSiteVariant = 'gateway' | 'compact' | 'patient-portal';

export interface PublicSiteLayoutProps {
    children: React.ReactNode;
    variant?: PublicSiteVariant;
    portalClinicName?: string;
    portalClinicLogoUrl?: string | null;
    portalSubtitle?: string;
    onSignInClick?: () => void;
}

function getClinicInitials(name: string): string {
    const words = name
        .trim()
        .split(/\s+/)
        .filter((w) => /[a-zA-Z0-9]/.test(w));
    if (words.length === 0) return 'CL';
    if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
    return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}

const GATEWAY_NAV_LINKS = [
    { label: 'Capabilities', href: '#capabilities', external: false },
    { label: 'Interface', href: '#interface', external: false },
    { label: 'Workflow', href: '#workflow', external: false },
    { label: 'Security', href: '#security', external: false },
    { label: 'FAQ', href: '#faq', external: false },
    { label: 'Inquire', href: '#inquire', external: false },
    { label: 'Workforce Sign-In', href: '#sign-in', external: false },
    { label: 'System Health', href: '/health', external: true },
] as const;

export function DentraMonogram({ size = 'md' }: { size?: 'sm' | 'md' }) {
    const dim = size === 'sm' ? 'h-9 w-9' : 'h-10 w-10';
    return (
        <span
            className={`${dim} relative inline-flex shrink-0 items-center justify-center rounded-xl bg-[#08090D] border border-cyan-500/30 shadow-[0_0_15px_rgba(0,192,240,0.25)] p-1.5`}
            aria-hidden="true"
        >
            <img
                src="/images/dentra-logo.png"
                alt="DENTRA Logo"
                className="h-full w-full object-contain"
            />
        </span>
    );
}

export default function PublicSiteLayout({
    children,
    variant = 'gateway',
    portalClinicName,
    portalClinicLogoUrl,
    portalSubtitle,
    onSignInClick,
}: PublicSiteLayoutProps) {
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [failedPortalLogoUrl, setFailedPortalLogoUrl] = useState<string | null>(null);
    const menuButtonRef = useRef<HTMLButtonElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        if (!mobileMenuOpen) {
            return;
        }

        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        const focusTimer = window.setTimeout(() => {
            closeButtonRef.current?.focus();
        }, 10);

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setMobileMenuOpen(false);
                window.setTimeout(() => {
                    menuButtonRef.current?.focus();
                }, 0);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = prevOverflow;
        };
    }, [mobileMenuOpen]);

    const closeDrawer = () => {
        setMobileMenuOpen(false);
    };

    const isPatientPortal = variant === 'patient-portal';
    const currentYear = new Date().getFullYear();
    const sanitizedPortalClinicName = (portalClinicName || 'Dentra Manila Dental Center')
        .replace(/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/gi, '')
        .trim() || 'Dentra Manila Dental Center';
    const trimmedSubtitle = portalSubtitle?.trim() || '';
    const cleanPortalSubtitle =
        trimmedSubtitle && trimmedSubtitle.toLowerCase() !== sanitizedPortalClinicName.toLowerCase()
            ? trimmedSubtitle
            : 'Patient Appointment Portal';
    const showPortalLogoImg = Boolean(portalClinicLogoUrl && failedPortalLogoUrl !== portalClinicLogoUrl);
    const portalClinicInitials = getClinicInitials(sanitizedPortalClinicName);

    return (
        <div
            className={`min-h-screen flex flex-col font-sans antialiased ${
                isPatientPortal
                    ? 'bg-[#F8F7F4] text-slate-800 selection:bg-[#0d9488]/20 selection:text-[#122a50]'
                    : 'bg-[#08090D] text-[#FAF9F5] selection:bg-cyan-500/30 selection:text-white'
            }`}
        >
            {/* Keyboard Skip Link */}
            <a
                href="#main-content"
                className={`sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[1200] focus:rounded-xl focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:shadow-lg focus:outline-none focus:ring-2 ${
                    isPatientPortal
                        ? 'focus:bg-[#122a50] focus:text-white focus:ring-[#0d9488]'
                        : 'focus:bg-cyan-500 focus:text-slate-950 focus:ring-cyan-300'
                }`}
            >
                Skip to main content
            </a>

            {/* Ambient Background Glows (Gateway & Compact dark surfaces only) */}
            {!isPatientPortal && (
                <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
                    <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-gradient-to-b from-cyan-600/15 via-teal-700/8 to-transparent rounded-full blur-[100px] opacity-70" />
                    <div className="absolute top-[40%] -left-32 w-[500px] h-[500px] bg-cyan-700/8 rounded-full blur-[120px]" />
                    <div className="absolute top-[70%] -right-32 w-[600px] h-[600px] bg-blue-900/10 rounded-full blur-[140px]" />
                </div>
            )}

            {/* Header: Floating Frosted Pill Header for Gateway, Crisp Header for Compact/Portal */}
            {variant === 'gateway' ? (
                <header className="fixed top-3 sm:top-5 inset-x-0 z-40 px-3 sm:px-6 pointer-events-none">
                    <div className="mx-auto max-w-6xl rounded-full bg-[#08090D]/85 backdrop-blur-xl border border-white/[0.12] shadow-[0_8px_32px_rgba(0,0,0,0.6)] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 pointer-events-auto transition-all">
                        {/* Brand Logo */}
                        <Link
                            href="/login"
                            className="group flex items-center gap-2.5 rounded-full py-0.5 pr-2 no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                            aria-label="DENTRA Dental Platform Home"
                        >
                            <DentraLogo size="sm" showWordmark={true} subtitle="DENTAL PLATFORM" tone="on-dark" glow={true} />
                        </Link>

                        {/* Center Desktop Navigation */}
                        <nav aria-label="Primary" className="hidden lg:flex items-center gap-1">
                            {GATEWAY_NAV_LINKS.map((item) => (
                                <a
                                    key={item.href}
                                    href={item.href}
                                    className="inline-flex min-h-[36px] items-center rounded-full px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                                >
                                    {item.label}
                                </a>
                            ))}
                        </nav>

                        {/* Right CTAs */}
                        <div className="flex items-center gap-2">
                            <a
                                href="#sign-in"
                                onClick={() => {
                                    if (onSignInClick) {
                                        onSignInClick();
                                    }
                                }}
                                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-cyan-500 to-teal-400 hover:from-cyan-400 hover:to-teal-300 text-slate-950 font-bold px-4 py-1.5 text-xs shadow-lg shadow-cyan-500/20 transition-all transform hover:scale-[1.02] active:scale-[0.98] no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                            >
                                <i className="bi bi-shield-lock-fill text-xs" aria-hidden="true" />
                                <span>Sign In</span>
                            </a>

                            {/* Mobile Hamburger Trigger */}
                            <button
                                ref={menuButtonRef}
                                type="button"
                                onClick={() => setMobileMenuOpen((prev) => !prev)}
                                aria-expanded={mobileMenuOpen}
                                aria-controls="public-mobile-drawer"
                                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                                className="lg:hidden inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                            >
                                <i
                                    className={`bi ${mobileMenuOpen ? 'bi-x-lg' : 'bi-list'} text-lg`}
                                    aria-hidden="true"
                                />
                            </button>
                        </div>
                    </div>
                </header>
            ) : (
                <header
                    className={`sticky top-0 z-40 backdrop-blur-md border-b ${
                        isPatientPortal
                            ? 'border-slate-200/90 bg-white/95 shadow-2xs'
                            : 'border-white/[0.08] bg-[#08090D]/90'
                    }`}
                >
                    <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 lg:px-8">
                        {isPatientPortal ? (
                            <div className="flex min-w-0 items-center gap-3">
                                {showPortalLogoImg ? (
                                    <img
                                        src={portalClinicLogoUrl!}
                                        alt={sanitizedPortalClinicName}
                                        onError={() => setFailedPortalLogoUrl(portalClinicLogoUrl || null)}
                                        className="h-10 w-10 shrink-0 rounded-xl object-contain bg-white border border-slate-200/90 p-0.5 shadow-2xs"
                                    />
                                ) : (
                                    <span
                                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/90 text-[#0f766e] text-xs font-extrabold tracking-tight shadow-2xs"
                                        aria-hidden="true"
                                    >
                                        {portalClinicInitials}
                                    </span>
                                )}
                                <div className="min-w-0">
                                    <div className="truncate text-sm sm:text-base font-extrabold tracking-tight text-slate-900">
                                        {sanitizedPortalClinicName}
                                    </div>
                                    <div className="truncate text-[11px] font-semibold text-[#0f766e]">
                                        {cleanPortalSubtitle}
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <Link
                                href="/login"
                                className="group flex min-w-0 sm:shrink-0 items-center gap-2.5 sm:gap-3 rounded-xl py-1 pr-1 sm:pr-2 no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                            >
                                <DentraLogo size="sm" showWordmark={true} tone="on-dark" glow={true} />
                            </Link>
                        )}

                        <div className="flex items-center gap-2 shrink-0">
                            {variant === 'compact' && (
                                <Link
                                    href="/login"
                                    className="inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] px-4 py-1.5 text-xs font-semibold text-zinc-200 hover:text-white transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                                >
                                    <i className="bi bi-arrow-left" aria-hidden="true" />
                                    <span>Workforce Sign In</span>
                                </Link>
                            )}

                            {isPatientPortal && (
                                <div className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#0d9488]/25 bg-[#0d9488]/10 px-3 py-1.5 text-xs font-bold text-[#0f766e]">
                                    <i className="bi bi-patch-check-fill text-[#0d9488]" aria-hidden="true" />
                                    <span className="hidden sm:inline">Verified Patient Portal</span>
                                    <span className="sm:hidden">Verified</span>
                                </div>
                            )}
                        </div>
                    </div>
                </header>
            )}

            {/* Mobile Navigation Drawer */}
            {variant === 'gateway' && mobileMenuOpen && (
                <div className="fixed inset-0 z-50 lg:hidden">
                    <div
                        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
                        onClick={closeDrawer}
                        aria-hidden="true"
                    />
                    <div
                        id="public-mobile-drawer"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Site navigation"
                        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xs flex-col bg-[#0B0C10] shadow-2xl border-l border-white/[0.12] animate-slide-left text-zinc-200"
                    >
                        <div className="flex h-16 items-center justify-between border-b border-white/[0.08] px-4">
                            <DentraLogo size="xs" showWordmark={true} tone="on-dark" glow={true} />
                            <button
                                ref={closeButtonRef}
                                type="button"
                                onClick={closeDrawer}
                                aria-label="Close navigation menu"
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-400 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                            >
                                <i className="bi bi-x-lg text-lg" aria-hidden="true" />
                            </button>
                        </div>

                        <nav aria-label="Mobile navigation" className="flex-1 space-y-1 overflow-y-auto px-4 py-5">
                            {GATEWAY_NAV_LINKS.map((item) => (
                                <a
                                    key={item.href}
                                    href={item.href}
                                    onClick={closeDrawer}
                                    className="flex min-h-[44px] items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-cyan-400 transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                                >
                                    <span>{item.label}</span>
                                    <i
                                        className={`bi ${item.external ? 'bi-activity' : 'bi-chevron-right'} text-xs text-zinc-500`}
                                        aria-hidden="true"
                                    />
                                </a>
                            ))}
                        </nav>

                        <div className="border-t border-white/[0.08] p-4 space-y-3 bg-white/[0.02]">
                            <a
                                href="#sign-in"
                                onClick={() => {
                                    closeDrawer();
                                    if (onSignInClick) {
                                        onSignInClick();
                                    }
                                }}
                                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-cyan-500 to-teal-400 hover:from-cyan-400 hover:to-teal-300 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-md no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                            >
                                <i className="bi bi-shield-lock-fill text-xs" aria-hidden="true" />
                                <span>Sign In to Clinic OS</span>
                            </a>
                            <p className="text-[11px] text-center text-zinc-500">
                                Protected by OIDC PKCE S256 &amp; Ed25519
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Main Landmark */}
            <main id="main-content" tabIndex={-1} className="relative z-10 flex-1 focus:outline-none">
                {children}
            </main>

            {/* Footer */}
            {isPatientPortal ? (
                <footer className="relative z-10 border-t border-slate-200/90 bg-white px-4 sm:px-6 py-4 text-xs text-slate-500">
                    <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2.5 sm:flex-row">
                        <div className="text-center sm:text-left">
                            &copy; {currentYear} <span className="font-semibold text-slate-800">{sanitizedPortalClinicName}</span>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">&bull;</span>
                            <span>Confidential Patient Portal</span>
                        </div>
                        <Link
                            href="/login"
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/90 px-3 py-1 text-[11px] font-medium text-slate-600 hover:border-teal-200 hover:bg-teal-50/70 hover:text-slate-800 transition-colors no-underline"
                        >
                            <span>Powered by</span>
                            <img src="/images/dentra-logo.png" alt="DENTRA" className="h-3.5 w-3.5 object-contain" />
                            <span className="font-bold tracking-wide text-[#0f766e]">DENTRA</span>
                        </Link>
                    </div>
                </footer>
            ) : (
                <footer className="relative z-10 border-t border-white/[0.08] bg-[#050608] text-zinc-400">
                    <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
                        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
                            {/* Brand Column */}
                            <div className="md:col-span-5 space-y-4">
                                <DentraLogo size="md" showWordmark={true} subtitle="DENTAL PLATFORM" tone="on-dark" glow={true} />
                                <p className="text-xs sm:text-sm leading-relaxed text-zinc-400 max-w-md pt-1">
                                    Unified chairside charting, real-time doctor queue triage, 32-tooth odontograms,
                                    FullCalendar SSE scheduling, and multi-tender POS invoicing in a strictly tenant-isolated
                                    clinical architecture.
                                </p>
                                <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-zinc-400">
                                    <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" aria-hidden="true" />
                                    <span>System Operational &bull; 24ms telemetry</span>
                                </div>
                            </div>

                            {/* Navigation Column */}
                            <div className="md:col-span-3 space-y-3">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                                    Platform Navigation
                                </h2>
                                <ul className="space-y-2 text-sm">
                                    <li>
                                        <a
                                            href="/login#capabilities"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Platform Capabilities
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#interface"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Interface Showcase
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#workflow"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Clinical Role Workflow
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#security"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Security &amp; Sovereignty
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#faq"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Practice FAQ
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#inquire"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Clinic Walkthrough &amp; Inquiry
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#sign-in"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            Workforce Sign-In
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/health"
                                            className="text-zinc-400 hover:text-white transition-colors no-underline"
                                        >
                                            System Readiness Probe
                                        </a>
                                    </li>
                                </ul>
                            </div>

                            {/* Security Column */}
                            <div className="md:col-span-4 space-y-3">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                                    Security Architecture
                                </h2>
                                <ul className="space-y-2.5 text-xs sm:text-sm text-zinc-400">
                                    <li className="flex items-start gap-2.5">
                                        <i className="bi bi-shield-check text-cyan-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>OIDC PKCE S256 identity federation via Xoftware X</span>
                                    </li>
                                    <li className="flex items-start gap-2.5">
                                        <i className="bi bi-key-fill text-cyan-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Ed25519 signed service-to-service handshakes</span>
                                    </li>
                                    <li className="flex items-start gap-2.5">
                                        <i className="bi bi-building-lock text-cyan-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Database-scoped tenant &amp; branch PHI isolation</span>
                                    </li>
                                    <li className="flex items-start gap-2.5">
                                        <i className="bi bi-display text-cyan-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Zero-PHI unauthenticated waiting-room display feeds</span>
                                    </li>
                                </ul>
                            </div>
                        </div>

                        <div className="mt-12 border-t border-white/[0.08] pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
                            <div>
                                &copy; {currentYear} DENTRA V2 Clinical Platform &bull; Connected to Xoftware X SaaS Infrastructure
                            </div>
                            <div className="flex items-center gap-2 text-zinc-400">
                                <span className="h-2 w-2 rounded-full bg-cyan-400" aria-hidden="true" />
                                <span>Tenant-Isolated Clinical Operations</span>
                            </div>
                        </div>
                    </div>
                </footer>
            )}
        </div>
    );
}
