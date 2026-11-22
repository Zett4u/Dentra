import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScrollFadeRail } from '@/Components/Clinical/ScrollFadeRail';

describe('ScrollFadeRail (shared encounter + patient tab rail)', () => {
    it('renders children inside a hidden-scrollbar horizontal rail with mobile-only edge fades', () => {
        render(
            <ScrollFadeRail testId="rail">
                <nav role="tablist" aria-label="Tabs">
                    <button role="tab">One</button>
                    <button role="tab">Two</button>
                </nav>
            </ScrollFadeRail>
        );
        expect(screen.getByRole('tablist', { name: 'Tabs' })).toBeInTheDocument();
        expect(screen.getAllByRole('tab')).toHaveLength(2);
        expect(screen.getByTestId('rail-fade-right').className).toContain('md:hidden');
        expect(screen.getByTestId('rail-fade-left').className).toContain('md:hidden');
        // No overflow in jsdom -> fades hidden, never blocking pointer events
        expect(screen.getByTestId('rail-fade-right').className).toContain('pointer-events-none');
    });

    it('exposes labelled previous/next controls so overflowing tabs are never reachable only by guessing', () => {
        render(
            <ScrollFadeRail testId="rail2">
                <nav role="tablist" aria-label="Tabs2"><button role="tab" aria-selected="true">A</button></nav>
            </ScrollFadeRail>
        );
        expect(screen.getByLabelText('Show more tabs')).toBeInTheDocument();
        expect(screen.getByLabelText('Show previous tabs')).toBeInTheDocument();
        expect(screen.getByTestId('rail2-next').closest('div')?.className).toContain('md:hidden');
    });
});
