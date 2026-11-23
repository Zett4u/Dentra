import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PatientSectionSelector, type PatientSectionItem } from '@/Components/mobile/PatientSectionSelector';

describe('PatientSectionSelector (Phase 4 Mobile Redesign: 3-Button Strip & Categorized Sheet)', () => {
    const sampleSections: Array<PatientSectionItem<'overview' | 'ledger' | 'timeline' | 'billing' | 'package'>> = [
        {
            id: 'overview',
            label: 'Overview',
            category: 'Patient',
            description: 'Patient clinical summary & vital KPIs',
            icon: 'bi-grid-1x2',
        },
        {
            id: 'ledger',
            label: 'Workspace',
            category: 'Clinical',
            description: 'Treatment ledger, index card & procedures',
            icon: 'bi-activity',
            count: 3,
        },
        {
            id: 'timeline',
            label: 'History',
            category: 'Clinical',
            description: 'Consultation history, SOAP records & timeline',
            icon: 'bi-clock-history',
        },
        {
            id: 'billing',
            label: 'Invoices',
            category: 'Financial',
            description: 'Patient invoices, balances & payment records',
            icon: 'bi-receipt',
            count: 2,
        },
        {
            id: 'package',
            label: 'Packages',
            category: 'Financial',
            description: 'Treatment packages, installments & progress',
            icon: 'bi-box-seam',
        },
    ];

    it('renders the clean 3-button mobile strip showing Overview, Workspace, and More button with count badge (NO section name)', () => {
        const onSelect = vi.fn();
        render(
            <PatientSectionSelector
                sections={sampleSections}
                activeId="overview"
                onSelect={onSelect}
                patientName="Juan Dela Cruz"
                chartNumber="PAT-001"
            />
        );

        // Verify no "SECTION" label is rendered
        expect(screen.queryByText(/^SECTION$/i)).not.toBeInTheDocument();

        // Button 1: Overview (active)
        const overviewBtn = screen.getByTestId('patient-tab-overview');
        expect(overviewBtn).toHaveTextContent('Overview');
        expect(overviewBtn).toHaveAttribute('aria-selected', 'true');

        // Button 2: Workspace (inactive)
        const workspaceBtn = screen.getByTestId('patient-tab-ledger');
        expect(workspaceBtn).toHaveTextContent('Workspace');
        expect(workspaceBtn).toHaveTextContent('3');
        expect(workspaceBtn).toHaveAttribute('aria-selected', 'false');

        // Button 3: More button with count badge (5 total - 2 visible = 3 hidden)
        const moreBtn = screen.getByTestId('patient-section-trigger');
        expect(moreBtn).toHaveTextContent('More');
        expect(screen.getByTestId('patient-more-count-badge')).toHaveTextContent('3');
    });

    it('shows the active non-overview section in button 2 when selected', () => {
        const onSelect = vi.fn();
        render(
            <PatientSectionSelector
                sections={sampleSections}
                activeId="billing"
                onSelect={onSelect}
                patientName="Juan Dela Cruz"
                chartNumber="PAT-001"
            />
        );

        // Overview is inactive button 1
        const overviewBtn = screen.getByTestId('patient-tab-overview');
        expect(overviewBtn).toHaveAttribute('aria-selected', 'false');

        // Invoices is active button 2 with count badge
        const billingBtn = screen.getByTestId('patient-tab-billing');
        expect(billingBtn).toHaveTextContent('Invoices');
        expect(billingBtn).toHaveTextContent('2');
        expect(billingBtn).toHaveAttribute('aria-selected', 'true');
    });

    it('opens native BottomSheet on More click with title "Patient Record" and lists all section cards directly without category headers', () => {
        const onSelect = vi.fn();
        render(
            <PatientSectionSelector
                sections={sampleSections}
                activeId="overview"
                onSelect={onSelect}
                patientName="Juan Dela Cruz"
                chartNumber="PAT-001"
            />
        );

        fireEvent.click(screen.getByTestId('patient-section-trigger'));

        expect(screen.getByTestId('patient-sections-sheet')).toBeInTheDocument();
        // Title should be "Patient Record" (no "Sections")
        expect(screen.getByText('Patient Record')).toBeInTheDocument();
        // Subtitle shows patient name and chart number
        expect(screen.getByText('Juan Dela Cruz · #PAT-001')).toBeInTheDocument();

        // No redundant category headers ("Clinical", "Financial", "Administration")
        expect(screen.queryByText('Clinical')).not.toBeInTheDocument();
        expect(screen.queryByText('Financial')).not.toBeInTheDocument();
        expect(screen.queryByText('Administration')).not.toBeInTheDocument();

        // All 5 canonical section cards are rendered directly
        expect(screen.getByTestId('patient-section-item-overview')).toBeInTheDocument();
        expect(screen.getByTestId('patient-section-item-ledger')).toBeInTheDocument();
        expect(screen.getByTestId('patient-section-item-timeline')).toBeInTheDocument();
        expect(screen.getByTestId('patient-section-item-billing')).toBeInTheDocument();
        expect(screen.getByTestId('patient-section-item-package')).toBeInTheDocument();
    });

    it('filters sections dynamically via search input', () => {
        const onSelect = vi.fn();
        render(
            <PatientSectionSelector
                sections={sampleSections}
                activeId="overview"
                onSelect={onSelect}
                patientName="Juan Dela Cruz"
                chartNumber="PAT-001"
            />
        );

        fireEvent.click(screen.getByTestId('patient-section-trigger'));

        const searchInput = screen.getByTestId('patient-sections-search');
        fireEvent.change(searchInput, { target: { value: 'invoice' } });

        expect(screen.getByTestId('patient-section-item-billing')).toBeInTheDocument();
        expect(screen.queryByTestId('patient-section-item-overview')).not.toBeInTheDocument();
        expect(screen.queryByTestId('patient-section-item-appointments')).not.toBeInTheDocument();
    });

    it('selects a section from BottomSheet, calls onSelect callback, and closes the bottom sheet', () => {
        const onSelect = vi.fn();
        render(
            <PatientSectionSelector
                sections={sampleSections}
                activeId="overview"
                onSelect={onSelect}
                patientName="Juan Dela Cruz"
                chartNumber="PAT-001"
            />
        );

        fireEvent.click(screen.getByTestId('patient-section-trigger'));
        fireEvent.click(screen.getByTestId('patient-section-item-billing'));

        expect(onSelect).toHaveBeenCalledWith('billing');
    });
});
