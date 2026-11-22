import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExpandableSearchBar } from '@/Components/ui/ExpandableSearchBar';

describe('ExpandableSearchBar Component (Lightswind UI Animation)', () => {
    it('renders in collapsed state with search button', () => {
        render(
            <ExpandableSearchBar
                testId="test-search-input"
                placeholder="Search appointments..."
            />
        );

        const searchBtn = screen.getByLabelText('Search');
        expect(searchBtn).toBeInTheDocument();
        const input = screen.getByTestId('test-search-input');
        expect(input).toBeInTheDocument();
    });

    it('expands when search button is clicked and triggers onChange when typing', () => {
        const handleChange = vi.fn();
        render(
            <ExpandableSearchBar
                testId="test-search-input"
                placeholder="Search appointments..."
                onChange={handleChange}
            />
        );

        const searchBtn = screen.getByLabelText('Search');
        fireEvent.click(searchBtn);

        const input = screen.getByTestId('test-search-input');
        fireEvent.change(input, { target: { value: 'Dr. Santos' } });

        expect(handleChange).toHaveBeenCalledWith('Dr. Santos');
    });

    it('clears value and refocuses input when clear button is clicked', () => {
        const handleChange = vi.fn();
        render(
            <ExpandableSearchBar
                testId="test-search-input"
                placeholder="Search appointments..."
                value="Cleaning"
                onChange={handleChange}
            />
        );

        const clearBtn = screen.getByLabelText('Clear search');
        expect(clearBtn).toBeInTheDocument();
        fireEvent.click(clearBtn);

        expect(handleChange).toHaveBeenCalledWith('');
    });

    it('handles keyboard shortcuts: / to expand, Escape to clear and collapse', () => {
        const handleChange = vi.fn();
        render(
            <ExpandableSearchBar
                testId="test-search-input"
                placeholder="Search appointments..."
                onChange={handleChange}
            />
        );

        // Press "/" to expand
        fireEvent.keyDown(window, { key: '/' });
        const input = screen.getByTestId('test-search-input');
        expect(input).toBeInTheDocument();

        // Type value
        fireEvent.change(input, { target: { value: 'Extraction' } });
        expect(handleChange).toHaveBeenCalledWith('Extraction');

        // Press Escape to collapse and clear
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(handleChange).toHaveBeenCalledWith('');
    });

    it('supports universal non-collapsible mode for other panels', () => {
        const handleChange = vi.fn();
        const handleClear = vi.fn();
        const handleSubmit = vi.fn();

        render(
            <ExpandableSearchBar
                id="universal-search"
                testId="universal-input"
                clearTestId="universal-clear"
                placeholder="Search patients, chart #..."
                inputAriaLabel="Search patient directory"
                clearAriaLabel="Clear patient search"
                value="Cruz"
                onChange={handleChange}
                onClear={handleClear}
                onSubmit={handleSubmit}
                collapsible={false}
                fullWidth
            />
        );

        const input = screen.getByTestId('universal-input');
        expect(input).toBeInTheDocument();
        expect(input).toHaveAttribute('aria-label', 'Search patient directory');
        expect(input).toHaveValue('Cruz');

        const clearBtn = screen.getByTestId('universal-clear');
        expect(clearBtn).toBeInTheDocument();
        expect(clearBtn).toHaveAttribute('aria-label', 'Clear patient search');

        fireEvent.click(clearBtn);
        expect(handleChange).toHaveBeenCalledWith('');
        expect(handleClear).toHaveBeenCalledTimes(1);
    });

    it('respects disabled state in universal mode', () => {
        render(
            <ExpandableSearchBar
                testId="disabled-input"
                placeholder="Search disabled..."
                collapsible={false}
                disabled
            />
        );

        const input = screen.getByTestId('disabled-input');
        expect(input).toBeDisabled();
    });
});
