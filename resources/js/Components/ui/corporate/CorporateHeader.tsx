import { useEffect, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowRight, ChevronDown, Menu, X } from 'lucide-react';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import { DentraLogo } from '../DentraLogo';

interface CorporateHeaderProps {
    appLoginUrl?: string;
    authenticatedClinicHome?: string | null;
    onRequestDemo: () => void;
}

const PLATFORM_ITEMS = [
    {
        href: '#workbench',
        label: 'Clinical Workbench',
        description: 'Reception queue, chairside encounters, patient charts, and billing.',
    },
    {
        href: '#odontogram-preview',
        label: 'FDI Odontogram',
        description: 'Interactive 32-tooth permanent charting across five tooth surfaces.',
    },
    {
        href: '#clinical-flow',
        label: 'Encounter Journey',
        description: 'Connected workflow from check-in to treatment notes and payment.',
    },
    {
        href: '#multi-branch',
        label: 'Multi-Branch Operations',
        description: 'Shared patient records, dentist schedules, and clinic portals.',
    },
];

const DIRECT_LINKS = [
    { href: '#security', label: 'Security' },
    { href: '#pricing', label: 'Pricing' },
    { href: '#faq', label: 'FAQ' },
];

const OBSERVED_SECTION_IDS = [
    'overview',
    'workbench',
    'odontogram-preview',
    'clinical-flow',
    'multi-branch',
    'security',
    'pricing',
    'faq',
];

