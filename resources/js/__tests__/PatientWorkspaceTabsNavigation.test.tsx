import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MobileTabSelector } from '@/Components/mobile/MobileTabSelector';

describe('MobileTabSelector (shared DCC Encounter & Patient Record mobile tabs)', () => {
    const sampleTabs = [
        { id: 'overview', label: 'Overview' },
        { id: 'appointments', label: 'Appointments', count: 2 },
        { id: 'package', label: 'Packages' },
        { id: 'ledger', label: 'Workspace', count: 3 },
        { id: 'billing', label: 'Billing', count: 1 },
        { id: 'timeline', label: 'History' },
    ];

    it('displays Overview and Workspace by default with a More button showing the hidden count and down chevron', () => {
        const onSelect = vi.fn();
        render(
            <MobileTabSelector
                tabs={sampleTabs}
                activeId="overview"
                onSelect={onSelect}
                pinnedIds={['overview', 'ledger']}
                ariaLabel="Mobile Patient Sections"
                sheetTitle="Patient Record Sections"
                testIdPrefix="patient-m"
            />
        );

        const overviewBtn = screen.getByTestId('patient-m-tab-overview');
        const workspaceBtn = screen.getByTestId('patient-m-tab-ledger');
        expect(overviewBtn).toHaveTextContent('Overview');
        expect(overviewBtn).toHaveAttribute('aria-selected', 'true');
        expect(workspaceBtn).toHaveTextContent('Workspace');
        expect(workspaceBtn).toHaveTextContent('3');
        expect(workspaceBtn).toHaveAttribute('aria-selected', 'false');

        // Overview appears before Workspace
        expect(overviewBtn.compareDocumentPosition(workspaceBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // More button displays remaining count (6 - 2 = 4)
        expect(screen.getByTestId('patient-m-more-count')).toHaveTextContent('4');
    });

    it('opens the bottom sheet from More, switches to a secondary tab, closes the sheet, and keeps the active tab visible', () => {
        const onSelect = vi.fn();
        const { rerender } = render(
            <MobileTabSelector
                tabs={sampleTabs}
                activeId="overview"
                onSelect={onSelect}
                pinnedIds={['overview', 'ledger']}
                ariaLabel="Mobile Patient Sections"
                sheetTitle="Patient Record Sections"
                testIdPrefix="patient-m"
            />
        );

        fireEvent.click(screen.getByTestId('patient-m-more'));
        expect(screen.getByTestId('patient-m-sheet')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('patient-m-sheet-timeline'));
        expect(onSelect).toHaveBeenCalledWith('timeline');

        // Re-render with activeId='timeline' and verify History is visible & selected in the top bar
        rerender(
            <MobileTabSelector
                tabs={sampleTabs}
                activeId="timeline"
                onSelect={onSelect}
                pinnedIds={['overview', 'ledger']}
                ariaLabel="Mobile Patient Sections"
                sheetTitle="Patient Record Sections"
                testIdPrefix="patient-m"
            />
        );
        const historyBtn = screen.getByTestId('patient-m-tab-timeline');
        expect(historyBtn).toBeInTheDocument();
        expect(historyBtn).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByTestId('patient-m-more-count')).toHaveTextContent('4');
    });
});
