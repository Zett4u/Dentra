import React, { useEffect, useRef, useState } from 'react';
import { Link } from '@inertiajs/react';

export type PublicSiteVariant = 'gateway' | 'compact' | 'patient-portal';

export interface PublicSiteLayoutProps {
    children: React.ReactNode;
    variant?: PublicSiteVariant;
    portalClinicName?: string;
    portalSubtitle?: string;
}

const GATEWAY_NAV_LINKS = [
    { label: 'Capabilities', href: '#capabilities', external: false },
    { label: 'Workflow', href: '#workflow', external: false },
    { label: 'Security', href: '#security', external: false },
    { label: 'Workforce Sign-In', href: '#sign-in', external: false },
    { label: 'System Health', href: '/health', external: true },
] as const;

export function DentraMonogram({ size = 'md' }: { size?: 'sm' | 'md' }) {
    const dim = size === 'sm' ? 'h-9 w-9 rounded-xl' : 'h-10 w-10 rounded-xl';
    return (
        <span
            className={`${dim} relative inline-flex shrink-0 items-center justify-center bg-[#122a50] text-white shadow-sm ring-1 ring-[#1a365d]`}
            aria-hidden="true"
        >
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none">
                <path
                    d="M6.5 5.5h5.2c3.7 0 6.3 2.5 6.3 6.5s-2.6 6.5-6.3 6.5H6.5V5.5Z"
                    stroke="#ffffff"
                    strokeWidth="2.1"
                    strokeLinejoin="round"
                />
                <path d="M10.5 9.2v5.6M7.7 12h5.6" stroke="#2dd4bf" strokeWidth="2.1" strokeLinecap="round" />
            </svg>
            <span className="absolute -bottom-0.5 inset-x-1.5 h-0.5 rounded-full bg-[#c5a059]" />
        </span>
    );
}

