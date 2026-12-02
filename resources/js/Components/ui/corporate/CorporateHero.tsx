import { useState } from 'react';
import { ArrowRight, ChevronDown, CalendarCheck2, ShieldCheck, Building2 } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { MotionReveal } from './MotionPrimitives';

interface CorporateHeroProps {
    onRequestDemo: () => void;
    onExplorePlatform?: () => void;
}

type WorkbenchTabId = 'command-center' | 'odontogram' | 'reception' | 'patients' | 'billing';

interface WorkbenchTab {
    id: WorkbenchTabId;
    label: string;
    title: string;
    description: string;
    imageSrc: string;
    imageAlt: string;
    objectPosition: string;
}

const WORKBENCH_TABS: WorkbenchTab[] = [
    {
        id: 'command-center',
        label: 'Doctor Command Center',
        title: 'Chairside queue and encounter workspace',
        description:
            'Attending dentists see the active patient, waiting queue, walk-ins, and scheduled chairs from one clinical screen.',
        imageSrc: '/images/screenshots/doctor-command-center.png',
        imageAlt: 'Dentra Doctor Command Center demonstration view showing active patient queue and schedule roster',
        objectPosition: 'object-top',
    },
    {
        id: 'odontogram',
        label: 'Clinical Workspace',
        title: 'Charting, digital index card, and SOAP notes',
        description:
            'Select permanent FDI tooth surfaces alongside treatment line items, running visit totals, and practitioner notes.',
        imageSrc: '/images/screenshots/clinical-workspace.png',
        imageAlt: 'Dentra Clinical Workspace demonstration view showing interactive 5-surface FDI odontogram and treatment ledger',
        objectPosition: 'object-top',
    },
    {
        id: 'reception',
        label: 'Reception & Queue',
        title: 'Front desk check-in and dentist availability',
        description:
            'Manage scheduled appointments, walk-in intake, on-duty doctors, and waiting room calls without paper slips.',
        imageSrc: '/images/screenshots/staff-dashboard.png',
        imageAlt: 'Dentra Reception and Queue demonstration view showing daily appointment statuses and dentists on duty',
        objectPosition: 'object-top',
    },
    {
        id: 'patients',
        label: 'Patient Directory',
        title: 'Assigned charts and patient registration',
        description:
            'Look up chart numbers, branch assignments, contact history, and clinical workspaces in seconds.',
        imageSrc: '/images/screenshots/patient-records.png',
        imageAlt: 'Dentra Patient Directory demonstration view listing chart numbers and doctor assignments',
        objectPosition: 'object-top',
    },
    {
        id: 'billing',
        label: 'Billing & Ledger',
        title: 'Invoices, collections, and outstanding balances',
        description:
            'Track clinical charges, settled payments, balances, and multi-visit treatment packages from one ledger.',
        imageSrc: '/images/screenshots/billing-invoices.png',
        imageAlt: 'Dentra Billing demonstration view showing invoiced totals, collections, and balances',
        objectPosition: 'object-top',
    },
];

