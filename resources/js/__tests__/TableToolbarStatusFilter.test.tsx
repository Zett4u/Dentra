import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TableToolbar } from '@/Components/ui/TableToolbar';

describe('TableToolbar Preference Segmented Control & Status Burger Menu', () => {
    it('renders preference segmented control track and burger menu button', () => {
        const onAllClick = vi.fn();
        const onServingClick = vi.fn();
        const onWaitingClick = vi.fn();
        const onWalkInClick = vi.fn();

        render(
            <TableToolbar
                search={{
                    value: '',
                    onChange: vi.fn(),
                    placeholder: 'Search appointments...',
                    testId: 'test-search',
                }}
                filterBadges={[
                    {
                        key: 'all',
                        label: 'All',
                        count: 5,
                        active: true,
                        onClick: onAllClick,
                        testId: 'badge-all',
                    },
                    {
                        key: 'serving',
                        label: 'Serving',
                        count: 2,
                        active: false,
                        tone: 'success',
                        onClick: onServingClick,
                        testId: 'badge-serving',
                    },
                    {
                        key: 'waiting',
                        label: 'Waiting',
                        count: 3,
                        active: false,
                        tone: 'warning',
                        onClick: onWaitingClick,
                        testId: 'badge-waiting',
                    },
                    {
                        key: 'walkin',
                        label: 'Walk-In',
                        count: 1,
                        active: false,
                        tone: 'warning',
                        onClick: onWalkInClick,
                        testId: 'badge-walkin',
                    },
                ]}
            />
        );

        // 1. Preference segmented control container (wraps cleanly, never horizontally scrollable)
        const segmentTrack = screen.getByRole('tablist', { name: /status filter preference/i });
        expect(segmentTrack).toBeInTheDocument();
        expect(segmentTrack.className).toContain('bg-slate-100/90');
        expect(segmentTrack.className).toContain('rounded-xl');
        expect(segmentTrack.className).toContain('flex-wrap');
        expect(segmentTrack.className).not.toContain('overflow-x-auto');

        // 2. Active badge: 'All'
        const allBadge = screen.getByTestId('badge-all');
        expect(allBadge).toHaveAttribute('aria-pressed', 'true');
        expect(allBadge.className).toContain('bg-[#122a50]');
        expect(allBadge.className).toContain('text-white');
        expect(allBadge).toHaveTextContent('All');
        expect(allBadge).toHaveTextContent('5');

        // 3. Inactive badge: 'Serving'
        const servingBadge = screen.getByTestId('badge-serving');
        expect(servingBadge).toHaveAttribute('aria-pressed', 'false');
        expect(servingBadge.className).toContain('text-slate-600');
        expect(servingBadge).toHaveTextContent('Serving');
        expect(servingBadge).toHaveTextContent('2');

        fireEvent.click(servingBadge);
        expect(onServingClick).toHaveBeenCalledTimes(1);

        // 4. Burger menu button
        const burgerBtn = screen.getByTestId('filter-badges-burger-btn');
        expect(burgerBtn).toBeInTheDocument();

        // 5. Click burger button to open BottomSheet
        fireEvent.click(burgerBtn);
        expect(screen.getByTestId('table-toolbar-status-sheet')).toBeInTheDocument();

        // 6. Select 'Waiting' from inside the BottomSheet
        const sheetWaitingBtn = screen.getByTestId('sheet-badge-waiting');
        expect(sheetWaitingBtn).toBeInTheDocument();
        expect(sheetWaitingBtn).toHaveTextContent('Waiting');
        expect(sheetWaitingBtn).toHaveTextContent('3');

        fireEvent.click(sheetWaitingBtn);
        expect(onWaitingClick).toHaveBeenCalledTimes(1);
    });

    it('limits to 3 visible buttons on mobile with More button when > 3 badges provided (DCC & Reception parity: All, Waiting, Walk-in)', () => {
        const onDoneClick = vi.fn();

        const { rerender } = render(
            <TableToolbar
                mobileMaxBadges={3}
                filterBadges={[
                    { key: 'all', label: 'All', count: 10, active: true, onClick: vi.fn(), testId: 'b-all' },
                    { key: 'waiting', label: 'Waiting', count: 1, active: false, onClick: vi.fn(), testId: 'b-waiting' },
                    { key: 'walkin', label: 'Walk-in', count: 3, active: false, onClick: vi.fn(), testId: 'b-walkin' },
                    { key: 'in_consult', label: 'In Consult', count: 2, active: false, onClick: vi.fn(), testId: 'b-consult' },
                    { key: 'completed', label: 'Done', count: 4, active: false, onClick: onDoneClick, testId: 'b-done' },
                    { key: 'no_show', label: 'No Show', count: 0, active: false, onClick: vi.fn(), testId: 'b-noshow' },
                ]}
            />
        );

        // First 3 badges are visible on mobile: All, Waiting, Walk-in
        const allBtn = screen.getByTestId('b-all');
        const waitingBtn = screen.getByTestId('b-waiting');
        const walkinBtn = screen.getByTestId('b-walkin');
        expect(allBtn.className).not.toContain('hidden');
        expect(waitingBtn.className).not.toContain('hidden');
        expect(walkinBtn.className).not.toContain('hidden');

        // 4th and beyond badges are hidden on mobile
        const consultBtn = screen.getByTestId('b-consult');
        const doneBtn = screen.getByTestId('b-done');
        const noshowBtn = screen.getByTestId('b-noshow');
        expect(consultBtn.className).toContain('hidden md:inline-flex');
        expect(doneBtn.className).toContain('hidden md:inline-flex');
        expect(noshowBtn.className).toContain('hidden md:inline-flex');

        // More button is rendered with "More" text and is hidden on desktop (md:hidden)
        const moreBtn = screen.getByTestId('filter-badges-burger-btn');
        expect(moreBtn).toBeInTheDocument();
        expect(moreBtn).toHaveTextContent('More');
        expect(moreBtn.className).toContain('md:hidden');

        // When a badge beyond the first 3 is active ('completed' / 'Done'):
        rerender(
            <TableToolbar
                mobileMaxBadges={3}
                filterBadges={[
                    { key: 'all', label: 'All', count: 10, active: false, onClick: vi.fn(), testId: 'b-all' },
                    { key: 'waiting', label: 'Waiting', count: 1, active: false, onClick: vi.fn(), testId: 'b-waiting' },
                    { key: 'walkin', label: 'Walk-in', count: 3, active: false, onClick: vi.fn(), testId: 'b-walkin' },
                    { key: 'in_consult', label: 'In Consult', count: 2, active: false, onClick: vi.fn(), testId: 'b-consult' },
                    { key: 'completed', label: 'Done', count: 4, active: true, onClick: onDoneClick, testId: 'b-done' },
                    { key: 'no_show', label: 'No Show', count: 0, active: false, onClick: vi.fn(), testId: 'b-noshow' },
                ]}
            />
        );

        // 'Done' is now visible on mobile (swapped into slot 3) and active
        const updatedDoneBtn = screen.getByTestId('b-done');
        expect(updatedDoneBtn.className).not.toContain('hidden');
        expect(updatedDoneBtn).toHaveAttribute('aria-pressed', 'true');
        expect(updatedDoneBtn.className).toContain('bg-[#122a50]');

        // Walk-in is now hidden on mobile
        const updatedWalkinBtn = screen.getByTestId('b-walkin');
        expect(updatedWalkinBtn.className).toContain('hidden md:inline-flex');
    });

    it('renders actions container with responsive w-full sm:w-auto to support equal width action buttons', () => {
        render(
            <TableToolbar
                actions={
                    <div data-testid="test-action-buttons" className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto">
                        <button type="button" className="w-full">Logs</button>
                        <button type="button" className="w-full">Register</button>
                    </div>
                }
            />
        );

        const actionsWrapper = screen.getByTestId('test-action-buttons').parentElement;
        expect(actionsWrapper).not.toBeNull();
        expect(actionsWrapper?.className).toContain('w-full');
        expect(actionsWrapper?.className).toContain('sm:w-auto');
    });

    it('supports ReactNode labels with ariaLabel and wraps cleanly without horizontal scrolling', () => {
        render(
            <TableToolbar
                filterBadges={[
                    {
                        key: 'all',
                        label: 'All',
                        count: 5,
                        active: true,
                        onClick: vi.fn(),
                        testId: 'badge-all',
                        ariaLabel: 'All',
                    },
                    {
                        key: 'assigned',
                        label: (
                            <>
                                <span className="sm:hidden">Assign</span>
                                <span className="hidden sm:inline">Assigned</span>
                            </>
                        ),
                        count: 0,
                        active: false,
                        onClick: vi.fn(),
                        testId: 'badge-assigned',
                        ariaLabel: 'Assigned',
                    },
                    {
                        key: 'unassigned',
                        label: (
                            <>
                                <span className="sm:hidden">Unassign</span>
                                <span className="hidden sm:inline">Unassigned</span>
                            </>
                        ),
                        count: 5,
                        active: false,
                        onClick: vi.fn(),
                        testId: 'badge-unassigned',
                        ariaLabel: 'Unassigned',
                    },
                ]}
            />
        );

        const assignedBtn = screen.getByTestId('badge-assigned');
        expect(assignedBtn).toHaveAttribute('aria-label', 'Assigned');
        expect(assignedBtn).toHaveTextContent('Assign');
        expect(assignedBtn).toHaveTextContent('Assigned');

        const track = screen.getByRole('tablist');
        expect(track.className).toContain('flex-wrap');
        expect(track.className).toContain('overflow-visible');
        expect(track.className).not.toContain('overflow-x-auto');
    });

    it('suppresses More button completely and renders all badges on mobile when showMobileMore=false (Patient Record Directory parity)', () => {
        render(
            <TableToolbar
                showMobileMore={false}
                filterBadges={[
                    { key: 'all', label: 'All', count: 5, active: true, onClick: vi.fn(), testId: 'b-all' },
                    { key: 'assigned', label: 'Assign', count: 0, active: false, onClick: vi.fn(), testId: 'b-assigned' },
                    { key: 'unassigned', label: 'Unassign', count: 5, active: false, onClick: vi.fn(), testId: 'b-unassigned' },
                    { key: 'my_patients', label: 'My Patients', count: 2, active: false, onClick: vi.fn(), testId: 'b-mypatients' },
                ]}
            />
        );

        // No More button rendered
        expect(screen.queryByTestId('filter-badges-burger-btn')).toBeNull();

        // All badges visible on mobile (inline-flex, not hidden)
        const myPatientsBtn = screen.getByTestId('b-mypatients');
        expect(myPatientsBtn.className).toContain('inline-flex');
        expect(myPatientsBtn.className).not.toContain('hidden md:inline-flex');
    });
});