export default function PublicSiteLayout({
    children,
    variant = 'gateway',
    portalClinicName,
    portalSubtitle,
}: PublicSiteLayoutProps) {
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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

    const currentYear = new Date().getFullYear();
    const sanitizedPortalClinicName = (portalClinicName || 'Dentra Manila Dental Center')
        .replace(/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/gi, '')
        .trim() || 'Dentra Manila Dental Center';

    return (
        <div className="min-h-screen flex flex-col bg-[#f8fafc] text-slate-900 font-sans antialiased selection:bg-[#C5A059] selection:text-slate-950">
            {/* Keyboard Skip Link */}
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[1200] focus:rounded-xl focus:bg-[#122a50] focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#0d9488]"
            >
                Skip to main content
            </a>

            {/* Sticky Public Header */}
            <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
                <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 lg:px-8">
                    {/* Left Brand Mark */}
                    {variant === 'patient-portal' ? (
                        <div className="flex min-w-0 items-center gap-3">
                            <DentraMonogram size="sm" />
                            <div className="min-w-0">
                                <div className="truncate text-sm sm:text-base font-extrabold tracking-tight text-[#122a50]">
                                    {sanitizedPortalClinicName}
                                </div>
                                <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-[#0f766e]">
                                    {portalSubtitle || 'Patient Appointment Portal'}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <Link
                            href="/login"
                            className="group flex min-w-0 sm:shrink-0 items-center gap-2.5 sm:gap-3 rounded-xl py-1 pr-1 sm:pr-2 no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                        >
                            <DentraMonogram size="md" />
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                    <span className="text-base font-black tracking-tight text-[#122a50]">
                                        DENTRA
                                    </span>
                                    <span className="rounded-md bg-[#122a50]/5 border border-[#122a50]/15 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-[#122a50]">
                                        V2
                                    </span>
                                </div>
                                <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-[#0f766e]">
                                    Clinical Platform
                                </div>
                            </div>
                        </Link>
                    )}

                    {/* Center Desktop Nav (Gateway only) */}
                    {variant === 'gateway' && (
                        <nav aria-label="Primary" className="hidden lg:flex items-center gap-1 xl:gap-2">
                            {GATEWAY_NAV_LINKS.map((item) => (
                                <a
                                    key={item.href}
                                    href={item.href}
                                    className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center rounded-lg px-2.5 xl:px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-teal-50/70 hover:text-[#0f766e] transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    {item.label}
                                </a>
                            ))}
                        </nav>
                    )}

                    {/* Right Action */}
                    <div className="flex items-center gap-2 shrink-0">
                        {variant === 'gateway' && (
                            <>
                                <a
                                    href="#sign-in"
                                    className="hidden sm:inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center gap-2 rounded-xl bg-[#0d9488] hover:bg-[#0f766e] px-4 py-2 text-sm font-bold text-white shadow-xs transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2"
                                >
                                    <i className="bi bi-shield-lock-fill text-xs" aria-hidden="true" />
                                    <span>Clinic Sign In</span>
                                </a>

                                <button
                                    ref={menuButtonRef}
                                    type="button"
                                    onClick={() => setMobileMenuOpen((prev) => !prev)}
                                    aria-expanded={mobileMenuOpen}
                                    aria-controls="public-mobile-drawer"
                                    aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                                    className="lg:hidden inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#122a50] hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <i
                                        className={`bi ${mobileMenuOpen ? 'bi-x-lg' : 'bi-list'} text-xl`}
                                        aria-hidden="true"
                                    />
                                </button>
                            </>
                        )}

                        {variant === 'compact' && (
                            <Link
                                href="/login"
                                className="inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#122a50] transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Workforce Sign In</span>
                            </Link>
                        )}

                        {variant === 'patient-portal' && (
                            <div className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-[#0f766e]">
                                <i className="bi bi-patch-check-fill" aria-hidden="true" />
                                <span>Verified Portal</span>
                            </div>
                        )}
                    </div>
                </div>
            </header>

            {/* Mobile Navigation Drawer */}
            {variant === 'gateway' && mobileMenuOpen && (
                <div className="fixed inset-0 z-50 lg:hidden">
                    <div
                        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
                        onClick={closeDrawer}
                        aria-hidden="true"
                    />
                    <div
                        id="public-mobile-drawer"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Site navigation"
                        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xs flex-col bg-white shadow-2xl border-l border-slate-200"
                    >
                        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
                            <div className="flex items-center gap-2.5">
                                <DentraMonogram size="sm" />
                                <span className="text-sm font-black tracking-tight text-[#122a50]">
                                    DENTRA V2
                                </span>
                            </div>
                            <button
                                ref={closeButtonRef}
                                type="button"
                                onClick={closeDrawer}
                                aria-label="Close navigation menu"
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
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
                                    className="flex min-h-[44px] items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-teal-50 hover:text-[#0f766e] transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    <span>{item.label}</span>
                                    <i
                                        className={`bi ${item.external ? 'bi-activity' : 'bi-chevron-right'} text-xs text-slate-400`}
                                        aria-hidden="true"
                                    />
                                </a>
                            ))}
                        </nav>

                        <div className="border-t border-slate-200 p-4 space-y-3 bg-slate-50">
                            <a
                                href="#sign-in"
                                onClick={closeDrawer}
                                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0d9488] hover:bg-[#0f766e] px-4 py-2.5 text-sm font-bold text-white shadow-xs no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                            >
                                <i className="bi bi-shield-lock-fill text-xs" aria-hidden="true" />
                                <span>Clinic Sign In</span>
                            </a>
                            <p className="text-[11px] text-center text-slate-500">
                                Protected by PKCE S256 &amp; Ed25519
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Main Landmark */}
            <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
                {children}
            </main>

            {/* Footer */}
            {variant === 'patient-portal' ? (
                <footer className="border-t border-slate-200/80 bg-white px-4 py-5 text-center text-xs text-slate-600">
                    <div className="mx-auto max-w-4xl">
                        &copy; {currentYear} {sanitizedPortalClinicName}. Confidential patient appointment
                        portal powered by <span className="font-semibold text-[#122a50]">DENTRA Clinical Platform</span>.
                    </div>
                </footer>
            ) : (
                <footer className="border-t border-[#1a3352] bg-[#0e2238] text-slate-300">
                    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
                        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
                            <div className="md:col-span-5 space-y-3">
                                <div className="flex items-center gap-3">
                                    <span
                                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#122a50] border border-[#2b4a78] text-white font-black text-xs tracking-wider"
                                        aria-hidden="true"
                                    >
                                        DV2
                                    </span>
                                    <div>
                                        <div className="text-sm font-black tracking-tight text-white">
                                            DENTRA V2 Clinical Platform
                                        </div>
                                        <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">
                                            Enterprise Dental Operations
                                        </div>
                                    </div>
                                </div>
                                <p className="text-xs sm:text-sm leading-relaxed text-slate-300 max-w-md">
                                    Unified scheduling, walk-in queue orchestration, chairside SOAP encounters,
                                    odontogram charting, and multi-tender clinic billing in a tenant-isolated
                                    clinical workspace.
                                </p>
                            </div>

                            <div className="md:col-span-3 space-y-3">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-[#c5a059]">
                                    Platform Navigation
                                </h2>
                                <ul className="space-y-2 text-sm">
                                    <li>
                                        <a
                                            href="/login#capabilities"
                                            className="text-slate-300 hover:text-teal-300 transition-colors no-underline"
                                        >
                                            Platform Capabilities
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#workflow"
                                            className="text-slate-300 hover:text-teal-300 transition-colors no-underline"
                                        >
                                            Clinical Role Workflow
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#security"
                                            className="text-slate-300 hover:text-teal-300 transition-colors no-underline"
                                        >
                                            Security &amp; Sovereignty
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/login#sign-in"
                                            className="text-slate-300 hover:text-teal-300 transition-colors no-underline"
                                        >
                                            Workforce Sign-In
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            href="/health"
                                            className="text-slate-300 hover:text-teal-300 transition-colors no-underline"
                                        >
                                            System Readiness Probe
                                        </a>
                                    </li>
                                </ul>
                            </div>

                            <div className="md:col-span-4 space-y-3">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-[#c5a059]">
                                    Security Architecture
                                </h2>
                                <ul className="space-y-2 text-xs sm:text-sm text-slate-300">
                                    <li className="flex items-start gap-2">
                                        <i className="bi bi-shield-check text-teal-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>OIDC PKCE S256 identity federation via Xoftware X</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <i className="bi bi-key-fill text-teal-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Ed25519 signed service-to-service handshakes</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <i className="bi bi-building-lock text-teal-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Database-scoped tenant &amp; branch PHI isolation</span>
                                    </li>
                                    <li className="flex items-start gap-2">
                                        <i className="bi bi-display text-teal-400 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Zero-PHI unauthenticated waiting-room display feeds</span>
                                    </li>
                                </ul>
                            </div>
                        </div>

                        <div className="mt-10 border-t border-[#1a3352] pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
                            <div>
                                &copy; {currentYear} DENTRA V2 Clinical Platform &bull; Connected to Xoftware X SaaS
                                Infrastructure
                            </div>
                            <div className="flex items-center gap-2 text-slate-300">
                                <span className="h-2 w-2 rounded-full bg-[#0d9488]" aria-hidden="true" />
                                <span>Tenant-Isolated Clinical Operations</span>
                            </div>
                        </div>
                    </div>
                </footer>
            )}
        </div>
    );
}
