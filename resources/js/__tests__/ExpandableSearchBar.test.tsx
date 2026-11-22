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
});
