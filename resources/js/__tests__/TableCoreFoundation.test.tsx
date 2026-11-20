import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const routerGetMock = vi.fn();

vi.mock('@inertiajs/react', () => ({
    router: {
        get: (...args: unknown[]) => routerGetMock(...args),
    },
}));

import { DataTable, resolveColumnAlign, type DataTableColumn } from '@/Components/ui/DataTable';
import { TablePagination, buildPaginationRange } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { StatusBadge, humanizeStatus, resolveStatusTone } from '@/Components/ui/StatusBadge';
import { RowActionMenu, RowActionsCell } from '@/Components/ui/RowActionMenu';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';

interface SampleInvoice {
    id: string;
    patient: string;
    issuedAt: string;
    itemsCount: number;
    amount: number;
    status: string;
}

const SAMPLE_INVOICES: SampleInvoice[] = [
    {
        id: 'inv-1',
        patient: 'Dela Cruz, Elena',
        issuedAt: '2026-11-19 09:15',
        itemsCount: 3,
        amount: 4500,
        status: 'paid',
    },
    {
        id: 'inv-2',
        patient: 'Villanueva, Lucas',
        issuedAt: '2026-11-19 10:30',
        itemsCount: 1,
        amount: 1250.5,
        status: 'partially_paid',
    },
    {
        id: 'inv-3',
        patient: 'Santos, Gabriel',
        issuedAt: '2026-11-18 14:00',
        itemsCount: 2,
        amount: 8900,
        status: 'overdue',
    },
];

