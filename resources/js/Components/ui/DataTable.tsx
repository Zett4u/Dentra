import React, { useMemo, useState } from 'react';
import {
    flexRender,
    getCoreRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    useReactTable,
    type ColumnDef,
    type OnChangeFn,
    type PaginationState,
    type SortingState,
} from '@tanstack/react-table';
import { TablePagination, DEFAULT_PAGE_SIZE_OPTIONS } from './TablePagination';

export type DataTableAlign = 'left' | 'center' | 'right';

/**
 * Semantic column kinds enforcing DENTRA V2 alignment and typographic standards:
 * - `text`: Names, descriptions, notes -> left-aligned
 * - `date` / `datetime`: Dates and timestamps -> left-aligned, tabular-nums
 * - `currency`: Monetary amounts -> right-aligned, font-sans tabular-nums
 * - `number`: Quantities / counts -> right-aligned, font-sans tabular-nums
 * - `status`: Status badges -> centered
 * - `actions`: Row actions -> end-aligned (right)
 */
export type DataTableColumnKind =
    | 'text'
    | 'date'
    | 'datetime'
    | 'currency'
    | 'number'
    | 'status'
    | 'actions';

export type DataTableDensity = 'comfortable' | 'compact';

export interface DataTableColumn<T> {
    key: string;
    header: React.ReactNode;
    render: (row: T, index: number) => React.ReactNode;
    /** Applied to both th and td. */
    className?: string;
    /** Applied only to th. */
    headerClassName?: string;
    /** Applied only to td. */
    cellClassName?: string;
    /** Semantic column kind (sets canonical alignment & numeric/whitespace formatting). */
    kind?: DataTableColumnKind;
    /** Explicit alignment override. When omitted, derived from `kind` (default: 'left'). */
    align?: DataTableAlign;
    /** Prevent line wrapping in the cell. */
    nowrap?: boolean;
    /** Provide to make the column sortable (client-side on current dataset, or server-side with manualSorting). */
    sortValue?: (row: T) => string | number | null | undefined;
}

export interface DataTableErrorState {
    title: string;
    message: string;
    code?: string;
    retryLabel?: string;
    onRetry?: () => void;
}

export interface DataTableEmptyState {
    title: string;
    description: string;
    /** Bootstrap Icons class, e.g. 'bi-inbox' or 'bi-receipt'. */
    icon?: string;
    actionLabel?: string;
    onAction?: () => void;
    actionDisabled?: boolean;
    secondaryActionLabel?: string;
    onSecondaryAction?: () => void;
}

export interface DataTableClientPaginationConfig {
    initialPageSize?: number;
    pageSizeOptions?: readonly number[];
    itemLabel?: string;
}

export interface DataTableProps<T> {
    caption: string;
    columns: DataTableColumn<T>[];
    data: T[];
    getRowKey: (row: T) => string;
    onRowClick?: (row: T) => void;
    selectedRowKey?: string | null;
    rowClassName?: (row: T) => string;
    getRowTestId?: (row: T) => string | undefined;
    isLoading?: boolean;
    loadingRows?: number;
    error?: DataTableErrorState | null;
    emptyState?: DataTableEmptyState;
    /** Optional toolbar rendered inside the top of the table card (stays visible across empty/loading/error states). */
    toolbar?: React.ReactNode;
    /** Optional pagination footer (e.g. `<TablePagination ... />`). */
    pagination?: React.ReactNode;
    /** Enables built-in TanStack Table client-side pagination rendered via `TablePagination`. */
    clientPagination?: boolean | DataTableClientPaginationConfig;
    /** Optional summary footer bar. */
    footerSummary?: React.ReactNode;
    /** Controlled sorting state (for server-side or persisted sorting). */
    sorting?: SortingState;
    onSortingChange?: (sorting: SortingState) => void;
    manualSorting?: boolean;
    /** Density presets: comfortable (px-4 py-3 sm:px-6 sm:py-3.5) or compact. */
    density?: DataTableDensity;
    stickyHeader?: boolean;
    stickyFirstColumn?: boolean;
    /** When provided, rows render as cards below the `md` breakpoint instead of a table. */
    mobileCard?: (row: T) => React.ReactNode;
    className?: string;
    tableClassName?: string;
    tableLayout?: 'auto' | 'fixed';
    testId?: string;
}

