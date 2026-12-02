import { MotionReveal } from './MotionPrimitives';

const MULTI_BRANCH_CAPABILITIES = [
    {
        title: 'Shared Patient Directory Within Your Organization',
        description:
            'A patient registered at one branch keeps their dental chart, medical alerts, and odontogram history available when seen at another branch in the same clinic organization.',
    },
    {
        title: 'Per-Branch Dentist Shifts & Operating Hours',
        description:
            'Configure clinic hours, dentist schedules, and appointment slots per branch so visiting specialists maintain clean availability across locations.',
    },
    {
        title: 'Branch & Organization Financial Visibility',
        description:
            'Track invoice settlements, collection totals, and staff activity by active branch or switch to an organization-wide overview when managing multiple sites.',
    },
];

const ROUTING_SURFACES = [
    {
        surface: 'Public Clinic Booking Website',
        routePattern: '{clinic}.dentra.com or /clinic/{slug}',
        audience: 'Patients browsing branch hours, doctors, and appointment booking',
    },
    {
        surface: 'Workforce Clinical Application',
        routePattern: 'app.dentra.com/login',
        audience: 'Front-desk teams, attending dentists, and clinic administrators',
    },
    {
        surface: 'Waiting Room Queue Display',
        routePattern: 'Anonymized queue screen',
        audience: 'In-clinic lobbies calling queue tickets without exposing patient names',
    },
];

export function MultiBranchSection() {
    return (
        <section
            id="multi-branch"
            className="py-16 sm:py-24 border-b border-[#0E1726]/10 bg-white scroll-mt-20"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
                    {/* Left 5 Columns: Narrative + Real Tenancy Architecture */}
                    <div className="lg:col-span-5 space-y-6">
                        <MotionReveal>
                            <div className="space-y-4">
                                <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#0E1726] tracking-[-0.025em] leading-[1.12] text-balance">
                                    Manage one clinic or several branches in the same workspace.
                                </h2>
                                <p className="text-base text-[#475569] leading-relaxed">
                                    Dentra separates each dental organization cleanly on the server while letting owners switch between branch views, manage team permissions, and run a public booking portal per clinic.
                                </p>
                            </div>
                        </MotionReveal>

                        <MotionReveal delay={0.08}>
                            <div className="rounded-xl border border-[#0E1726]/12 bg-[#FAF9F6] divide-y divide-[#0E1726]/10">
                                {ROUTING_SURFACES.map((item) => (
                                    <div key={item.surface} className="p-4 space-y-1">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-[#0E1726]">
                                                {item.surface}
                                            </span>
                                            <span className="font-mono text-[11px] text-[#0F766E]">
                                                {item.routePattern}
                                            </span>
                                        </div>
                                        <p className="text-xs text-[#475569] leading-snug">
                                            {item.audience}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </MotionReveal>
                    </div>

                    {/* Right 7 Columns: Rule-Separated Operational List */}
                    <div className="lg:col-span-7 border-t border-[#0E1726]/12 divide-y divide-[#0E1726]/10">
                        {MULTI_BRANCH_CAPABILITIES.map((item, idx) => (
                            <MotionReveal key={item.title} delay={idx * 0.06}>
                                <div className="py-7 space-y-2">
                                    <h3 className="text-lg font-semibold text-[#0E1726]">
                                        {item.title}
                                    </h3>
                                    <p className="text-sm text-[#475569] leading-relaxed">
                                        {item.description}
                                    </p>
                                </div>
                            </MotionReveal>
                        ))}
                    </div>
                </div>
            </div>
        </section>
    );
}