export function CorporateHero({
    onRequestDemo,
    onExplorePlatform,
}: CorporateHeroProps) {
    const [activeTabId, setActiveTabId] = useState<WorkbenchTabId>('command-center');
    const shouldReduceMotion = useReducedMotion();

    const activeTab: WorkbenchTab =
        WORKBENCH_TABS.find((t) => t.id === activeTabId) ??
        (WORKBENCH_TABS[0] as WorkbenchTab);

    return (
        <section
            id="overview"
            className="pt-10 pb-16 sm:pt-14 sm:pb-24 border-b border-[#0E1726]/10 bg-[#FAF9F6]"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 space-y-16 sm:space-y-20">
                {/* Editorial Split Hero */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
                    {/* Left 6 Columns: Immediate Headline Visibility & Clear Value */}
                    <div className="lg:col-span-6 space-y-6">
                        <h1 className="font-display text-4xl sm:text-5xl xl:text-[54px] font-extrabold text-[#0E1726] tracking-[-0.03em] leading-[1.08] text-balance">
                            Clinical software built around the way dental practices work.
                        </h1>

                        <p className="text-base sm:text-lg text-[#475569] leading-relaxed max-w-xl">
                            Dentra keeps appointments, patient records, FDI tooth charting, treatment notes, and billing connected in one system for your front desk, dentists, and clinic administrators.
                        </p>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                            <button
                                type="button"
                                data-testid="hero-primary-demo-btn"
                                onClick={onRequestDemo}
                                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-lg bg-[#0E1726] text-white text-sm font-semibold hover:bg-[#16243B] transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF9F6]"
                            >
                                <span>Request a Demo</span>
                                <ArrowRight
                                    className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                                    aria-hidden="true"
                                />
                            </button>

                            <a
                                href="#workbench"
                                onClick={onExplorePlatform}
                                className="inline-flex items-center gap-2 px-4 py-3.5 rounded-lg text-sm font-semibold text-[#122A50] hover:text-[#0D9488] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                            >
                                <span>Explore the platform</span>
                                <ChevronDown className="w-4 h-4" aria-hidden="true" />
                            </a>
                        </div>

                        {/* Grounded Clinical Facts (No fake stats or middle-dot templates) */}
                        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t border-[#0E1726]/10">
                            <div className="space-y-1">
                                <dt className="flex items-center gap-2 text-xs font-semibold text-[#0E1726]">
                                    <CalendarCheck2 className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                                    <span>Connected Intake</span>
                                </dt>
                                <dd className="text-xs text-[#64748B] leading-snug">
                                    Bookings and walk-ins feed directly into chairside queues.
                                </dd>
                            </div>
                            <div className="space-y-1">
                                <dt className="flex items-center gap-2 text-xs font-semibold text-[#0E1726]">
                                    <ShieldCheck className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                                    <span>Verified Access</span>
                                </dt>
                                <dd className="text-xs text-[#64748B] leading-snug">
                                    Role-based clinical sign-off and tenant-scoped records.
                                </dd>
                            </div>
                            <div className="space-y-1">
                                <dt className="flex items-center gap-2 text-xs font-semibold text-[#0E1726]">
                                    <Building2 className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                                    <span>Multi-Branch Ready</span>
                                </dt>
                                <dd className="text-xs text-[#64748B] leading-snug">
                                    Shared clinic directories with per-branch shifts and hours.
                                </dd>
                            </div>
                        </dl>
                    </div>

                    {/* Right 6 Columns: Natural Daylight Operatory Photography */}
                    <div className="lg:col-span-6">
                        <figure className="bg-white rounded-xl border border-[#0E1726]/10 p-2.5 shadow-[0_18px_40px_-20px_rgba(14,23,38,0.16)]">
                            <div className="aspect-[4/3] rounded-lg overflow-hidden bg-[#F3F1EC]">
                                <img
                                    src="/images/editorial/dental-operatory-daylight.jpg"
                                    alt="Sunlit modern dental operatory chair prepared for patient consultation"
                                    width={1200}
                                    height={900}
                                    loading="eager"
                                    fetchPriority="high"
                                    className="w-full h-full object-cover object-center"
                                />
                            </div>
                            <figcaption className="px-2 pt-3 pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#475569]">
                                <span>
                                    Built for front-desk staff, attending dentists, and clinic owners working together.
                                </span>
                                <span className="font-medium text-[#0E1726] shrink-0">
                                    Patient-centered workflow
                                </span>
                            </figcaption>
                        </figure>
                    </div>
                </div>

                {/* Real Product Workbench Demonstration */}
                <MotionReveal delay={0.05}>
                    <div
                        id="workbench"
                        className="scroll-mt-24 rounded-xl border border-[#0E1726]/12 bg-white shadow-[0_24px_56px_-22px_rgba(14,23,38,0.12)] overflow-hidden"
                    >
                        {/* Workbench Control Header */}
                        <div className="bg-[#F3F1EC]/75 border-b border-[#0E1726]/10 px-4 sm:px-6 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="space-y-0.5">
                                <div className="flex items-center gap-2 text-sm font-semibold text-[#0E1726]">
                                    <span className="w-2 h-2 rounded-full bg-[#0D9488]" aria-hidden="true" />
                                    <span>Inside Dentra Dental Platform</span>
                                </div>
                                <p className="text-xs text-[#64748B]">
                                    Demonstration screens using synthetic sample data
                                </p>
                            </div>

                            <div
                                role="tablist"
                                aria-label="Dentra application screens"
                                className="flex flex-wrap items-center gap-1.5"
                            >
                                {WORKBENCH_TABS.map((tab) => {
                                    const isActive = activeTabId === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            role="tab"
                                            id={`workbench-tab-${tab.id}`}
                                            aria-selected={isActive}
                                            aria-controls="workbench-panel"
                                            onClick={() => setActiveTabId(tab.id)}
                                            className={`relative px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${isActive
                                                ? 'text-white'
                                                : 'text-[#475569] hover:text-[#0E1726] hover:bg-white/70'
                                                }`}
                                        >
                                            {isActive && !shouldReduceMotion && (
                                                <motion.span
                                                    layoutId="corporateWorkbenchActiveTab"
                                                    transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                                                    className="absolute inset-0 bg-[#0E1726] rounded-lg"
                                                />
                                            )}
                                            {isActive && shouldReduceMotion && (
                                                <span className="absolute inset-0 bg-[#0E1726] rounded-lg" />
                                            )}
                                            <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Active Screenshot & Editorial Caption */}
                        <div
                            id="workbench-panel"
                            role="tabpanel"
                            aria-labelledby={`workbench-tab-${activeTab.id}`}
                            className="p-4 sm:p-6 bg-white space-y-5"
                        >
                            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                                <div>
                                    <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1726] tracking-tight">
                                        {activeTab.title}
                                    </h2>
                                    <p className="text-sm text-[#475569] mt-1 max-w-2xl">
                                        {activeTab.description}
                                    </p>
                                </div>
                                <a
                                    href="#odontogram-preview"
                                    className="text-xs font-semibold text-[#0D9488] hover:text-[#0F766E] whitespace-nowrap inline-flex items-center gap-1"
                                >
                                    <span>Try the interactive tooth chart</span>
                                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                            </div>

                            <div className="rounded-lg border border-[#0E1726]/10 bg-[#F8FAFC] overflow-hidden">
                                <AnimatePresence mode="wait">
                                    <motion.div
                                        key={activeTab.id}
                                        initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
                                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                                        className="aspect-[16/10] w-full overflow-hidden bg-slate-100"
                                    >
                                        <img
                                            src={activeTab.imageSrc}
                                            alt={activeTab.imageAlt}
                                            width={1440}
                                            height={900}
                                            loading="lazy"
                                            className={`w-full h-full object-cover ${activeTab.objectPosition}`}
                                        />
                                    </motion.div>
                                </AnimatePresence>
                            </div>
                        </div>
                    </div>
                </MotionReveal>
            </div>
        </section>
    );
}
