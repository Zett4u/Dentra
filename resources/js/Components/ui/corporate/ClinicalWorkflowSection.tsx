import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MotionReveal, useShouldDisableMotion } from './MotionPrimitives';
import type { PlatformModule } from '@/Pages/Corporate/Index';

interface ClinicalWorkflowSectionProps {
    platformModules: PlatformModule[];
}

interface JourneyStage {
    id: 'reception' | 'appointment' | 'encounter' | 'charting' | 'billing';
    step: string;
    label: string;
    title: string;
    summary: string;
    highlights: string[];
    imageSrc: string;
    imageAlt: string;
}

const JOURNEY_STAGES: JourneyStage[] = [
    {
        id: 'reception',
        step: '01',
        label: 'Reception',
        title: 'Check in scheduled patients and walk-ins without paper routing slips.',
        summary:
            'Front-desk staff register new patients, assign queue tickets, and keep waiting-room call displays free of sensitive clinical details.',
        highlights: [
            'Check-in queue codes keep walk-in and scheduled arrivals ordered.',
            'Public waiting-room screens show call tickets without exposing patient names.',
            'Patient records open with chart history and branch assignments intact.',
        ],
        imageSrc: '/images/screenshots/staff-dashboard.png',
        imageAlt: 'Dentra Reception dashboard demonstration showing checked-in patients and dentists on duty',
    },
    {
        id: 'appointment',
        step: '02',
        label: 'Appointment',
        title: 'Coordinate calendars and attending dentists across active branches.',
        summary:
            'Staff book open or fixed appointment slots aligned with each doctor’s shift schedule so specialists rotating between clinics are not double-booked.',
        highlights: [
            'Availability respects practitioner shift schedules and branch hours.',
            'Doctors see upcoming appointments directly in their daily chair roster.',
            'Follow-up reminders help recall patients return for staged care.',
        ],
        imageSrc: '/images/screenshots/patient-records.png',
        imageAlt: 'Dentra Patient Directory demonstration showing assigned doctors and appointment actions',
    },
    {
        id: 'encounter',
        step: '03',
        label: 'Clinical Encounter',
        title: 'Run the chairside visit inside the Doctor Command Center.',
        summary:
            'Attending dentists call the next waiting patient, review medical and allergy warnings before treatment, and sign structured SOAP notes.',
        highlights: [
            'Visible safety banners flag medical conditions and allergies before procedures.',
            'SOAP documentation records subjective, objective, assessment, and plan fields.',
            'Only verified practitioners with active credentials sign off clinical notes.',
        ],
        imageSrc: '/images/screenshots/doctor-command-center.png',
        imageAlt: 'Dentra Doctor Command Center demonstration showing active chairside session and queue',
    },
    {
        id: 'charting',
        step: '04',
        label: 'Dental Charting',
        title: 'Record tooth findings and build the treatment index card side by side.',
        summary:
            'Surface-level odontogram findings connect straight to itemized procedures and clinic service templates during the visit.',
        highlights: [
            '32-tooth permanent FDI diagram with five selectable surfaces per tooth.',
            'Procedure catalog templates pre-fill standard clinic descriptions and fees.',
            'Historical visit records stay preserved chronologically per patient.',
        ],
        imageSrc: '/images/screenshots/clinical-workspace.png',
        imageAlt: 'Dentra Clinical Workspace demonstration showing interactive FDI odontogram and digital index card',
    },
    {
        id: 'billing',
        step: '05',
        label: 'Billing',
        title: 'Settle invoices, track balances, and record multi-method payments.',
        summary:
            'Cashiers and reception teams see completed treatment charges immediately, record cash or digital payments, and monitor installment balances.',
        highlights: [
            'Completed chairside procedures flow directly into the patient ledger.',
            'Record full, partial, or multi-visit installment package payments.',
            'Track daily collections and outstanding balances per branch or across the clinic.',
        ],
        imageSrc: '/images/screenshots/billing-invoices.png',
        imageAlt: 'Dentra Billing and POS demonstration showing clinic invoices and collected payments',
    },
];