const KIND_DEFAULT_ALIGN: Record<DataTableColumnKind, DataTableAlign> = {
    text: 'left',
    date: 'left',
    datetime: 'left',
    currency: 'right',
    number: 'right',
    status: 'center',
    actions: 'center',
};

const KIND_CELL_CLASSES: Record<DataTableColumnKind, string> = {
    text: '',
    date: 'whitespace-nowrap font-sans tabular-nums text-slate-600',
    datetime: 'whitespace-nowrap font-sans tabular-nums text-slate-600',
    currency: 'whitespace-nowrap font-sans tabular-nums font-medium text-slate-900',
    number: 'whitespace-nowrap font-sans tabular-nums text-slate-800',
    status: 'whitespace-nowrap',
    actions: 'whitespace-nowrap w-px',
};

const ALIGN_CLASSES: Record<DataTableAlign, string> = {
    left: 'text-left',
    center: 'text-center',
    right: 'text-right',
};

const SORT_BUTTON_ALIGN_CLASSES: Record<DataTableAlign, string> = {
    left: 'justify-start',
    center: 'justify-center',
    right: 'justify-end flex-row-reverse',
};

const SKELETON_ALIGN_CLASSES: Record<DataTableAlign, string> = {
    left: 'mr-auto',
    center: 'mx-auto',
    right: 'ml-auto',
};

const DENSITY_CELL_PADDING: Record<DataTableDensity, string> = {
    comfortable: 'px-4 py-3 sm:px-6 sm:py-3.5',
    compact: 'px-2.5 py-2 sm:px-3 sm:py-2.5',
};

const INTERACTIVE_ROW_TARGET_SELECTOR =
    'a, button, input, select, textarea, label, [role="button"], [role="menuitem"], [data-row-click-ignore="true"]';

/** Resolve the canonical alignment for a DataTable column based on explicit `align` or semantic `kind`. */
export function resolveColumnAlign<T>(col: Pick<DataTableColumn<T>, 'align' | 'kind'>): DataTableAlign {
    if (col.align) return col.align;
    if (col.kind) return KIND_DEFAULT_ALIGN[col.kind];
    return 'left';
}

