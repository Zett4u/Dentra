import { useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import { ArrowUpRight, Check, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { MotionReveal, useShouldDisableMotion } from './MotionPrimitives';
import type { PricingPlan, PricingMeta } from '@/Pages/Corporate/Index';

interface PricingSectionProps {
    pricingPlans: PricingPlan[];
    pricingMeta?: PricingMeta;
    onSelectPlan: (planId: string) => void;
}

export function PricingSection({
    pricingPlans,
    pricingMeta,
    onSelectPlan,
}: PricingSectionProps) {
    const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
    const [reloading, setReloading] = useState(false);
    const shouldReduceMotion = useShouldDisableMotion();

    const annualAvailability = useMemo(() => {
        let hasAnnual = false;
        let discountPct: number | null = null;

        for (const plan of pricingPlans) {
            const hasAnnualCycleProp = Array.isArray(plan.billingCycles)
                ? plan.billingCycles.some((c) => c.code === 'annual')
                : Boolean(plan.priceYearly && plan.priceYearly !== 'Tailored Contract');

            if (hasAnnualCycleProp || (plan.priceYearly && plan.priceYearly !== 'Tailored Contract')) {
                hasAnnual = true;
            }

            if (
                discountPct === null &&
                typeof plan.rawPriceMonthly === 'number' &&
                typeof plan.rawPriceYearly === 'number' &&
                plan.rawPriceMonthly > 0 &&
                plan.rawPriceYearly > 0
            ) {
                const fullYear = plan.rawPriceMonthly * 12;
                if (fullYear > plan.rawPriceYearly) {
                    discountPct = Math.round(((fullYear - plan.rawPriceYearly) / fullYear) * 100);
                }
            }
        }

        return { hasAnnual, discountPct };
    }, [pricingPlans]);

    const handleRetryPricing = () => {
        setReloading(true);
        router.reload({
            only: ['pricingPlans', 'pricingMeta'],
            onFinish: () => setReloading(false),
        });
    };

    return (
        <section
            id="pricing"
            className="py-16 sm:py-24 border-b border-[#0E1726]/10 bg-[#FAF9F6] scroll-mt-20"
        >
            <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 space-y-12">
                <MotionReveal>
                    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                        <div className="max-w-2xl space-y-3">
                            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#475569]">
                                <span
                                    aria-hidden="true"
                                    className={`w-2 h-2 rounded-full ${
                                        pricingMeta?.isLive !== false ? 'bg-emerald-600' : 'bg-amber-600'
                                    }`}
                                />
                                <span>
                                    {pricingMeta?.isLive !== false
                                        ? 'Live plan catalog synced from Xoftware X'
                                        : 'Reference plan catalog synced from Xoftware X schema'}
                                </span>
                            </div>

                            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#0E1726] tracking-[-0.025em] leading-[1.12] text-balance">
                                Clear subscription plans anchored to Xoftware X.
                            </h2>
                            <p className="text-base text-[#475569] leading-relaxed">
                                Published plan limits, billing periods, and checkout availability come directly from the Xoftware X subscription catalog.
                            </p>
                        </div>

                        {annualAvailability.hasAnnual && (
                            <div
                                role="group"
                                aria-label="Billing cycle"
                                className="inline-flex items-center p-1 rounded-xl bg-[#EAE6DD] border border-[#0E1726]/10 text-xs font-semibold self-start lg:self-auto shrink-0"
                            >
                                <button
                                    type="button"
                                    data-testid="pricing-billing-monthly"
                                    aria-pressed={billingCycle === 'monthly'}
                                    onClick={() => setBillingCycle('monthly')}
                                    className={`relative px-4 py-2 rounded-lg transition-colors cursor-pointer z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                                        billingCycle === 'monthly'
                                            ? 'text-[#0E1726] font-bold'
                                            : 'text-[#475569] hover:text-[#0E1726]'
                                    }`}
                                >
                                    {billingCycle === 'monthly' && !shouldReduceMotion && (
                                        <motion.span
                                            layoutId="pricingCycleActivePill"
                                            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                                            className="absolute inset-0 bg-white rounded-lg shadow-xs -z-10"
                                        />
                                    )}
                                    {billingCycle === 'monthly' && shouldReduceMotion && (
                                        <span className="absolute inset-0 bg-white rounded-lg shadow-xs -z-10" />
                                    )}
                                    <span>Monthly Billing</span>
                                </button>

                                <button
                                    type="button"
                                    data-testid="pricing-billing-annual"
                                    aria-pressed={billingCycle === 'annual'}
                                    onClick={() => setBillingCycle('annual')}
                                    className={`relative px-4 py-2 rounded-lg transition-colors flex items-center gap-2 cursor-pointer z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                                        billingCycle === 'annual'
                                            ? 'text-white font-bold'
                                            : 'text-[#475569] hover:text-[#0E1726]'
                                    }`}
                                >
                                    {billingCycle === 'annual' && !shouldReduceMotion && (
                                        <motion.span
                                            layoutId="pricingCycleActivePill"
                                            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                                            className="absolute inset-0 bg-[#0E1726] rounded-lg shadow-xs -z-10"
                                        />
                                    )}
                                    {billingCycle === 'annual' && shouldReduceMotion && (
                                        <span className="absolute inset-0 bg-[#0E1726] rounded-lg shadow-xs -z-10" />
                                    )}
                                    <span>Annual Billing</span>
                                    {annualAvailability.discountPct !== null &&
                                        annualAvailability.discountPct > 0 && (
                                            <span
                                                className={`text-[11px] font-mono px-1.5 py-0.5 rounded font-semibold ${
                                                    billingCycle === 'annual'
                                                        ? 'bg-[#0D9488] text-white'
                                                        : 'bg-emerald-100 text-emerald-800'
                                                }`}
                                            >
                                                Save {annualAvailability.discountPct}%
                                            </span>
                                        )}
                                </button>
                            </div>
                        )}
                    </div>
                </MotionReveal>

                {pricingPlans.length === 0 ? (
                    <div
                        role="status"
                        className="rounded-xl border border-[#0E1726]/12 bg-white p-8 sm:p-10 text-center space-y-4"
                    >
                        <div className="font-display text-lg font-bold text-[#0E1726]">
                            Subscription catalog temporarily unavailable
                        </div>
                        <p className="text-sm text-[#475569] max-w-md mx-auto">
                            We could not retrieve published plans from Xoftware X right now. You can retry loading the catalog or request a walkthrough with our team.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                            <button
                                type="button"
                                onClick={handleRetryPricing}
                                disabled={reloading}
                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#0E1726]/15 bg-[#FAF9F6] text-xs font-semibold text-[#0E1726] hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} aria-hidden="true" />
                                <span>{reloading ? 'Refreshing…' : 'Retry catalog'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => onSelectPlan('clinic-pro')}
                                className="inline-flex items-center px-5 py-2.5 rounded-lg bg-[#0E1726] text-white text-xs font-semibold cursor-pointer hover:bg-[#16243B]"
                            >
                                Request Walkthrough
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-stretch">
                        {pricingPlans.map((plan, idx) => {
                            const annualCycleEntry = Array.isArray(plan.billingCycles)
                                ? plan.billingCycles.find((c) => c.code === 'annual')
                                : undefined;
                            const monthlyCycleEntry = Array.isArray(plan.billingCycles)
                                ? plan.billingCycles.find((c) => c.code === 'monthly')
                                : undefined;

                            const displayPrice =
                                billingCycle === 'annual'
                                    ? annualCycleEntry?.formatted_price ||
                                      plan.priceYearly ||
                                      plan.priceMonthly
                                    : monthlyCycleEntry?.formatted_price || plan.priceMonthly;

                            const isAnnualComputed =
                                billingCycle === 'annual' &&
                                Boolean(annualCycleEntry?.formatted_price || (plan.priceYearly && plan.priceYearly !== 'Tailored Contract')) &&
                                displayPrice !== 'Tailored Contract' &&
                                displayPrice !== 'Custom';

                            const isEnterpriseTier =
                                plan.tier === 'enterprise' || plan.id === 'clinic-enterprise';
                            const isSelfServeBlocked =
                                plan.checkoutEligible === false && !isEnterpriseTier;
                            const hasDirectCheckout =
                                plan.checkoutEligible === true && Boolean(plan.targetUrl);

                            const planDiscountPct =
                                typeof plan.rawPriceMonthly === 'number' &&
                                typeof plan.rawPriceYearly === 'number' &&
                                plan.rawPriceMonthly > 0 &&
                                plan.rawPriceYearly > 0 &&
                                plan.rawPriceMonthly * 12 > plan.rawPriceYearly
                                    ? Math.round(
                                          ((plan.rawPriceMonthly * 12 - plan.rawPriceYearly) /
                                              (plan.rawPriceMonthly * 12)) *
                                              100
                                      )
                                    : null;

                            return (
                                <MotionReveal key={plan.id} delay={idx * 0.05} className="h-full">
                                    <div
                                        data-testid={`pricing-plan-${plan.id}`}
                                        className={`h-full rounded-xl border p-6 sm:p-8 flex flex-col justify-between transition-colors ${
                                            plan.popular
                                                ? 'bg-white border-[#0E1726] ring-1 ring-[#0E1726] shadow-[0_14px_34px_-16px_rgba(14,23,38,0.16)] relative'
                                                : 'bg-white border-[#0E1726]/12 hover:border-[#0E1726]/25'
                                        }`}
                                    >
                                        {plan.popular && (
                                            <span className="absolute -top-3 left-6 px-3 py-0.5 rounded-full text-[11px] font-semibold bg-[#0E1726] text-white">
                                                Recommended
                                            </span>
                                        )}

                                        <div className="space-y-5">
                                            <div className="space-y-1.5">
                                                <div className="text-xs font-medium text-[#0F766E]">
                                                    {plan.badge}
                                                </div>
                                                <h3 className="font-display text-xl font-bold text-[#0E1726]">
                                                    {plan.name}
                                                </h3>
                                                <p className="text-sm text-[#475569] leading-relaxed">
                                                    {plan.description}
                                                </p>
                                            </div>

                                            <div className="pt-4 border-t border-slate-200/80">
                                                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
                                                    <span className="text-3xl xl:text-[34px] font-bold text-[#0E1726] font-mono tabular-nums tracking-tight">
                                                        {displayPrice}
                                                    </span>
                                                    <span className="text-xs text-[#475569] font-medium whitespace-nowrap">
                                                        / {isAnnualComputed ? 'year' : plan.billingPeriod.replace(/^per\s+/i, '')}
                                                    </span>
                                                </div>
                                                {isAnnualComputed && planDiscountPct !== null && planDiscountPct > 0 && (
                                                    <div className="text-xs text-emerald-700 font-medium mt-1">
                                                        Reflects {planDiscountPct}% annual billing rate
                                                    </div>
                                                )}
                                                {isSelfServeBlocked && (
                                                    <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 mt-2">
                                                        Self-serve checkout is currently unavailable for this plan.
                                                    </div>
                                                )}
                                            </div>

                                            <ul className="space-y-2.5 pt-2 text-sm text-[#334155]">
                                                {plan.features.map((feat, featIdx) => (
                                                    <li key={featIdx} className="flex items-start gap-2.5">
                                                        <Check className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
                                                        <span>{feat}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>

                                        <div className="pt-6 mt-6 border-t border-slate-200/80">
                                            {isSelfServeBlocked ? (
                                                <button
                                                    type="button"
                                                    disabled
                                                    className="w-full py-3 rounded-lg bg-slate-100 text-slate-500 border border-slate-200 text-xs sm:text-sm font-semibold text-center cursor-not-allowed"
                                                >
                                                    Unavailable for Checkout
                                                </button>
                                            ) : hasDirectCheckout ? (
                                                <a
                                                    href={plan.targetUrl ?? '#'}
                                                    className={`w-full py-3 px-4 rounded-lg text-xs sm:text-sm font-semibold text-center transition-colors inline-flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                                                        plan.popular
                                                            ? 'bg-[#0E1726] text-white hover:bg-[#16243B]'
                                                            : 'bg-[#FAF9F6] text-[#0E1726] border border-[#0E1726]/15 hover:bg-[#F3F1EC]'
                                                    }`}
                                                >
                                                    <span>{plan.ctaLabel}</span>
                                                    <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                                                </a>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectPlan(plan.id)}
                                                    className={`w-full py-3 px-4 rounded-lg text-xs sm:text-sm font-semibold text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                                                        plan.popular
                                                            ? 'bg-[#0E1726] text-white hover:bg-[#16243B]'
                                                            : 'bg-[#FAF9F6] text-[#0E1726] border border-[#0E1726]/15 hover:bg-[#F3F1EC]'
                                                    }`}
                                                >
                                                    {plan.ctaLabel}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </MotionReveal>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
}