export function CorporateHeader({
    appLoginUrl = '/login',
    authenticatedClinicHome = null,
    onRequestDemo,
}: CorporateHeaderProps) {
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [platformMenuOpen, setPlatformMenuOpen] = useState(false);
    const [activeSection, setActiveSection] = useState<string>('overview');
    const [isScrolled, setIsScrolled] = useState(false);

    useEffect(() => {
        const handleScroll = () => {
            setIsScrolled(window.scrollY > 12);
        };
        handleScroll();
        window.addEventListener('scroll', handleScroll, { passive: true });
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
            return;
        }

        const elements = OBSERVED_SECTION_IDS.map((id) => document.getElementById(id)).filter(
            (el): el is HTMLElement => el !== null
        );
        if (elements.length === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
                if (visible[0]?.target.id) {
                    setActiveSection(visible[0].target.id);
                }
            },
            { rootMargin: '-22% 0px -60% 0px', threshold: [0.1, 0.35] }
        );

        elements.forEach((el) => observer.observe(el));
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!mobileMenuOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setMobileMenuOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileMenuOpen]);

    const isPlatformActive = ['workbench', 'odontogram-preview', 'clinical-flow', 'multi-branch'].includes(
        activeSection
    );

    return (
        <MotionConfig reducedMotion="user">
            <header
                className={`sticky top-0 z-40 transition-colors duration-200 border-b ${
                    isScrolled
                        ? 'bg-[#FAF9F6]/95 backdrop-blur-md border-[#0E1726]/12 shadow-[0_1px_12px_rgba(14,23,38,0.04)]'
                        : 'bg-[#FAF9F6]/90 backdrop-blur-sm border-[#0E1726]/8'
                }`}
            >
                <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 h-16 lg:h-[72px] flex items-center justify-between gap-6">
                    {/* Left Split: Brand Mark + Structured Horizontal Navigation */}
                    <div className="flex items-center gap-8 xl:gap-10 min-w-0">
                        <a
                            href="#overview"
                            className="inline-flex items-center shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF9F6]"
                            aria-label="Dentra home"
                        >
                            <DentraLogo size="md" tone="on-light" subtitle="Dental Clinical OS" />
                        </a>

                        <nav
                            className="hidden lg:flex items-center gap-1"
                            aria-label="Primary navigation"
                        >
                            <DropdownMenu.Root open={platformMenuOpen} onOpenChange={setPlatformMenuOpen}>
                                <DropdownMenu.Trigger asChild>
                                    <button
                                        type="button"
                                        data-testid="corporate-nav-platform-trigger"
                                        className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                                            isPlatformActive || platformMenuOpen
                                                ? 'text-[#0E1726]'
                                                : 'text-[#475569] hover:text-[#0E1726] hover:bg-[#0E1726]/[0.03]'
                                        }`}
                                    >
                                        <span>Platform</span>
                                        <ChevronDown
                                            className={`w-3.5 h-3.5 text-[#64748B] transition-transform duration-150 ${
                                                platformMenuOpen ? 'rotate-180 text-[#0E1726]' : ''
                                            }`}
                                            aria-hidden="true"
                                        />
                                        {isPlatformActive && (
                                            <span
                                                aria-hidden="true"
                                                className="absolute inset-x-3.5 -bottom-[1px] h-[2px] bg-[#0D9488]"
                                            />
                                        )}
                                    </button>
                                </DropdownMenu.Trigger>

                                <DropdownMenu.Portal>
                                    <DropdownMenu.Content
                                        align="start"
                                        sideOffset={10}
                                        className="z-50 w-[340px] rounded-xl border border-[#0E1726]/12 bg-white p-2 shadow-[0_18px_40px_-12px_rgba(14,23,38,0.16)] focus:outline-none"
                                    >
                                        <div className="px-3 py-2 text-xs font-medium text-[#64748B] border-b border-slate-100 mb-1">
                                            Core clinical and operational workflows
                                        </div>
                                        {PLATFORM_ITEMS.map((item) => (
                                            <DropdownMenu.Item key={item.href} asChild>
                                                <a
                                                    href={item.href}
                                                    onClick={() => setPlatformMenuOpen(false)}
                                                    className="block rounded-lg px-3 py-2.5 transition-colors hover:bg-[#FAF9F6] focus:bg-[#FAF9F6] focus:outline-none"
                                                >
                                                    <div className="text-sm font-semibold text-[#0E1726]">
                                                        {item.label}
                                                    </div>
                                                    <div className="text-xs text-[#475569] mt-0.5 leading-snug">
                                                        {item.description}
                                                    </div>
                                                </a>
                                            </DropdownMenu.Item>
                                        ))}
                                    </DropdownMenu.Content>
                                </DropdownMenu.Portal>
                            </DropdownMenu.Root>

                            {DIRECT_LINKS.map((link) => {
                                const sectionId = link.href.slice(1);
                                const isActive = activeSection === sectionId;
                                return (
                                    <a
                                        key={link.href}
                                        href={link.href}
                                        className={`relative px-3.5 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                                            isActive
                                                ? 'text-[#0E1726]'
                                                : 'text-[#475569] hover:text-[#0E1726] hover:bg-[#0E1726]/[0.03]'
                                        }`}
                                    >
                                        {link.label}
                                        {isActive && (
                                            <span
                                                aria-hidden="true"
                                                className="absolute inset-x-3.5 -bottom-[1px] h-[2px] bg-[#0D9488]"
                                            />
                                        )}
                                    </a>
                                );
                            })}
                        </nav>
                    </div>

                    {/* Right Split: Borderless Sign In + Dominant Request a Demo */}
                    <div className="hidden lg:flex items-center gap-6 shrink-0">
                        {authenticatedClinicHome ? (
                            <a
                                href={authenticatedClinicHome}
                                className="inline-flex items-center gap-2 whitespace-nowrap px-4 py-2.5 rounded-lg bg-[#0D9488] text-white text-sm font-semibold hover:bg-[#0F766E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2"
                            >
                                <span>Go to Active Clinic</span>
                                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                            </a>
                        ) : (
                            <>
                                <a
                                    href={appLoginUrl}
                                    data-testid="corporate-nav-signin"
                                    className="whitespace-nowrap py-2 text-sm font-medium text-[#122A50] hover:text-[#0D9488] transition-colors underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] rounded-sm"
                                >
                                    Workforce Sign In
                                </a>
                                <button
                                    type="button"
                                    data-testid="corporate-nav-demo-btn"
                                    onClick={onRequestDemo}
                                    className="inline-flex items-center gap-2 whitespace-nowrap px-5 py-2.5 rounded-lg bg-[#0E1726] text-white text-sm font-semibold hover:bg-[#16243B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2"
                                >
                                    <span>Request a Demo</span>
                                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                                </button>
                            </>
                        )}
                    </div>

                    {/* Tablet & Mobile Controls */}
                    <div className="flex lg:hidden items-center gap-3 shrink-0">
                        {authenticatedClinicHome ? (
                            <a
                                href={authenticatedClinicHome}
                                className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-lg bg-[#0D9488] text-white text-xs font-semibold"
                            >
                                <span>Active Clinic</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                        ) : (
                            <button
                                type="button"
                                onClick={onRequestDemo}
                                className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 rounded-lg bg-[#0E1726] text-white text-xs font-semibold cursor-pointer"
                            >
                                <span>Request a Demo</span>
                            </button>
                        )}
                        <button
                            type="button"
                            data-testid="corporate-mobile-menu-toggle"
                            onClick={() => setMobileMenuOpen((prev) => !prev)}
                            className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#0E1726] hover:bg-[#0E1726]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] cursor-pointer"
                            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                            aria-expanded={mobileMenuOpen}
                            aria-controls="corporate-mobile-menu"
                        >
                            {mobileMenuOpen ? (
                                <X className="w-5 h-5" aria-hidden="true" />
                            ) : (
                                <Menu className="w-5 h-5" aria-hidden="true" />
                            )}
                        </button>
                    </div>
                </div>

                {/* Accessible Mobile & Tablet Navigation Drawer */}
                <AnimatePresence>
                    {mobileMenuOpen && (
                        <motion.div
                            id="corporate-mobile-menu"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                            className="lg:hidden overflow-hidden border-t border-[#0E1726]/10 bg-white shadow-lg"
                        >
                            <nav
                                aria-label="Mobile navigation"
                                className="max-w-7xl mx-auto px-5 py-5 space-y-5"
                            >
                                <div className="space-y-1">
                                    <div className="px-2 pb-1 text-xs font-semibold text-[#64748B]">
                                        Platform
                                    </div>
                                    {PLATFORM_ITEMS.map((item) => (
                                        <a
                                            key={item.href}
                                            href={item.href}
                                            onClick={() => setMobileMenuOpen(false)}
                                            className="block px-2 py-2.5 rounded-lg text-sm font-medium text-[#0E1726] hover:bg-[#FAF9F6]"
                                        >
                                            <div>{item.label}</div>
                                            <div className="text-xs text-[#64748B] font-normal mt-0.5">
                                                {item.description}
                                            </div>
                                        </a>
                                    ))}
                                </div>

                                <div className="border-t border-slate-200/80 pt-3 grid grid-cols-3 gap-2">
                                    {DIRECT_LINKS.map((link) => (
                                        <a
                                            key={link.href}
                                            href={link.href}
                                            onClick={() => setMobileMenuOpen(false)}
                                            className="px-2 py-2.5 rounded-lg text-sm font-medium text-[#334155] hover:bg-[#FAF9F6] text-center"
                                        >
                                            {link.label}
                                        </a>
                                    ))}
                                </div>

                                <div className="border-t border-slate-200/80 pt-4 flex flex-col gap-2.5">
                                    {authenticatedClinicHome ? (
                                        <a
                                            href={authenticatedClinicHome}
                                            className="w-full py-3 rounded-lg bg-[#0D9488] text-white text-sm font-semibold text-center"
                                        >
                                            Go to Active Clinic
                                        </a>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileMenuOpen(false);
                                                    onRequestDemo();
                                                }}
                                                className="w-full py-3 rounded-lg bg-[#0E1726] text-white text-sm font-semibold text-center cursor-pointer"
                                            >
                                                Request a Demo
                                            </button>
                                            <a
                                                href={appLoginUrl}
                                                onClick={() => setMobileMenuOpen(false)}
                                                className="w-full py-2.5 rounded-lg text-[#122A50] text-sm font-medium text-center hover:bg-[#FAF9F6]"
                                            >
                                                Workforce Sign In
                                            </a>
                                        </>
                                    )}
                                </div>
                            </nav>
                        </motion.div>
                    )}
                </AnimatePresence>
            </header>
        </MotionConfig>
    );
}