describe('DENTRA V2 Table Core Foundation', () => {
    beforeEach(() => {
        routerGetMock.mockReset();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('StatusBadge', () => {
        it('resolves canonical semantic tones and humanizes backend statuses', () => {
            expect(resolveStatusTone('paid')).toBe('success');
            expect(resolveStatusTone('partially_paid')).toBe('warning');
            expect(resolveStatusTone('overdue')).toBe('danger');
            expect(resolveStatusTone('walk_in')).toBe('info');
            expect(resolveStatusTone('priority')).toBe('brand');
            expect(resolveStatusTone('archived_unknown')).toBe('neutral');
            expect(humanizeStatus('pending_confirmation')).toBe('Pending confirmation');
            expect(humanizeStatus('no-show')).toBe('No show');
        });

        it('renders auto-derived tone/label from status prop and supports explicit overrides', () => {
            const { rerender } = render(<StatusBadge status="partially_paid" dot data-testid="badge" />);
            const badge = screen.getByTestId('badge');
            expect(badge).toHaveTextContent('Partially paid');
            expect(badge).toHaveAttribute('data-status-tone', 'warning');

            rerender(
                <StatusBadge tone="danger" size="sm" data-testid="badge">
                    Voided
                </StatusBadge>
            );
            expect(screen.getByTestId('badge')).toHaveTextContent('Voided');
            expect(screen.getByTestId('badge')).toHaveAttribute('data-status-tone', 'danger');
        });
    });

    describe('DataTable', () => {
        const columns: DataTableColumn<SampleInvoice>[] = [
            {
                key: 'patient',
                header: 'Patient',
                kind: 'text',
                sortValue: (row) => row.patient,
                render: (row) => row.patient,
            },
            {
                key: 'issuedAt',
                header: 'Issued',
                kind: 'datetime',
                render: (row) => row.issuedAt,
            },
            {
                key: 'itemsCount',
                header: 'Qty',
                kind: 'number',
                render: (row) => row.itemsCount,
            },
            {
                key: 'amount',
                header: 'Total',
                kind: 'currency',
                sortValue: (row) => row.amount,
                render: (row) => `₱${row.amount.toFixed(2)}`,
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                render: (row) => <StatusBadge status={row.status} />,
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                render: (row) => (
                    <RowActionsCell>
                        <button type="button" onClick={() => {}}>
                            Receipt
                        </button>
                        <RowActionMenu
                            label={`Actions for ${row.patient}`}
                            actions={[{ key: 'view', label: 'View invoice', onSelect: () => {} }]}
                        />
                    </RowActionsCell>
                ),
            },
        ];

        it('enforces canonical column alignments, tabular-nums on monetary/numeric cells, and controlled overflow', () => {
            expect(resolveColumnAlign({ kind: 'text' })).toBe('left');
            expect(resolveColumnAlign({ kind: 'date' })).toBe('left');
            expect(resolveColumnAlign({ kind: 'datetime' })).toBe('left');
            expect(resolveColumnAlign({ kind: 'currency' })).toBe('right');
            expect(resolveColumnAlign({ kind: 'number' })).toBe('right');
            expect(resolveColumnAlign({ kind: 'status' })).toBe('center');
            expect(resolveColumnAlign({ kind: 'actions' })).toBe('center');
            expect(resolveColumnAlign({ kind: 'currency', align: 'left' })).toBe('left');

            const { container } = render(
                <DataTable
                    caption="Clinic invoices"
                    columns={columns}
                    data={SAMPLE_INVOICES}
                    getRowKey={(r) => r.id}
                    testId="invoices-table"
                />
            );

            // Controlled overflow container
            expect(container.querySelector('.overflow-x-auto')).toBeInTheDocument();

            const headers = screen.getAllByRole('columnheader');
            expect(headers[0]).toHaveClass('text-left');
            expect(headers[1]).toHaveClass('text-left');
            expect(headers[2]).toHaveClass('text-right');
            expect(headers[3]).toHaveClass('text-right');
            expect(headers[4]).toHaveClass('text-center');
            expect(headers[5]).toHaveClass('text-center');

            // First data row cells
            const bodyRows = screen.getAllByRole('row').slice(1);
            const firstRowCells = within(bodyRows[0]!).getAllByRole('cell');
            expect(firstRowCells[0]).toHaveClass('text-left', 'px-4', 'py-3', 'sm:px-6', 'sm:py-3.5');
            expect(firstRowCells[2]).toHaveClass('text-right', 'font-sans', 'tabular-nums');
            expect(firstRowCells[3]).toHaveClass('text-right', 'font-sans', 'tabular-nums');
            expect(firstRowCells[4]).toHaveClass('text-center');
            expect(firstRowCells[5]).toHaveClass('text-center');
        });

        it('supports client-side sorting and protects onRowClick from interactive descendant clicks', () => {
            const onRowClick = vi.fn();
            render(
                <DataTable
                    caption="Clinic invoices"
                    columns={columns}
                    data={SAMPLE_INVOICES}
                    getRowKey={(r) => r.id}
                    onRowClick={onRowClick}
                />
            );

            // Numeric columns default to descending on first click -> 8900.00 (Santos) first
            const totalSortBtn = screen.getByRole('button', { name: /total/i });
            fireEvent.click(totalSortBtn);
            let bodyRows = screen.getAllByRole('row').slice(1);
            expect(bodyRows[0]).toHaveTextContent('Santos, Gabriel');
            expect(totalSortBtn.closest('th')).toHaveAttribute('aria-sort', 'descending');

            // Second click sorts ascending -> 1250.50 (Villanueva) first
            fireEvent.click(totalSortBtn);
            bodyRows = screen.getAllByRole('row').slice(1);
            expect(bodyRows[0]).toHaveTextContent('Villanueva, Lucas');
            expect(totalSortBtn.closest('th')).toHaveAttribute('aria-sort', 'ascending');

            // Clicking inline Receipt button inside row does NOT trigger onRowClick
            const receiptBtn = within(bodyRows[0]!).getByRole('button', { name: 'Receipt' });
            fireEvent.click(receiptBtn);
            expect(onRowClick).not.toHaveBeenCalled();

            // Clicking row text triggers onRowClick with that row (Villanueva = SAMPLE_INVOICES[1])
            fireEvent.click(within(bodyRows[0]!).getByText('Villanueva, Lucas'));
            expect(onRowClick).toHaveBeenCalledWith(SAMPLE_INVOICES[1]);
        });

        it('renders clean loading skeleton, error, and empty states while keeping toolbar mounted', () => {
            const onRetry = vi.fn();
            const onAdd = vi.fn();
            const toolbar = <div data-testid="persistent-toolbar">Toolbar</div>;

            const { rerender } = render(
                <DataTable
                    caption="Clinic invoices"
                    columns={columns}
                    data={[]}
                    getRowKey={(r) => r.id}
                    toolbar={toolbar}
                    isLoading
                    loadingRows={3}
                    testId="invoices-table"
                />
            );
            expect(screen.getByTestId('persistent-toolbar')).toBeInTheDocument();
            expect(screen.getByTestId('invoices-table-loading')).toHaveAttribute('aria-busy', 'true');
            expect(screen.queryByText('Dela Cruz, Elena')).not.toBeInTheDocument();

            rerender(
                <DataTable
                    caption="Clinic invoices"
                    columns={columns}
                    data={[]}
                    getRowKey={(r) => r.id}
                    toolbar={toolbar}
                    error={{
                        title: 'Unable to load invoices',
                        message: 'Gateway timeout while retrieving records.',
                        code: 'ERR_504',
                        onRetry,
                    }}
                    testId="invoices-table"
                />
            );
            expect(screen.getByTestId('persistent-toolbar')).toBeInTheDocument();
            expect(screen.getByRole('alert')).toHaveTextContent('ERR_504');
            fireEvent.click(screen.getByRole('button', { name: /retry request/i }));
            expect(onRetry).toHaveBeenCalledTimes(1);

            rerender(
                <DataTable
                    caption="Clinic invoices"
                    columns={columns}
                    data={[]}
                    getRowKey={(r) => r.id}
                    toolbar={toolbar}
                    emptyState={{
                        title: 'No invoices yet',
                        description: 'Create an invoice after completing a clinical procedure.',
                        actionLabel: 'New Invoice',
                        onAction: onAdd,
                    }}
                    testId="invoices-table"
                />
            );
            expect(screen.getByTestId('persistent-toolbar')).toBeInTheDocument();
            expect(screen.getByTestId('invoices-table-empty')).toHaveTextContent('No invoices yet');
            fireEvent.click(screen.getByRole('button', { name: 'New Invoice' }));
            expect(onAdd).toHaveBeenCalledTimes(1);
        });

        it('integrates with TanStack Table clientPagination cleanly', () => {
            const manyInvoices: SampleInvoice[] = Array.from({ length: 15 }, (_, idx) => ({
                id: `inv-${idx + 1}`,
                patient: `Patient ${idx + 1}`,
                issuedAt: '2026-11-19 09:00',
                itemsCount: 1,
                amount: 1000 + idx,
                status: 'paid',
            }));

            render(
                <DataTable
                    caption="Clinic invoices"
                    columns={columns.slice(0, 2)}
                    data={manyInvoices}
                    getRowKey={(r) => r.id}
                    clientPagination={{ initialPageSize: 10, itemLabel: 'invoices' }}
                    testId="paged-table"
                />
            );

            expect(screen.getByTestId('paged-table-pagination-summary')).toHaveTextContent(
                'Showing 1–10 of 15 invoices'
            );
            expect(screen.getByText('Patient 1')).toBeInTheDocument();
            expect(screen.queryByText('Patient 11')).not.toBeInTheDocument();

            fireEvent.click(screen.getByTestId('paged-table-pagination-next'));
            expect(screen.getByTestId('paged-table-pagination-summary')).toHaveTextContent(
                'Showing 11–15 of 15 invoices'
            );
            expect(screen.getByText('Patient 11')).toBeInTheDocument();
        });
    });

    describe('TablePagination', () => {
        it('computes clean 7-slot pagination ranges with ellipses', () => {
            expect(buildPaginationRange(1, 5)).toEqual([1, 2, 3, 4, 5]);
            expect(buildPaginationRange(1, 20)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 20]);
            expect(buildPaginationRange(10, 20)).toEqual([1, 'ellipsis', 9, 10, 11, 'ellipsis', 20]);
            expect(buildPaginationRange(19, 20)).toEqual([1, 'ellipsis', 16, 17, 18, 19, 20]);
        });

        it('renders Showing X–Y of Z records, enforces boundary states, and calls Inertia router.get', () => {
            render(
                <TablePagination
                    meta={{
                        current_page: 1,
                        last_page: 5,
                        per_page: 25,
                        total: 112,
                        from: 1,
                        to: 25,
                    }}
                    inertia={{
                        url: '/app/patients',
                        params: { search: 'santos', status: '', branch_id: 2 },
                    }}
                    testId="patients-pager"
                />
            );

            const nav = screen.getByTestId('patients-pager');
            expect(nav).toHaveClass('pagination-container', 'print:hidden');
            expect(screen.getByTestId('patients-pager-summary')).toHaveTextContent(
                'Showing 1–25 of 112 records'
            );
            expect(screen.getByTestId('patients-pager-prev')).toBeDisabled();
            expect(screen.getByTestId('patients-pager-next')).toBeEnabled();

            // Check default [10, 25, 50, 100] selector options
            const select = screen.getByTestId('patients-pager-page-size') as HTMLSelectElement;
            const optionValues = Array.from(select.options).map((o) => Number(o.value));
            expect(optionValues).toEqual([10, 25, 50, 100]);

            // Clicking Next navigates via Inertia router.get preserving state/scroll and stripping empty params
            fireEvent.click(screen.getByTestId('patients-pager-next'));
            expect(routerGetMock).toHaveBeenCalledWith(
                '/app/patients',
                { search: 'santos', branch_id: 2, page: 2, per_page: 25 },
                { preserveState: true, preserveScroll: true, replace: false }
            );

            // Changing page size resets page to 1
            fireEvent.change(select, { target: { value: '50' } });
            expect(routerGetMock).toHaveBeenLastCalledWith(
                '/app/patients',
                { search: 'santos', branch_id: 2, page: 1, per_page: 50 },
                { preserveState: true, preserveScroll: true, replace: false }
            );
        });
    });

    describe('TableToolbar', () => {
        it('supports debounced search, instant Enter submit, clear button, filters, badges, date range, and reset', () => {
            vi.useFakeTimers();
            const onSearchChange = vi.fn();
            const onSearchSubmit = vi.fn();
            const onStatusChange = vi.fn();
            const onBadgeClick = vi.fn();
            const onFromChange = vi.fn();
            const onToChange = vi.fn();
            const onReset = vi.fn();

            render(
                <TableToolbar
                    search={{
                        value: '',
                        onChange: onSearchChange,
                        onSubmit: onSearchSubmit,
                        debounceMs: 300,
                        placeholder: 'Search patients...',
                        testId: 'toolbar-search',
                    }}
                    filters={[
                        {
                            key: 'status',
                            label: 'Status filter',
                            value: 'all',
                            onChange: onStatusChange,
                            options: [
                                { value: 'all', label: 'All statuses' },
                                { value: 'active', label: 'Active' },
                            ],
                            testId: 'toolbar-status',
                        },
                    ]}
                    filterBadges={[
                        {
                            key: 'overdue',
                            label: 'Overdue',
                            count: 4,
                            active: true,
                            tone: 'danger',
                            onClick: onBadgeClick,
                            testId: 'badge-overdue',
                        },
                    ]}
                    dateRange={{
                        from: '2026-11-01',
                        to: '2026-11-19',
                        onFromChange,
                        onToChange,
                        testId: 'toolbar-dates',
                    }}
                    hasActiveFilters
                    onResetFilters={onReset}
                    testId="main-toolbar"
                />
            );

            const toolbar = screen.getByTestId('main-toolbar');
            expect(toolbar).toHaveClass('table-toolbar', 'print:hidden');

            const input = screen.getByTestId('toolbar-search');
            fireEvent.change(input, { target: { value: 'reyes' } });
            expect(onSearchChange).not.toHaveBeenCalled();

            act(() => {
                vi.advanceTimersByTime(300);
            });
            expect(onSearchChange).toHaveBeenCalledWith('reyes');

            // Clear button triggers immediate empty update
            fireEvent.click(screen.getByTestId('toolbar-search-clear'));
            expect(onSearchChange).toHaveBeenLastCalledWith('');
            expect(onSearchSubmit).toHaveBeenLastCalledWith('');

            // Filter select & badge & date range & reset
            fireEvent.change(screen.getByTestId('toolbar-status'), { target: { value: 'active' } });
            expect(onStatusChange).toHaveBeenCalledWith('active');

            const badge = screen.getByTestId('badge-overdue');
            expect(badge).toHaveAttribute('aria-pressed', 'true');
            fireEvent.click(badge);
            expect(onBadgeClick).toHaveBeenCalledTimes(1);

            fireEvent.change(screen.getByTestId('toolbar-dates-from'), { target: { value: '2026-11-05' } });
            expect(onFromChange).toHaveBeenCalledWith('2026-11-05');

            fireEvent.click(screen.getByTestId('main-toolbar-reset'));
            expect(onReset).toHaveBeenCalledTimes(1);
        });
    });

    describe('RowActionMenu & ConfirmDialog', () => {
        it('omits trigger when all actions are hidden and prevents row click propagation', () => {
            const onRowClick = vi.fn();
            const { rerender } = render(
                <div onClick={onRowClick}>
                    <RowActionMenu
                        label="Hidden actions"
                        actions={[{ key: 'a', label: 'Hidden', hidden: true }]}
                        testId="row-menu"
                    />
                </div>
            );
            expect(screen.queryByTestId('row-menu')).not.toBeInTheDocument();

            rerender(
                <div onClick={onRowClick}>
                    <RowActionMenu
                        label="Invoice actions"
                        actions={[{ key: 'void', label: 'Void invoice', destructive: true }]}
                        testId="row-menu"
                    />
                </div>
            );
            const trigger = screen.getByTestId('row-menu');
            fireEvent.click(trigger);
            expect(onRowClick).not.toHaveBeenCalled();
        });

        it('renders ConfirmDialog and disables actions while busy', () => {
            const onConfirm = vi.fn();
            const onOpenChange = vi.fn();
            const { rerender } = render(
                <ConfirmDialog
                    open
                    onOpenChange={onOpenChange}
                    title="Void invoice?"
                    description="This action permanently voids INV-2026-001."
                    confirmLabel="Void Invoice"
                    destructive
                    onConfirm={onConfirm}
                    testId="void-confirm"
                />
            );

            expect(screen.getByTestId('void-confirm')).toHaveTextContent('Void invoice?');
            fireEvent.click(screen.getByTestId('void-confirm-confirm'));
            expect(onConfirm).toHaveBeenCalledTimes(1);

            rerender(
                <ConfirmDialog
                    open
                    onOpenChange={onOpenChange}
                    title="Void invoice?"
                    description="This action permanently voids INV-2026-001."
                    confirmLabel="Void Invoice"
                    busyLabel="Voiding…"
                    destructive
                    busy
                    onConfirm={onConfirm}
                    testId="void-confirm"
                />
            );
            expect(screen.getByTestId('void-confirm-confirm')).toBeDisabled();
            expect(screen.getByTestId('void-confirm-confirm')).toHaveTextContent('Voiding…');
            expect(screen.getByTestId('void-confirm-cancel')).toBeDisabled();
        });
    });
});
