import { AnatomicalOdontogram } from '../AnatomicalOdontogram';
import { MotionReveal } from './MotionPrimitives';

export function OdontogramShowcaseSection() {
    return (
        <section
            id="odontogram-preview"
            className="py-16 sm:py-24 border-b border-[#0E1726]/10 bg-white scroll-mt-20"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 space-y-10 sm:space-y-12">
                {/* Editorial Lead + Diagnostic Consultation Framing */}
                <MotionReveal>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-end">
                        <div className="lg:col-span-7 space-y-4">
                            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#0E1726] tracking-[-0.025em] leading-[1.12] text-balance">
                                Chart every tooth and surface without leaving the encounter.
                            </h2>
                            <p className="text-base text-[#475569] leading-relaxed max-w-2xl">
                                Record existing restorations, caries, crowns, root canal therapy, extractions, and planned procedures on a permanent 32-tooth FDI dental chart. Changes update the patient&apos;s treatment record and fee ledger together.
                            </p>
                        </div>

                        <div className="lg:col-span-5">
                            <figure className="flex items-center gap-4 rounded-xl border border-[#0E1726]/10 bg-[#FAF9F6] p-3">
                                <img
                                    src="/images/editorial/doctor-consultation.jpg"
                                    alt="Dentist reviewing radiographic images during treatment planning"
                                    width={320}
                                    height={200}
                                    loading="lazy"
                                    className="w-28 sm:w-36 aspect-[16/10] rounded-lg object-cover shrink-0 bg-slate-200"
                                />
                                <figcaption className="text-xs text-[#475569] leading-relaxed">
                                    Try clicking any tooth or tooth surface below to test the same charting component used inside Dentra chairside workspaces.
                                </figcaption>
                            </figure>
                        </div>
                    </div>
                </MotionReveal>

                {/* Full-Width Interactive FDI Odontogram Stage */}
                <MotionReveal delay={0.06}>
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                        <div className="lg:col-span-9 min-w-0">
                            <div className="rounded-xl border border-[#0E1726]/12 bg-[#FAF9F6]/60 p-3 sm:p-5">
                                <AnatomicalOdontogram interactive={true} />
                            </div>
                        </div>

                        <aside className="lg:col-span-3 space-y-6 lg:pt-2">
                            <dl className="divide-y divide-[#0E1726]/10 border-t border-b border-[#0E1726]/10 text-xs">
                                <div className="py-3.5 space-y-1">
                                    <dt className="text-[#475569]">Charting Standard</dt>
                                    <dd className="font-mono font-semibold text-[#0E1726]">
                                        FDI Permanent (11&ndash;48)
                                    </dd>
                                </div>
                                <div className="py-3.5 space-y-1">
                                    <dt className="text-[#475569]">Surface Precision</dt>
                                    <dd className="font-semibold text-[#0E1726]">
                                        Mesial, Distal, Buccal, Lingual, Occlusal / Incisal
                                    </dd>
                                </div>
                                <div className="py-3.5 space-y-1">
                                    <dt className="text-[#475569]">Clinical Record Link</dt>
                                    <dd className="font-semibold text-[#0E1726]">
                                        Treatment plans and fee items
                                    </dd>
                                </div>
                                <div className="py-3.5 space-y-1">
                                    <dt className="text-[#475569]">Accountability</dt>
                                    <dd className="font-semibold text-[#0E1726]">
                                        Practitioner-signed encounter entries
                                    </dd>
                                </div>
                            </dl>
                        </aside>
                    </div>
                </MotionReveal>
            </div>
        </section>
    );
}
