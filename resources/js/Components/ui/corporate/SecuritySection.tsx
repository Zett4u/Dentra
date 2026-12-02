import { ShieldCheck } from 'lucide-react';
import { MotionReveal } from './MotionPrimitives';
import type { SecurityPillar } from '@/Pages/Corporate/Index';

interface SecuritySectionProps {
    securityPillars: SecurityPillar[];
}

const DEFAULT_PILLARS: SecurityPillar[] = [
    {
        title: 'Server-Side Tenant Boundaries',
        description:
            'Every clinic request resolves tenant scope on the server so patient charts, invoices, and operational logs stay isolated to their owning organization.',
    },
    {
        title: 'Queue-Only Public Waiting Displays',
        description:
            'Unauthenticated lobby TV displays and clinic booking pages use queue numbers and public branch metadata without exposing patient diagnoses.',
    },
    {
        title: 'Verified Practitioner Sign-Off',
        description:
            'Clinical encounter authoring and treatment sign-off are restricted to authorized practitioners with recorded credentials.',
    },
    {
        title: 'Read-Only Activity & Clinical Audit Trail',
        description:
            'Record access, chart updates, and payment actions log the acting user, timestamp, module, and resource reference in a traceable audit log.',
    },
];

export function SecuritySection({ securityPillars }: SecuritySectionProps) {
    const pillars =
        securityPillars && securityPillars.length > 0 ? securityPillars : DEFAULT_PILLARS;

    return (
        <section
            id="security"
            className="py-16 sm:py-24 bg-[#0E1726] text-white border-b border-slate-800 scroll-mt-20"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 space-y-12">
                <MotionReveal>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
                        <div className="lg:col-span-7">
                            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-[-0.025em] leading-[1.12] text-balance">
                                Built to protect patient records and clinical accountability.
                            </h2>
                        </div>
                        <p className="lg:col-span-5 text-base text-slate-300 leading-relaxed">
                            Access controls, tenant isolation, and practitioner verification are enforced on the server for every clinical and administrative request.
                        </p>
                    </div>
                </MotionReveal>

                <div className="grid grid-cols-1 md:grid-cols-2 border-t border-slate-800">
                    {pillars.map((pillar, idx) => (
                        <MotionReveal key={pillar.title} delay={idx * 0.05}>
                            <div className="py-7 sm:px-6 border-b border-slate-800 md:odd:border-r md:odd:pl-0 md:even:pr-0 flex items-start gap-4 h-full">
                                <div className="w-9 h-9 rounded-lg bg-teal-950/80 border border-teal-800/70 flex items-center justify-center text-teal-400 shrink-0 mt-0.5">
                                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                                </div>
                                <div className="space-y-1.5">
                                    <h3 className="text-base font-semibold text-white">
                                        {pillar.title}
                                    </h3>
                                    <p className="text-sm text-slate-300 leading-relaxed">
                                        {pillar.description}
                                    </p>
                                </div>
                            </div>
                        </MotionReveal>
                    ))}
                </div>
            </div>
        </section>
    );
}
