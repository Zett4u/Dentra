import { useState } from 'react';
import { Head } from '@inertiajs/react';
import { CorporateHeader } from '@/Components/ui/corporate/CorporateHeader';
import { CorporateHero } from '@/Components/ui/corporate/CorporateHero';
import { OdontogramShowcaseSection } from '@/Components/ui/corporate/OdontogramShowcaseSection';
import { ClinicalWorkflowSection } from '@/Components/ui/corporate/ClinicalWorkflowSection';
import { MultiBranchSection } from '@/Components/ui/corporate/MultiBranchSection';
import { SecuritySection } from '@/Components/ui/corporate/SecuritySection';
import { PricingSection } from '@/Components/ui/corporate/PricingSection';
import { FaqContactSection } from '@/Components/ui/corporate/FaqContactSection';
import { CorporateFooter } from '@/Components/ui/corporate/CorporateFooter';
import { DemoRequestDialog } from '@/Components/ui/corporate/DemoRequestDialog';

export interface PricingPlan {
    id: string;
    uuid?: string;
    name: string;
    tier?: string;
    badge: string;
    description: string;
    priceMonthly: string;
    priceYearly?: string;
    rawPriceMonthly?: number;
    rawPriceYearly?: number;
    currency?: string;
    billingPeriod: string;
    features: string[];
    limits?: Record<string, unknown>;
    popular: boolean;
    ctaLabel: string;
    checkoutEligible?: boolean;
    targetUrl?: string | null;
    billingCycles?: Array<{
        code: string;
        name: string;
        formatted_price: string;
    }>;
}

export interface PricingMeta {
    isLive: boolean;
    source: string;
    syncedAt?: string;
}

export interface PlatformModule {
    title: string;
    tag: string;
    description: string;
    icon: string;
}

export interface SecurityPillar {
    title: string;
    description: string;
}

export interface FaqItem {
    question: string;
    answer: string;
}

export interface CorporateIndexProps {
    appLoginUrl?: string;
    authenticatedClinicHome?: string | null;
    pricingPlans: PricingPlan[];
    pricingMeta?: PricingMeta;
    platformModules: PlatformModule[];
    securityPillars: SecurityPillar[];
    faqs: FaqItem[];
}

export default function CorporateIndex({
    appLoginUrl = '/login',
    authenticatedClinicHome = null,
    pricingPlans = [],
    pricingMeta,
    platformModules = [],
    securityPillars = [],
    faqs = [],
}: CorporateIndexProps) {
    const [demoModalOpen, setDemoModalOpen] = useState(false);
    const [selectedPlanForDemo, setSelectedPlanForDemo] = useState<string>('clinic-pro');

    const openDemoWithPlan = (planId = 'clinic-pro') => {
        setSelectedPlanForDemo(planId);
        setDemoModalOpen(true);
    };

    return (
        <div className="min-h-screen bg-[#FAF9F6] text-[#334155] antialiased font-sans selection:bg-[#0D9488]/20 selection:text-[#0E1726]">
            <Head>
                <title>DENTRA — Clinical software built around dental practices</title>
                <meta
                    name="description"
                    content="Dentra connects dental reception, appointment queues, chairside FDI odontograms, clinical records, and billing across single clinics and multi-branch practices."
                />
                <meta
                    property="og:title"
                    content="DENTRA — Clinical software built around dental practices"
                />
                <meta
                    property="og:description"
                    content="Connect front-desk queues, chairside tooth charting, treatment notes, and billing in one clinical platform."
                />
                <meta property="og:type" content="website" />
            </Head>

            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#0E1726] focus:text-white focus:text-sm focus:font-semibold"
            >
                Skip to main content
            </a>

            <CorporateHeader
                appLoginUrl={appLoginUrl}
                authenticatedClinicHome={authenticatedClinicHome}
                onRequestDemo={() => openDemoWithPlan('clinic-pro')}
            />

            <main id="main-content">
                <CorporateHero onRequestDemo={() => openDemoWithPlan('clinic-pro')} />

                <OdontogramShowcaseSection />

                <ClinicalWorkflowSection platformModules={platformModules} />

                <MultiBranchSection />

                <SecuritySection securityPillars={securityPillars} />

                <PricingSection
                    pricingPlans={pricingPlans}
                    pricingMeta={pricingMeta}
                    onSelectPlan={openDemoWithPlan}
                />

                <FaqContactSection faqs={faqs} onRequestDemo={openDemoWithPlan} />
            </main>

            <CorporateFooter
                appLoginUrl={appLoginUrl}
                onRequestDemo={() => openDemoWithPlan('clinic-pro')}
            />

            <DemoRequestDialog
                open={demoModalOpen}
                selectedPlan={selectedPlanForDemo}
                onClose={() => setDemoModalOpen(false)}
            />
        </div>
    );
}