export function DataTable<T>({
    caption,
    columns,
    data,
    getRowKey,
    onRowClick,
    selectedRowKey = null,
    rowClassName,
    getRowTestId,
    isLoading = false,
    loadingRows = 5,
    error = null,
    emptyState,
    toolbar,
    pagination,
    clientPagination = false,
    footerSummary,
    sorting: controlledSorting,
    onSortingChange: controlledOnSortingChange,
    manualSorting = false,
    density = 'comfortable',
    stickyHeader = false,
    stickyFirstColumn = false,
    mobileCard,
    className = '',
    tableClassName = '',
    tableLayout = 'auto',
    testId,
}: DataTableProps<T>) {
    const tableContainerRef = React.useRef<HTMLDivElement | null>(null);
    const [internalSorting, setInternalSorting] = useState<SortingState>([]);
    const sorting = controlledSorting ?? internalSorting;

    const handleSortingChange: OnChangeFn<SortingState> = (updater) => {
        const next = typeof updater === 'function' ? updater(sorting) : updater;
        if (controlledOnSortingChange) {
            controlledOnSortingChange(next);
        } else {
            setInternalSorting(next);
        }
    };

    const clientPaginationConfig: DataTableClientPaginationConfig | null =
        clientPagination === true
            ? {}
            : clientPagination === false
              ? null
              : clientPagination;

    const [paginationState, setPaginationState] = useState<PaginationState>({
        pageIndex: 0,
        pageSize: clientPaginationConfig?.initialPageSize ?? 25,
    });

    const defs = useMemo<ColumnDef<T>[]>(
        () =>
            columns.map(
                (col): ColumnDef<T> => ({
                    id: col.key,
                    header: () => col.header,
                    accessorFn: col.sortValue ? (row: T) => col.sortValue!(row) ?? '' : () => null,
                    enableSorting: Boolean(col.sortValue),
                    cell: (ctx) => col.render(ctx.row.original, ctx.row.index),
                })
            ),
        [columns]
    );

    const table = useReactTable<T>({
        data,
        columns: defs,
        state: {
            sorting,
            ...(clientPaginationConfig ? { pagination: paginationState } : {}),
        },
        onSortingChange: handleSortingChange,
        ...(clientPaginationConfig ? { onPaginationChange: setPaginationState } : {}),
        manualSorting,
        getCoreRowModel: getCoreRowModel(),
        ...(manualSorting ? {} : { getSortedRowModel: getSortedRowModel() }),
        ...(clientPaginationConfig ? { getPaginationRowModel: getPaginationRowModel() } : {}),
        getRowId: (row) => getRowKey(row),
    });

    const colByKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
    const cellPadding = DENSITY_CELL_PADDING[density];
    const rows = table.getRowModel().rows;

    React.useEffect(() => {
        if (tableContainerRef.current) {
            tableContainerRef.current.scrollLeft = 0;
        }
    }, [data, sorting]);

    const handleRowActivate = (event: React.MouseEvent<HTMLTableRowElement>, row: T) => {
        if (!onRowClick) return;
        const target = event.target as HTMLElement | null;
        if (target && target.closest(INTERACTIVE_ROW_TARGET_SELECTOR)) {
            return;
        }
        onRowClick(row);
    };

    const renderStateBody = () => {
        if (isLoading) {
            return (
                <div
                    role="status"
                    aria-busy="true"
                    aria-label={`Loading ${caption}`}
                    data-testid={testId ? `${testId}-loading` : undefined}
                    className="w-full max-w-full overflow-x-auto overscroll-x-contain"
                >
                    <span className="sr-only">Loading {caption}</span>
                    <table className={`w-full min-w-full border-collapse text-sm ${tableLayout === 'fixed' ? 'table-fixed' : ''} ${tableClassName}`}>
                        <thead className="border-b border-slate-200 bg-slate-50/90">
                            <tr>
                                {columns.map((col) => {
                                    const align = resolveColumnAlign(col);
                                    return (
                                        <th
                                            key={col.key}
                                            scope="col"
                                            className={`${cellPadding} whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-[#122a50]/75 ${ALIGN_CLASSES[align]} ${col.className ?? ''} ${col.headerClassName ?? ''}`}
                                        >
                                            {col.header}
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                            {Array.from({ length: Math.max(1, loadingRows) }).map((_, rowIdx) => (
                                <tr key={rowIdx} className="h-[52px]">
                                    {columns.map((col, colIdx) => {
                                        const align = resolveColumnAlign(col);
                                        const widthClass =
                                            col.kind === 'actions'
                                                ? 'w-9'
                                                : col.kind === 'status'
                                                  ? 'w-20 rounded-full'
                                                  : col.kind === 'currency' || col.kind === 'number'
                                                    ? 'w-16'
                                                    : colIdx === 0
                                                      ? 'w-36'
                                                      : 'w-24';

                                        return (
                                            <td
                                                key={col.key}
                                                className={`${cellPadding} align-middle ${ALIGN_CLASSES[align]}`}
                                            >
                                                <div
                                                    className={`h-4 rounded bg-slate-200/80 animate-pulse motion-reduce:animate-none ${widthClass} ${SKELETON_ALIGN_CLASSES[align]}`}
                                                />
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        }

        if (error) {
            return (
                <div
                    role="alert"
                    data-testid={testId ? `${testId}-error` : undefined}
                    className="flex flex-col items-center justify-center px-6 py-12 text-center"
                >
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-200/80">
                        <i className="bi bi-exclamation-triangle-fill text-lg" aria-hidden="true" />
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <h3 className="text-base font-semibold text-slate-900">{error.title}</h3>
                        {error.code && (
                            <code className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-xs text-rose-800">
                                {error.code}
                            </code>
                        )}
                    </div>
                    <p className="mt-1.5 max-w-md text-sm text-slate-600">{error.message}</p>
                    {error.onRetry && (
                        <div className="mt-5">
                            <button
                                type="button"
                                onClick={error.onRetry}
                                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#122a50] shadow-2xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                            >
                                <i className="bi bi-arrow-clockwise text-sm" aria-hidden="true" />
                                <span>{error.retryLabel ?? 'Retry Request'}</span>
                            </button>
                        </div>
                    )}
                </div>
            );
        }

        if (data.length === 0) {
            return (
                <div
                    role="status"
                    data-testid={testId ? `${testId}-empty` : undefined}
                    className="flex flex-col items-center justify-center px-6 py-12 text-center"
                >
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500 ring-1 ring-slate-200/80">
                        <i className={`bi ${emptyState?.icon ?? 'bi-inbox'} text-xl`} aria-hidden="true" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-[#122a50]">
                        {emptyState?.title ?? 'No matching records found'}
                    </h3>
                    <p className="mt-1.5 max-w-md text-sm text-slate-500">
                        {emptyState?.description ??
                            'Try adjusting your search or filter criteria, or add a new record.'}
                    </p>
                    {(emptyState?.actionLabel || emptyState?.secondaryActionLabel) && (
                        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                            {emptyState.secondaryActionLabel && emptyState.onSecondaryAction && (
                                <button
                                    type="button"
                                    onClick={emptyState.onSecondaryAction}
                                    className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                                >
                                    {emptyState.secondaryActionLabel}
                                </button>
                            )}
                            {emptyState.actionLabel && emptyState.onAction && (
                                <button
                                    type="button"
                                    disabled={emptyState.actionDisabled}
                                    onClick={emptyState.onAction}
                                    className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl bg-[#122a50] px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#0e2238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {emptyState.actionLabel}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            );
        }

        return (
            <>
                {mobileCard && (
                    <ul className="divide-y divide-slate-100 md:hidden" aria-label={caption}>
                        {rows.map((r) => (
                            <li key={r.id} className="p-4">
                                {mobileCard(r.original)}
                            </li>
                        ))}
                    </ul>
                )}

                <div
                    ref={tableContainerRef}
                    className={`w-full max-w-full overflow-x-auto overscroll-x-contain ${
                        mobileCard ? 'hidden md:block' : ''
                    }`}
                >
                    <table className={`w-full min-w-full ${stickyFirstColumn ? 'border-separate border-spacing-0' : 'border-collapse'} text-left text-sm ${tableLayout === 'fixed' ? 'table-fixed' : ''} ${tableClassName}`}>
                        <caption className="sr-only">{caption}</caption>
                        <thead
                            className={`border-b border-slate-200 bg-slate-50/90 ${
                                stickyHeader ? 'sticky top-0 z-10 backdrop-blur-xs' : ''
                            }`}
                        >
                            {table.getHeaderGroups().map((hg) => (
                                <tr key={hg.id}>
                                    {hg.headers.map((h, hIdx) => {
                                        const col = colByKey.get(h.column.id);
                                        if (!col) return null;
                                        const align = resolveColumnAlign(col);
                                        const sorted = h.column.getIsSorted();
                                        const canSort = h.column.getCanSort();
                                        const isFirstCol = stickyFirstColumn && hIdx === 0;
                                        const stickyClass = isFirstCol
                                            ? 'sticky left-0 z-30 bg-slate-50 border-r border-b border-slate-200 shadow-[1px_0_0_0_#e2e8f0]'
                                            : stickyFirstColumn ? 'border-b border-slate-200' : '';

                                        return (
                                            <th
                                                key={h.id}
                                                scope="col"
                                                aria-sort={
                                                    sorted === 'asc'
                                                        ? 'ascending'
                                                        : sorted === 'desc'
                                                          ? 'descending'
                                                          : undefined
                                                }
                                                className={`${cellPadding} whitespace-nowrap select-none text-[11px] font-semibold uppercase tracking-wider text-[#122a50]/80 ${ALIGN_CLASSES[align]} ${
                                                    col.kind === 'actions' ? `${tableLayout !== 'fixed' ? 'w-px ' : ''}print:hidden` : ''
                                                } ${stickyClass} ${col.className ?? ''} ${col.headerClassName ?? ''}`}
                                            >
                                                {canSort ? (
                                                    <button
                                                        type="button"
                                                        onClick={h.column.getToggleSortingHandler()}
                                                        className={`inline-flex w-full cursor-pointer items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#122a50]/80 transition-colors hover:text-[#122a50] focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] ${SORT_BUTTON_ALIGN_CLASSES[align]}`}
                                                    >
                                                        <span>
                                                            {flexRender(h.column.columnDef.header, h.getContext())}
                                                        </span>
                                                        <i
                                                            className={`bi ${
                                                                sorted === 'asc'
                                                                    ? 'bi-arrow-up text-[#122a50]'
                                                                    : sorted === 'desc'
                                                                      ? 'bi-arrow-down text-[#122a50]'
                                                                      : 'bi-arrow-down-up text-slate-400'
                                                            } text-[11px]`}
                                                            aria-hidden="true"
                                                        />
                                                    </button>
                                                ) : (
                                                    flexRender(h.column.columnDef.header, h.getContext())
                                                )}
                                            </th>
                                        );
                                    })}
                                </tr>
                            ))}
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white text-slate-800">
                            {rows.map((r) => {
                                const isInteractive = Boolean(onRowClick);
                                const isSelected = selectedRowKey !== null && r.id === selectedRowKey;
                                const extraRowClass = rowClassName ? rowClassName(r.original) : '';

                                return (
                                    <tr
                                        key={r.id}
                                        data-testid={getRowTestId ? getRowTestId(r.original) : undefined}
                                        tabIndex={isInteractive ? 0 : undefined}
                                        aria-selected={selectedRowKey !== null ? isSelected : undefined}
                                        onClick={
                                            isInteractive
                                                ? (e) => handleRowActivate(e, r.original)
                                                : undefined
                                        }
                                        onKeyDown={
                                            onRowClick
                                                ? (e) => {
                                                      if (e.target !== e.currentTarget) return;
                                                      if (e.key === 'Enter' || e.key === ' ') {
                                                          e.preventDefault();
                                                          onRowClick(r.original);
                                                      }
                                                  }
                                                : undefined
                                        }
                                        className={`min-h-[52px] transition-colors ${
                                            isSelected
                                                ? 'bg-[#122a50]/[0.05]'
                                                : isInteractive
                                                  ? 'cursor-pointer hover:bg-slate-50/90 focus-visible:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0d9488]'
                                                  : 'hover:bg-slate-50/70'
                                        } ${extraRowClass}`}
                                    >
                                        {r.getVisibleCells().map((cell, cIdx) => {
                                            const col = colByKey.get(cell.column.id);
                                            if (!col) return null;
                                            const align = resolveColumnAlign(col);
                                            const kindClass = col.kind ? KIND_CELL_CLASSES[col.kind] : '';
                                            const nowrapClass = col.nowrap ? 'whitespace-nowrap' : '';
                                            const isFirstCol = stickyFirstColumn && cIdx === 0;
                                            const stickyClass = isFirstCol
                                                ? 'sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-r border-b border-slate-200/80 shadow-[1px_0_0_0_#f1f5f9]'
                                                : stickyFirstColumn ? 'border-b border-slate-100' : '';

                                            return (
                                                <td
                                                    key={cell.id}
                                                    className={`${cellPadding} align-middle text-sm ${ALIGN_CLASSES[align]} ${kindClass} ${nowrapClass} ${
                                                        col.kind === 'actions' ? 'print:hidden' : ''
                                                    } ${stickyClass} ${col.className ?? ''} ${col.cellClassName ?? ''}`}
                                                >
                                                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </>
        );
    };

    const showDataFooter = !isLoading && !error && data.length > 0;

    return (
        <div
            data-testid={testId}
            className={`w-full max-w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs ${className}`}
        >
            {toolbar}
            {renderStateBody()}
            {showDataFooter && clientPaginationConfig && !pagination && (
                <TablePagination
                    table={table}
                    pageSizeOptions={
                        clientPaginationConfig.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS
                    }
                    itemLabel={clientPaginationConfig.itemLabel ?? 'records'}
                    embedded
                    testId={testId ? `${testId}-pagination` : undefined}
                />
            )}
            {showDataFooter && pagination}
            {showDataFooter && footerSummary && (
                <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 sm:px-6">
                    {footerSummary}
                </div>
            )}
        </div>
    );
}
