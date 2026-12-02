import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CorporateIndex from '../Pages/Corporate/Index';

const routerReloadMock = vi.fn();

vi.mock('@inertiajs/react', () => ({
    Head: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    Link: ({
        href,
        children,
        ...props
    }: {
        href: string;
        children?: React.ReactNode;
        [key: string]: unknown;
    }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    router: {
        reload: (...args: unknown[]) => routerReloadMock(...args),
    },
}));

const mockPricingPlans = [
    {
        id: 'clinic-starter',
        name: 'Clinic Starter',
        badge: 'Single Practice',
        description: 'For independent dental practitioners establishing automated appointment queues.',
        priceMonthly: '₱1,499.00',
        priceYearly: '₱14,930.04',
        rawPriceMonthly: 1499,
        rawPriceYearly: 14930.04,
        billingPeriod: 'per month',
        features: [
            'Up to 5 authorized staff accounts',
            'Up to 500 active patient records',
            'Electronic Dental Chart',
        ],
        popular: false,
        ctaLabel: 'Start with Starter',
        checkoutEligible: true,
        targetUrl: 'https://staging.xoftwarex.com/subscribe/clinic-starter',
    },
    {
        id: 'clinic-pro',
        name: 'Clinic Professional',
        badge: 'Most Popular',
        description: 'For growing practices requiring full multi-chair coordination and custom branding.',
        priceMonthly: '₱3,999.00',
        priceYearly: '₱39,830.04',
        rawPriceMonthly: 3999,
        rawPriceYearly: 39830.04,
        billingPeriod: 'per month',
        features: [
            'Up to 25 authorized staff accounts',
            'Up to 5,000 active patient records',
            'Interactive Vector FDI Odontogram',
        ],
        popular: true,
        ctaLabel: 'Request Clinic Pro Demo',
        checkoutEligible: true,
        targetUrl: null,
    },
    {
        id: 'clinic-enterprise',
        name: 'Custom Enterprise',
        badge: 'Multi-Branch Fleet',
        description: 'For dental networks requiring custom deployment and clinical solutions engineering.',
        priceMonthly: 'Custom',
        priceYearly: 'Tailored Contract',
        rawPriceMonthly: 0,
        rawPriceYearly: 0,
        billingPeriod: 'annual SLA',
        features: ['Unlimited staff & attending dentists', 'Dedicated VPC / cluster'],
        popular: false,
        ctaLabel: 'Request Enterprise Consultation',
        checkoutEligible: false,
        targetUrl: null,
    },
];

const mockModules = [
    {
        title: 'Doctor Command Center (DCC)',
        tag: 'Chairside Clinical Flow',
        description: 'Touch-friendly workspace for attending dentists.',
        icon: 'stethoscope',
    },
    {
        title: 'Interactive Graphical Odontogram',
        tag: 'Diagnostic Charting',
        description: 'Complete FDI notation with interactive surface-level lesion mapping.',
        icon: 'activity',
    },
];

const mockSecurityPillars = [
    {
        title: 'Tenant Data Sovereignty',
        description:
            'Server-side tenant isolation keeps patient records scoped to their clinic organization.',
    },
];

const mockFaqs = [
    {
        question: 'How does Dentra handle multi-branch clinic operations?',
        answer:
            'Dentra lets clinic owners configure independent branch locations with unified patient records.',
    },
];

describe('Corporate Website (dentra.com)', () => {
    beforeEach(() => {
        routerReloadMock.mockReset();
    });

    it('renders Architectural Split Header, Editorial Light Footer, Hero, Workflow, Pricing eligibility, and removes unverified claims', () => {
        render(
            <CorporateIndex
                appLoginUrl="/login"
                authenticatedClinicHome={null}
                pricingPlans={mockPricingPlans}
                pricingMeta={{ isLive: true, source: 'https://staging.xoftwarex.com' }}
                platformModules={mockModules}
                securityPillars={mockSecurityPillars}
                faqs={mockFaqs}
            />
        );

        // 1. Header Navigation & Actions
        expect(screen.getByTestId('corporate-nav-signin')).toHaveAttribute('href', '/login');
        expect(screen.getByTestId('corporate-nav-signin')).toHaveTextContent('Workforce Sign In');
        expect(screen.getByTestId('corporate-nav-platform-trigger')).toBeInTheDocument();

        // 2. Hero Headline & Workbench Tabs
        expect(
            screen.getByRole('heading', {
                level: 1,
                name: /Clinical software built around the way dental practices work\./i,
            })
        ).toBeInTheDocument();

        // 3. 5-Stage Encounter Journey & Modules
        expect(screen.getByRole('tab', { name: /01\s*Reception/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /05\s*Billing/i })).toBeInTheDocument();
        expect(screen.getByText('Doctor Command Center (DCC)')).toBeInTheDocument();

        // 4. Security Copy & Absence of Unverified Claims / Placeholder Contacts
        expect(document.body.textContent).not.toContain('Engineered for Zero Data Leakage');
        expect(document.body.textContent).not.toContain('enterprise@dentra.com');
        expect(document.body.textContent).not.toContain('security@dentra.com');
        expect(document.body.textContent).not.toContain('+63 2 8888 3368');

        // 5. Authoritative Pricing Plans & Checkout Eligibility
        expect(screen.getByText('Clinic Starter')).toBeInTheDocument();
        expect(screen.getByText('₱1,499.00')).toBeInTheDocument();
        const starterLink = screen.getByRole('link', { name: /Start with Starter/i });
        expect(starterLink).toHaveAttribute(
            'href',
            'https://staging.xoftwarex.com/subscribe/clinic-starter'
        );

        // Monthly vs Annual Billing Toggle
        fireEvent.click(screen.getByTestId('pricing-billing-annual'));
        expect(screen.getByText('₱14,930.04')).toBeInTheDocument();
        expect(screen.getByText('₱39,830.04')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('pricing-billing-monthly'));
        expect(screen.getByText('₱1,499.00')).toBeInTheDocument();
        expect(screen.getByText('₱3,999.00')).toBeInTheDocument();

        // 6. FAQ Accordion
        const faqBtn = screen.getByRole('button', {
            name: /How does Dentra handle multi-branch clinic operations\?/i,
        });
        expect(faqBtn).toHaveAttribute('aria-expanded', 'true');
        fireEvent.click(faqBtn);
        expect(faqBtn).toHaveAttribute('aria-expanded', 'false');

        // 7. Request Demo Modal & Escape Close
        fireEvent.click(screen.getByTestId('corporate-nav-demo-btn'));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByText('Request a Platform Walkthrough')).toBeInTheDocument();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('prevents unavailable self-serve tiers from appearing purchasable', () => {
        const blockedPlans = [
            {
                ...mockPricingPlans[0]!,
                checkoutEligible: false,
                targetUrl: null,
            },
        ];

        render(
            <CorporateIndex
                appLoginUrl="/login"
                pricingPlans={blockedPlans}
                platformModules={mockModules}
                securityPillars={mockSecurityPillars}
                faqs={mockFaqs}
            />
        );

        const unavailableBtn = screen.getByRole('button', { name: /Unavailable for Checkout/i });
        expect(unavailableBtn).toBeDisabled();
    });

    it('renders fast-path button when user is already authenticated in a clinic', () => {
        render(
            <CorporateIndex
                appLoginUrl="/login"
                authenticatedClinicHome="/app/home"
                pricingPlans={mockPricingPlans}
                platformModules={mockModules}
                securityPillars={mockSecurityPillars}
                faqs={mockFaqs}
            />
        );

        expect(screen.getByText('Go to Active Clinic')).toBeInTheDocument();
        expect(screen.getByText('Go to Active Clinic').closest('a')).toHaveAttribute(
            'href',
            '/app/home'
        );
    });
});
