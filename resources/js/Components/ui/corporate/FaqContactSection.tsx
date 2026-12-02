import { useState } from 'react';
import { ArrowRight, Calendar, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { MotionReveal, useShouldDisableMotion } from './MotionPrimitives';
import type { FaqItem } from '@/Pages/Corporate/Index';

interface FaqContactSectionProps {
    faqs: FaqItem[];
    onRequestDemo: (planId: string) => void;
}

export function FaqContactSection({ faqs, onRequestDemo }: FaqContactSectionProps) {
    const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
    const shouldReduceMotion = useShouldDisableMotion();

    return (
        <section
            id="faq"
            className="py-16 sm:py-24 bg-white scroll-mt-20"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 space-y-16 sm:space-y-20">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
                    {/* Left 5 Columns: Verified Onboarding & Walkthrough Pathway */}
                    <div id="contact" className="lg:col-span-5 space-y-6 scroll-mt-24">
                        <MotionReveal>
                            <div className="space-y-3">
                                <h2 className="font-display text-3xl font-bold text-[#0E1726] tracking-[-0.025em] leading-tight">
                                    Questions about rollout and daily workflows.
                                </h2>
                                <p className="text-base text-[#475569] leading-relaxed">
                                    Whether you run a single-dentist clinic or coordinate multiple branches, schedule a guided session to inspect how Dentra handles scheduling, charting, and billing.
                                </p>
                            </div>
                        </MotionReveal>

                        <MotionReveal delay={0.06}>
                            <div className="rounded-xl border border-[#0E1726]/12 bg-[#FAF9F6] p-6 space-y-4">
                                <div className="flex items-start gap-3">
                                    <Calendar className="w-5 h-5 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
                                    <div className="space-y-1.5">
                                        <h3 className="text-sm font-semibold text-[#0E1726]">
                                            Guided Practice Walkthrough
                                        </h3>
                                        <p className="text-sm text-[#475569] leading-relaxed">
                                            Share your clinic name and branch count through our walkthrough form to review chairside charting, reception queues, and role access directly.
                                        </p>
                                    </div>
                                </div>

                                <div className="pt-2 flex flex-wrap items-center gap-4">
                                    <button
                                        type="button"
                                        onClick={() => onRequestDemo('clinic-pro')}
                                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0E1726] text-white text-xs sm:text-sm font-semibold hover:bg-[#16243B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                                    >
                                        <span>Request a Demo</span>
                                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                    <a
                                        href="#security"
                                        className="text-xs font-semibold text-[#0F766E] hover:text-[#115E59] transition-colors"
                                    >
                                        Review data governance
                                    </a>
                                </div>
                            </div>
                        </MotionReveal>
                    </div>

                    {/* Right 7 Columns: Accessible Disclosure Accordion */}
                    <div className="lg:col-span-7 space-y-6">
                        <MotionReveal>
                            <h3 className="font-display text-xl sm:text-2xl font-bold text-[#0E1726] tracking-tight">
                                Frequently asked questions
                            </h3>
                        </MotionReveal>

                        <div className="border-t border-[#0E1726]/12 divide-y divide-[#0E1726]/10">
                            {faqs.map((faq, idx) => {
                                const isOpen = openFaqIndex === idx;
                                const buttonId = `faq-trigger-${idx}`;
                                const panelId = `faq-panel-${idx}`;

                                return (
                                    <div key={idx} className="py-1">
                                        <button
                                            id={buttonId}
                                            type="button"
                                            aria-expanded={isOpen}
                                            aria-controls={panelId}
                                            onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                                            className="w-full py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-[#0E1726] hover:text-[#0D9488] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] rounded-sm"
                                        >
                                            <span>{faq.question}</span>
                                            <ChevronDown
                                                className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform duration-200 ${
                                                    isOpen ? 'rotate-180 text-[#0D9488]' : ''
                                                }`}
                                                aria-hidden="true"
                                            />
                                        </button>

                                        {shouldReduceMotion ? (
                                            isOpen && (
                                                <div
                                                    id={panelId}
                                                    role="region"
                                                    aria-labelledby={buttonId}
                                                    className="pb-4 pr-6 text-sm text-[#475569] leading-relaxed"
                                                >
                                                    {faq.answer}
                                                </div>
                                            )
                                        ) : (
                                            <AnimatePresence initial={false}>
                                                {isOpen && (
                                                    <motion.div
                                                        id={panelId}
                                                        role="region"
                                                        aria-labelledby={buttonId}
                                                        initial={{ height: 0, opacity: 0 }}
                                                        animate={{ height: 'auto', opacity: 1 }}
                                                        exit={{ height: 0, opacity: 0 }}
                                                        transition={{
                                                            duration: 0.22,
                                                            ease: [0.16, 1, 0.3, 1],
                                                        }}
                                                        className="overflow-hidden"
                                                    >
                                                        <div className="pb-4 pr-6 text-sm text-[#475569] leading-relaxed">
                                                            {faq.answer}
                                                        </div>
                                                    </motion.div>
                                                )}
                                            </AnimatePresence>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* Final Conversion Band */}
                <MotionReveal>
                    <div className="rounded-xl border border-[#0E1726]/12 bg-[#FAF9F6] p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                        <div className="space-y-2 max-w-2xl">
                            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0E1726] tracking-tight">
                                See Dentra with your clinic workflow in mind.
                            </h2>
                            <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                                Book a walkthrough covering reception intake, the Doctor Command Center, FDI dental charting, and branch reporting.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => onRequestDemo('clinic-pro')}
                            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-[#0E1726] text-white text-sm font-semibold hover:bg-[#16243B] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                        >
                            <span>Request a Demo</span>
                            <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                </MotionReveal>
            </div>
        </section>
    );
}
