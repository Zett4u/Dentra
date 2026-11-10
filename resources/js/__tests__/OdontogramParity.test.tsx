import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { OdontogramChart, OdontogramPayload } from '@/Components/Clinical/Odontogram/OdontogramChart';

describe('S1-10.1 FDI 32-Tooth Odontogram Component Tests', () => {
    const mockOdontogram: OdontogramPayload = {
        teeth: {
            '11': {
                tooth_number: 11,
                quadrant: 1,
                arch: 'upper',
                status: 'sound',
                surfaces: [],
                findings: [],
                last_date: null,
                history: [],
            },
            '16': {
                tooth_number: 16,
                quadrant: 1,
                arch: 'upper',
                status: 'caries',
                surfaces: ['M', 'O'],
                findings: ['Mesio-occlusal caries'],
                last_date: '2026-11-01',
                history: [],
            },
            '36': {
                tooth_number: 36,
                quadrant: 3,
                arch: 'lower',
                status: 'restored',
                surfaces: ['MOD'],
                findings: ['Amalgam restoration'],
                last_date: '2026-05-10',
                history: [],
            },
            '48': {
                tooth_number: 48,
                quadrant: 4,
                arch: 'lower',
                status: 'missing',
                surfaces: [],
                findings: ['Surgically extracted'],
                last_date: '2025-10-20',
                history: [],
            },
        },
    };

    it('renders odontogram header, toolbar controls, and status legend', () => {
        render(<OdontogramChart visitId={101} initialOdontogram={mockOdontogram} />);

        expect(screen.getByTestId('odontogram-section')).toBeDefined();
        expect(screen.getByText('Interactive 5-Surface Odontogram')).toBeDefined();
        expect(screen.getByText(/FDI Adult \(11–48\) & Pediatric Deciduous \(51–85\)/i)).toBeDefined();
        expect(screen.getByTestId('dentition-switcher')).toBeDefined();
        expect(screen.getByTestId('odontogram-selected-badge').textContent).toBe('Selected: None');

        // Verify legend elements
        expect(screen.getByText('Healthy / Sound')).toBeDefined();
        expect(screen.getByText('Caries / Decay')).toBeDefined();
        expect(screen.getByText('Restored / Filling')).toBeDefined();
        expect(screen.getByText('Crown / Jacket')).toBeDefined();
        expect(screen.getByText('Root Canal (RCT)')).toBeDefined();
        expect(screen.getByText('Extracted / Missing')).toBeDefined();
        expect(screen.getByText('Ext. Indicated')).toBeDefined();
        expect(screen.getByText('Dental Implant')).toBeDefined();
    });

    it('renders all 32 permanent teeth and switches to pediatric and mixed dentition arches', () => {
        render(<OdontogramChart visitId={101} initialOdontogram={mockOdontogram} />);

        // Verify Permanent arches
        expect(screen.getByText(/Permanent Upper Arch \(Maxillary 18–11 \| 21–28\)/i)).toBeDefined();
        expect(screen.getByText(/Permanent Lower Arch \(Mandibular 48–41 \| 31–38\)/i)).toBeDefined();

        // Sample teeth from all 4 permanent quadrants + 5-surface SVGs
        expect(screen.getByTestId('tooth-item-18')).toBeDefined();
        expect(screen.getByTestId('tooth-item-11')).toBeDefined();
        expect(screen.getByTestId('tooth-svg-16')).toBeDefined();
        expect(screen.getByTestId('tooth-item-21')).toBeDefined();
        expect(screen.getByTestId('tooth-item-28')).toBeDefined();
        expect(screen.getByTestId('tooth-item-48')).toBeDefined();
        expect(screen.getByTestId('tooth-item-41')).toBeDefined();
        expect(screen.getByTestId('tooth-item-31')).toBeDefined();
        expect(screen.getByTestId('tooth-item-38')).toBeDefined();

        // Switch to Primary / Child (51-85)
        fireEvent.click(screen.getByTestId('dentition-btn-primary'));
        expect(screen.getByText(/Primary \/ Deciduous Upper Arch \(55–51 \| 61–65\)/i)).toBeDefined();
        expect(screen.getByTestId('tooth-item-55')).toBeDefined();
        expect(screen.getByTestId('tooth-item-85')).toBeDefined();

        // Switch to Mixed Dentition (both permanent + primary arches visible)
        fireEvent.click(screen.getByTestId('dentition-btn-mixed'));
        expect(screen.getByTestId('tooth-item-18')).toBeDefined();
        expect(screen.getByTestId('tooth-item-55')).toBeDefined();
    });

    it('allows multi-tooth selection and updates selected badge', () => {
        render(<OdontogramChart visitId={101} initialOdontogram={mockOdontogram} />);

        const tooth11 = screen.getByTestId('tooth-item-11');
        const tooth21 = screen.getByTestId('tooth-item-21');

        fireEvent.click(tooth11);
        expect(screen.getByTestId('odontogram-selected-badge').textContent).toBe('Selected: 11');

        fireEvent.click(tooth21);
        expect(screen.getByTestId('odontogram-selected-badge').textContent).toBe('Selected: 11, 21');

        // Unselect 11
        fireEvent.click(tooth11);
        expect(screen.getByTestId('odontogram-selected-badge').textContent).toBe('Selected: 21');
    });

    it('triggers onAddRowForSelected callback with sorted teeth and clears selection', () => {
        const onAddRowMock = vi.fn();
        render(
            <OdontogramChart
                visitId={101}
                initialOdontogram={mockOdontogram}
                onAddRowForSelected={onAddRowMock}
            />
        );

        // Select teeth 26, 16
        fireEvent.click(screen.getByTestId('tooth-item-26'));
        fireEvent.click(screen.getByTestId('tooth-item-16'));

        expect(screen.getByTestId('odontogram-selected-badge').textContent).toBe('Selected: 16, 26');

        const addRowBtn = screen.getByTestId('odontogram-add-row-btn');
        expect(addRowBtn.hasAttribute('disabled')).toBe(false);

        fireEvent.click(addRowBtn);

        // Verifies sorted tooth string passed
        expect(onAddRowMock).toHaveBeenCalledWith('16, 26');

        // Verifies selection is reset
        expect(screen.getByTestId('odontogram-selected-badge').textContent).toBe('Selected: None');
    });

    it('renders missing teeth with line-through styling', () => {
        render(<OdontogramChart visitId={101} initialOdontogram={mockOdontogram} />);

        const tooth48 = screen.getByTestId('tooth-item-48');
        expect(tooth48.innerHTML).toContain('line-through');
    });
});

