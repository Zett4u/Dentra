import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomSheet } from '@/Components/mobile/BottomSheet';
import { Button } from '@/Components/ui/Button';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { SelectField } from '@/Components/ui/InputField';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { notify, Toaster } from '@/Components/ui/Toaster';

vi.mock('motion/react', async () => {
    const ReactMod = await import('react');
    const stripMotionProps = (props: Record<string, unknown>) => {
        const clean: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(props)) {
            if (
                ![
                    'initial',
                    'animate',
                    'exit',
                    'transition',
                    'drag',
                    'dragDirectionLock',
                    'dragConstraints',
                    'dragElastic',
                    'onDragEnd',
                    'whileTap',
                    'whileHover',
                ].includes(k)
            ) {
                clean[k] = v;
            }
        }
        return clean;
    };
    const m = {
        div: ReactMod.forwardRef<HTMLDivElement, Record<string, unknown>>((props, ref) =>
            ReactMod.createElement('div', { ref, ...stripMotionProps(props) })
        ),
    };
    return {
        m,
        AnimatePresence: ({ children }: { children: React.ReactNode }) => ReactMod.createElement(ReactMod.Fragment, null, children),
    };
});

describe('Phase 9.3 Shared UI Standardization', () => {
    const originalInnerWidth = window.innerWidth;

    beforeEach(() => {
        Object.defineProperty(window, 'innerWidth', {
            configurable: true,
            writable: true,
            value: 1280,
        });
    });

    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', {
            configurable: true,
            writable: true,
            value: originalInnerWidth,
        });
    });

    it('CustomSelect opens desktop portal listbox, searches options, supports Escape, and keeps native select in sync', () => {
        const handleChange = vi.fn();
        render(
            <CustomSelect
                id="slot-picker"
                dataTestId="slot-picker-select"
                triggerDataTestId="slot-picker-trigger"
                value=""
                onChange={handleChange}
                searchable
                placeholder="Choose slot..."
                options={[
                    { value: '', label: 'Choose slot...' },
                    { value: '09:00:00', label: '09:00 AM', badge: 'Available', badgeTone: 'emerald' },
                    { value: '10:00:00', label: '10:00 AM', disabled: true, badge: 'Booked', badgeTone: 'slate' },
                    { value: '11:00:00', label: '11:00 AM', badge: 'Available', badgeTone: 'emerald' },
                ]}
            />
        );

        const trigger = screen.getByTestId('slot-picker-trigger');
        const nativeSelect = screen.getByTestId('slot-picker-select') as HTMLSelectElement;
        expect(nativeSelect.className).toContain('sr-only');
        expect(nativeSelect.className).toContain('pointer-events-none');

        // Clicking trigger opens desktop listbox portal
        fireEvent.click(trigger);
        const listbox = screen.getByRole('listbox');
        expect(listbox).toBeInTheDocument();

        // Disabled option cannot trigger selection
        const bookedOpt = within(listbox).getByRole('option', { name: /10:00 AM/i });
        expect(bookedOpt).toBeDisabled();

        // Search narrows options cleanly
        const searchBox = screen.getByPlaceholderText('Search options...');
        fireEvent.change(searchBox, { target: { value: '11:00' } });
        expect(within(listbox).queryByRole('option', { name: /09:00 AM/i })).toBeNull();

        fireEvent.click(within(listbox).getByRole('option', { name: /11:00 AM/i }));
        expect(handleChange).toHaveBeenCalledWith('11:00:00');
        expect(screen.queryByRole('listbox')).toBeNull();

        // Re-open with keyboard and dismiss with Escape
        fireEvent.keyDown(trigger, { key: 'ArrowDown' });
        expect(screen.getByRole('listbox')).toBeInTheDocument();
        fireEvent.keyDown(trigger, { key: 'Escape' });
        expect(screen.queryByRole('listbox')).toBeNull();

        // Direct native change (Vitest/Playwright selectOption contract) also works
        fireEvent.change(nativeSelect, { target: { value: '09:00:00' } });
        expect(handleChange).toHaveBeenCalledWith('09:00:00');
    });

    it('CustomSelect uses stacked BottomSheet (z-[1250]) on mobile viewports (<768px)', () => {
        Object.defineProperty(window, 'innerWidth', {
            configurable: true,
            writable: true,
            value: 390,
        });
        const handleChange = vi.fn();
        render(
            <CustomSelect
                id="mobile-doc"
                dataTestId="mobile-doc-select"
                triggerDataTestId="mobile-doc-trigger"
                sheetTitle="Select Appointment Time Slot"
                value=""
                onChange={handleChange}
                options={[
                    { value: '09:00:00', label: '09:00 AM', badge: 'Available', badgeTone: 'emerald' },
                    { value: '13:00:00', label: '01:00 PM', badge: 'Available', badgeTone: 'emerald' },
                ]}
            />
        );

        fireEvent.click(screen.getByTestId('mobile-doc-trigger'));
        const dialog = screen.getByRole('dialog');
        expect(dialog).toBeInTheDocument();
        expect(dialog.className).toContain('z-[1250]');
        expect(screen.getByText('Select Appointment Time Slot')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('option', { name: /01:00 PM/i }));
        expect(handleChange).toHaveBeenCalledWith('13:00:00');
    });

    it('SelectField delegates through CustomSelect while keeping htmlFor label and native change handlers working', () => {
        const handleNativeChange = vi.fn();
        render(
            <SelectField
                id="patient-gender"
                label="Sex / Gender"
                required
                data-testid="reg-gender-select"
                value="female"
                onChange={handleNativeChange}
                options={[
                    { value: 'female', label: 'Female' },
                    { value: 'male', label: 'Male' },
                ]}
            />
        );

        expect(screen.getByLabelText(/Sex \/ Gender/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('combobox'));
        fireEvent.click(screen.getByRole('option', { name: 'Male' }));
        expect(handleNativeChange).toHaveBeenCalledTimes(1);
    });

    it('TableToolbar renders Reset Filters button when hasActiveFilters and onResetFilters are provided', () => {
        const handleReset = vi.fn();
        render(
            <TableToolbar
                testId="directory-toolbar"
                filters={[
                    {
                        key: 'doctor',
                        label: 'Doctor',
                        value: '7',
                        allLabel: 'All Doctors',
                        onChange: vi.fn(),
                        options: [{ value: '7', label: 'Dr. Danilo Cruz' }],
                        testId: 'doctor-filter-select',
                    },
                ]}
                hasActiveFilters
                onResetFilters={handleReset}
                resetLabel="Reset Filters"
            />
        );

        const resetBtn = screen.getByTestId('directory-toolbar-reset');
        expect(resetBtn).toHaveTextContent('Reset Filters');
        fireEvent.click(resetBtn);
        expect(handleReset).toHaveBeenCalledTimes(1);
    });

    it('Button aligns primary CTA to DENTRA Navy (#122a50) and supports teal variant, and Toaster exposes notify helpers', () => {
        render(
            <div>
                <Toaster />
                <Button variant="primary">Save Patient</Button>
                <Button variant="teal">Confirm Visit</Button>
            </div>
        );

        const primaryBtn = screen.getByRole('button', { name: 'Save Patient' });
        const tealBtn = screen.getByRole('button', { name: 'Confirm Visit' });
        expect(primaryBtn.className).toContain('bg-[#122a50]');
        expect(tealBtn.className).toContain('bg-[#0d9488]');
        expect(typeof notify.success).toBe('function');
        expect(typeof notify.warning).toBe('function');
        expect(typeof notify.dismiss).toBe('function');
    });

    it('CustomSelect handles empty options, outside click dismissal, and skips disabled first search match on Enter', () => {
        const handleChange = vi.fn();
        const { unmount } = render(
            <div>
                <button type="button" data-testid="outside-btn">Outside</button>
                <CustomSelect
                    id="empty-select"
                    triggerDataTestId="empty-trigger"
                    value=""
                    onChange={handleChange}
                    options={[]}
                    emptyMessage="No schedules left"
                />
                <CustomSelect
                    id="search-skip"
                    triggerDataTestId="search-skip-trigger"
                    value=""
                    onChange={handleChange}
                    searchable
                    options={[
                        { value: '09:00', label: 'Morning 09:00', disabled: true },
                        { value: '10:00', label: 'Morning 10:00' },
                    ]}
                />
            </div>
        );

        // Empty options state & outside click dismissal
        fireEvent.click(screen.getByTestId('empty-trigger'));
        expect(screen.getByText('No schedules left')).toBeInTheDocument();
        fireEvent.mouseDown(screen.getByTestId('outside-btn'));
        expect(screen.queryByText('No schedules left')).toBeNull();

        // Search skips disabled first option and highlights enabled next option
        fireEvent.click(screen.getByTestId('search-skip-trigger'));
        const searchInput = screen.getByPlaceholderText('Search options...');
        fireEvent.change(searchInput, { target: { value: 'Morning' } });
        fireEvent.keyDown(searchInput, { key: 'Enter' });
        expect(handleChange).toHaveBeenCalledWith('10:00');
        unmount();
    });

    it('Nested BottomSheet Escape closes only topmost sheet and restores body overflow cleanly on unmount', () => {
        const onParentClose = vi.fn();
        const onChildClose = vi.fn();
        const { unmount } = render(
            <BottomSheet isOpen title="Create Appointment" onClose={onParentClose}>
                <BottomSheet isOpen title="Select Time Slot" zIndexClass="z-[1250]" onClose={onChildClose}>
                    <div>Slot list</div>
                </BottomSheet>
            </BottomSheet>
        );

        expect(document.body.style.overflow).toBe('hidden');
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onChildClose).toHaveBeenCalledTimes(1);
        expect(onParentClose).not.toHaveBeenCalled();

        unmount();
        expect(document.body.style.overflow).toBe('');
    });
});