export function ClinicalWorkflowSection({ platformModules }: ClinicalWorkflowSectionProps) {
    const [activeStageId, setActiveStageId] = useState<JourneyStage['id']>('reception');
    const shouldReduceMotion = useShouldDisableMotion();

    const activeStage =
        JOURNEY_STAGES.find((s) => s.id === activeStageId) ?? JOURNEY_STAGES[0]!;

    return (
        <section
            id="clinical-flow"
            className="py-16 sm:py-24 border-b border-[#0E1726]/10 bg-[#FAF9F6] scroll-mt-20"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 space-y-16 sm:space-y-20">
                {/* 5-Stage Connected Operational Story */}
                <div className="space-y-8 sm:space-y-10">
                    <MotionReveal>
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
                            <div className="lg:col-span-7">
                                <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#0E1726] tracking-[-0.025em] leading-[1.12] text-balance">
                                    One connected workflow from check-in to payment.
                                </h2>
                            </div>
                            <p className="lg:col-span-5 text-base text-[#475569] leading-relaxed">
                                Front desk, dental chair, and billing counter work off the same patient record instead of passing paper notes between rooms.
                            </p>
                        </div>
                    </MotionReveal>

                    {/* Connected 5-Stage Editorial Rail (Not Identical Cards) */}
                    <div
                        role="tablist"
                        aria-label="Clinical encounter workflow stages"
                        className="border-t border-b border-[#0E1726]/12 grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#0E1726]/10 bg-white/60"
                    >
                        {JOURNEY_STAGES.map((stage) => {
                            const isActive = stage.id === activeStageId;
                            return (
                                <button
                                    key={stage.id}
                                    type="button"
                                    role="tab"
                                    id={`journey-tab-${stage.id}`}
                                    aria-selected={isActive}
                                    aria-controls="journey-stage-panel"
                                    onClick={() => setActiveStageId(stage.id)}
                                    className={`relative px-4 py-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0D9488] ${
                                        isActive
                                            ? 'bg-white text-[#0E1726]'
                                            : 'text-[#475569] hover:text-[#0E1726] hover:bg-white/50'
                                    }`}
                                >
                                    {isActive && !shouldReduceMotion && (
                                        <motion.span
                                            layoutId="journeyActiveRailBar"
                                            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                                            className="absolute inset-x-0 top-0 h-[3px] bg-[#0D9488]"
                                        />
                                    )}
                                    {isActive && shouldReduceMotion && (
                                        <span className="absolute inset-x-0 top-0 h-[3px] bg-[#0D9488]" />
                                    )}
                                    <div className="font-mono text-[11px] font-semibold text-[#0F766E]">
                                        {stage.step}
                                    </div>
                                    <div className="text-sm font-semibold mt-0.5">{stage.label}</div>
                                </button>
                            );
                        })}
                    </div>

                    {/* Stage Detail Split View */}
                    <div
                        id="journey-stage-panel"
                        role="tabpanel"
                        aria-labelledby={`journey-tab-${activeStage.id}`}
                        className="rounded-xl border border-[#0E1726]/10 bg-white p-5 sm:p-8"
                    >
                        <AnimatePresence mode="wait">
                            <motion.div
                                key={activeStage.id}
                                initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
                                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                                className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center"
                            >
                                <div className="lg:col-span-5 space-y-5">
                                    <div className="space-y-2.5">
                                        <h3 className="font-display text-2xl font-bold text-[#0E1726] tracking-tight leading-snug">
                                            {activeStage.title}
                                        </h3>
                                        <p className="text-sm text-[#475569] leading-relaxed">
                                            {activeStage.summary}
                                        </p>
                                    </div>

                                    <ul className="space-y-3 pt-2 border-t border-slate-200/80 text-sm text-[#334155]">
                                        {activeStage.highlights.map((item, idx) => (
                                            <li key={idx} className="flex items-start gap-2.5">
                                                <span
                                                    aria-hidden="true"
                                                    className="w-1.5 h-1.5 rounded-full bg-[#0D9488] mt-2 shrink-0"
                                                />
                                                <span>{item}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>

                                <div className="lg:col-span-7">
                                    <figure className="rounded-lg border border-[#0E1726]/10 bg-[#F8FAFC] overflow-hidden">
                                        <div className="aspect-[16/10] w-full overflow-hidden">
                                            <img
                                                src={activeStage.imageSrc}
                                                alt={activeStage.imageAlt}
                                                width={1440}
                                                height={900}
                                                loading="lazy"
                                                className="w-full h-full object-cover object-top"
                                            />
                                        </div>
                                        <figcaption className="px-3.5 py-2 border-t border-[#0E1726]/10 bg-[#FAF9F6] text-[11px] text-[#475569]">
                                            Demonstration interface using synthetic clinic records
                                        </figcaption>
                                    </figure>
                                </div>
                            </motion.div>
                        </AnimatePresence>
                    </div>
                </div>

                {/* Varied Editorial Capability List (Non-Card Ruled Grid) */}
                {platformModules && platformModules.length > 0 && (
                    <MotionReveal>
                        <div className="pt-8 border-t border-[#0E1726]/10 space-y-8">
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
                                <div className="lg:col-span-6">
                                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#0E1726] tracking-tight">
                                        Core clinical and operational modules
                                    </h3>
                                </div>
                                <p className="lg:col-span-6 text-sm text-[#475569] leading-relaxed">
                                    Every module is part of the same dental workspace so permissions, patient history, and financial entries stay consistent across staff roles.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 border-t border-[#0E1726]/12">
                                {platformModules.map((module, idx) => (
                                    <div
                                        key={idx}
                                        className="py-6 sm:px-6 border-b border-[#0E1726]/10 md:odd:border-r md:odd:pl-0 md:even:pr-0 space-y-1.5"
                                    >
                                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                                            <h4 className="text-base font-semibold text-[#0E1726]">
                                                {module.title}
                                            </h4>
                                            <span className="text-xs font-medium text-[#0F766E]">
                                                {module.tag}
                                            </span>
                                        </div>
                                        <p className="text-sm text-[#475569] leading-relaxed">
                                            {module.description}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </MotionReveal>
                )}
            </div>
        </section>
    );
}
