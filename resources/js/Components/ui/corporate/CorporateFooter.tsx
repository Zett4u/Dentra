import { ArrowRight } from 'lucide-react';
import { DentraLogo } from '../DentraLogo';

interface CorporateFooterProps {
    appLoginUrl?: string;
    onRequestDemo?: () => void;
}

const PLATFORM_LINKS = [
    { href: '#workbench', label: 'Clinical Workbench' },
    { href: '#odontogram-preview', label: 'FDI Odontogram' },
    { href: '#clinical-flow', label: 'Encounter Journey' },
    { href: '#pricing', label: 'Pricing' },
];

const ARCHITECTURE_LINKS = [
    { href: '#multi-branch', label: 'Multi-Branch Operations' },
    { href: '#security', label: 'Security & Data Governance' },
    { href: '#faq', label: 'Implementation FAQ' },
    { href: '/health', label: 'System Health' },
];

export function CorporateFooter({
    appLoginUrl = '/login',
    onRequestDemo,
}: CorporateFooterProps) {
    return (
        <footer className="bg-[#F3F1EC] border-t border-[#0E1726]/12 text-[#334155]">
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 pt-14 pb-10 sm:pt-16 sm:pb-12">
                {/* Main Architectural Editorial Grid */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-10 lg:gap-12 pb-12 border-b border-[#0E1726]/10">
                    {/* Brand & Ecosystem Positioning (5 cols) */}
                    <div className="md:col-span-5 space-y-5">
                        <a
                            href="#overview"
                            className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                            aria-label="Back to top of Dentra"
                        >
                            <DentraLogo size="md" tone="on-light" subtitle="Dental Clinical OS" />
                        </a>

                        <p className="text-sm leading-relaxed text-[#475569] max-w-md">
                            Clinical operations software connecting dental reception, chairside charting, treatment records, and clinic billing across practices. Part of the Xoftware X platform.
                        </p>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                            {onRequestDemo ? (
                                <button
                                    type="button"
                                    onClick={onRequestDemo}
                                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E1726] text-white text-xs sm:text-sm font-semibold hover:bg-[#16243B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F3F1EC]"
                                >
                                    <span>Request a Demo</span>
                                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                            ) : null}

                            <a
                                href={appLoginUrl}
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#122A50] hover:text-[#0D9488] transition-colors underline-offset-4 hover:underline"
                            >
                                <span>Workforce Sign In</span>
                            </a>
                        </div>
                    </div>

                    {/* Column 2: Platform (2 cols) */}
                    <div className="md:col-span-2 space-y-3.5">
                        <h2 className="text-xs font-semibold text-[#0E1726] tracking-wide">
                            Platform
                        </h2>
                        <ul className="space-y-2.5 text-sm">
                            {PLATFORM_LINKS.map((link) => (
                                <li key={link.href}>
                                    <a
                                        href={link.href}
                                        className="text-[#475569] hover:text-[#0E1726] transition-colors"
                                    >
                                        {link.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* Column 3: Practice Operations (3 cols) */}
                    <div className="md:col-span-3 space-y-3.5">
                        <h2 className="text-xs font-semibold text-[#0E1726] tracking-wide">
                            Architecture &amp; Governance
                        </h2>
                        <ul className="space-y-2.5 text-sm">
                            {ARCHITECTURE_LINKS.map((link) => (
                                <li key={link.href}>
                                    <a
                                        href={link.href}
                                        className="text-[#475569] hover:text-[#0E1726] transition-colors"
                                    >
                                        {link.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* Column 4: Onboarding & Demo Inquiries (2 cols) */}
                    <div className="md:col-span-2 space-y-3.5">
                        <h2 className="text-xs font-semibold text-[#0E1726] tracking-wide">
                            Walkthroughs
                        </h2>
                        <p className="text-xs leading-relaxed text-[#475569]">
                            Ask about single-clinic setup, practitioner onboarding, or multi-branch workflows.
                        </p>
                        {onRequestDemo ? (
                            <button
                                type="button"
                                onClick={onRequestDemo}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:text-[#115E59] transition-colors cursor-pointer"
                            >
                                <span>Schedule walkthrough</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        ) : (
                            <a
                                href="#faq"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:text-[#115E59] transition-colors"
                            >
                                <span>View FAQ</span>
                            </a>
                        )}
                    </div>
                </div>

                {/* Bottom Utility Bar — Verified Destinations Only */}
                <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#475569]">
                    <div>
                        &copy; {new Date().getFullYear()} DENTRA. Built within the Xoftware X platform.
                    </div>
                    <div className="flex flex-wrap items-center gap-6">
                        <a href="#security" className="hover:text-[#0E1726] transition-colors">
                            Security &amp; Data Isolation
                        </a>
                        <a href="/health" className="hover:text-[#0E1726] transition-colors">
                            System Health
                        </a>
                        <a
                            href={appLoginUrl}
                            className="font-medium text-[#122A50] hover:text-[#0D9488] transition-colors"
                        >
                            Workforce Portal
                        </a>
                    </div>
                </div>
            </div>
        </footer>
    );
}
