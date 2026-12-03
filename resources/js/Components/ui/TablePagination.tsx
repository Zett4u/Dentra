import { useId, useMemo } from 'react';
import { router } from '@inertiajs/react';
import type { Table } from '@tanstack/react-table';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export interface LaravelPaginationMeta {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from?: number | null;
    to?: number | null;
}

export interface TablePaginationInertiaConfig {
    /** Route URL to navigate to via Inertia `router.get`. */
    url: string;
    /** Additional query parameters (e.g. search, status, date filters) to preserve across page changes. */
    params?: Record<string, string | number | boolean | null | undefined>;
    /** Query parameter name for page number (default: "page"). */
    pageParam?: string;
    /** Query parameter name for rows per page (default: "per_page"). */
    perPageParam?: string;
    /** Optional partial reload prop keys. */
    only?: string[];
    preserveState?: boolean;
    preserveScroll?: boolean;
    replace?: boolean;
}

export interface TablePaginationProps<T = unknown> {
    /** 1-based current page number. Optional when `meta` or `table` is provided. */
    currentPage?: number;
    /** Total number of pages. Derived automatically from `totalItems` and `pageSize` when omitted. */
    totalPages?: number;
    /** Total matching records across all pages. */
    totalItems?: number;
    /** Current rows per page. */
    pageSize?: number;
    /** Available rows-per-page options (default: [10, 25, 50, 100]). */
    pageSizeOptions?: readonly number[];
    /** Direct Laravel LengthAwarePaginator metadata adapter. */
    meta?: LaravelPaginationMeta | null;
    /** Optional TanStack Table instance for automatic pagination binding. */
    table?: Table<T>;
    /** Optional Inertia router integration for server-paginated tables. */
    inertia?: TablePaginationInertiaConfig;
    /** Callback fired when page changes (1-based). */
    onPageChange?: (page: number) => void;
    /** Callback fired when rows per page changes (resets to page 1 automatically for Inertia/TanStack). */
    onPageSizeChange?: (pageSize: number) => void;
    /** Hide rows-per-page selector even when a size handler is available. */
    hidePageSizeSelector?: boolean;
    isLoading?: boolean;
    /** Label used in "Showing X–Y of Z {itemLabel}" (default: "records"). */
    itemLabel?: string;
    /** When true (default), renders as a border-top footer inside a table card; when false, renders standalone card chrome. */
    embedded?: boolean;
    className?: string;
    testId?: string;
}

function buildCleanQuery(
    params: Record<string, string | number | boolean | null | undefined>
): Record<string, string | number | boolean> {
    const cleaned: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        cleaned[key] = value;
    }
    return cleaned;
}

/** Generate a deterministic 7-slot sliding window of page numbers and ellipses. */
export function buildPaginationRange(currentPage: number, totalPages: number): (number | 'ellipsis')[] {
    const safeTotal = Math.max(1, totalPages);
    const safeCurrent = Math.min(Math.max(1, currentPage), safeTotal);

    if (safeTotal <= 7) {
        return Array.from({ length: safeTotal }, (_, i) => i + 1);
    }

    if (safeCurrent <= 4) {
        return [1, 2, 3, 4, 5, 'ellipsis', safeTotal];
    }

    if (safeCurrent >= safeTotal - 3) {
        return [1, 'ellipsis', safeTotal - 4, safeTotal - 3, safeTotal - 2, safeTotal - 1, safeTotal];
    }

    return [1, 'ellipsis', safeCurrent - 1, safeCurrent, safeCurrent + 1, 'ellipsis', safeTotal];
}

/**
 * Standardized DENTRA V2 table pagination bar:
 * - "Showing X–Y of Z records" with tabular numbers
 * - Rows per page selector: [10, 25, 50, 100]
 * - Stepper: Previous, 1, 2, 3 … Next with boundary disabled states
 * - Works seamlessly with Inertia router, Laravel paginators, TanStack Table, or controlled callbacks
 */
export function TablePagination<T = unknown>({
    currentPage: currentPageProp,
    totalPages: totalPagesProp,
    totalItems: totalItemsProp,
    pageSize: pageSizeProp,
    pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
    meta,
    table,
    inertia,
    onPageChange,
    onPageSizeChange,
    hidePageSizeSelector = false,
    isLoading = false,
    itemLabel = 'records',
    embedded = true,
    className = '',
    testId,
}: TablePaginationProps<T>) {
    const pageSizeSelectId = useId();

    const tablePagination = table?.getState().pagination;

    const resolvedPageSize = Math.max(
        1,
        pageSizeProp ?? meta?.per_page ?? tablePagination?.pageSize ?? 25
    );

    const resolvedTotalItems = Math.max(
        0,
        totalItemsProp ?? meta?.total ?? (table ? table.getFilteredRowModel().rows.length : 0)
    );

    const resolvedTotalPages = Math.max(
        1,
        totalPagesProp ??
            meta?.last_page ??
            (table && table.getPageCount() > 0
                ? table.getPageCount()
                : Math.ceil(resolvedTotalItems / resolvedPageSize))
    );

    const resolvedCurrentPage = Math.min(
        Math.max(
            1,
            currentPageProp ??
                meta?.current_page ??
                (tablePagination ? tablePagination.pageIndex + 1 : 1)
        ),
        resolvedTotalPages
    );

    const isFirstPage = resolvedCurrentPage <= 1;
    const isLastPage = resolvedCurrentPage >= resolvedTotalPages;

    const startItem =
        resolvedTotalItems === 0
            ? 0
            : meta?.from != null && currentPageProp === undefined && totalItemsProp === undefined
              ? meta.from
              : Math.min((resolvedCurrentPage - 1) * resolvedPageSize + 1, resolvedTotalItems);

    const endItem =
        resolvedTotalItems === 0
            ? 0
            : meta?.to != null && currentPageProp === undefined && totalItemsProp === undefined
              ? meta.to
              : Math.min(resolvedCurrentPage * resolvedPageSize, resolvedTotalItems);

    const normalizedPageSizeOptions = useMemo(() => {
        const set = new Set<number>(pageSizeOptions);
        set.add(resolvedPageSize);
        return Array.from(set).sort((a, b) => a - b);
    }, [pageSizeOptions, resolvedPageSize]);

    const pages = useMemo(
        () => buildPaginationRange(resolvedCurrentPage, resolvedTotalPages),
        [resolvedCurrentPage, resolvedTotalPages]
    );

    const navigateInertia = (nextPage: number, nextPerPage: number) => {
        if (!inertia) return;
        const pageParam = inertia.pageParam ?? 'page';
        const perPageParam = inertia.perPageParam ?? 'per_page';
        const query = buildCleanQuery({
            ...(inertia.params ?? {}),
            [pageParam]: nextPage,
            [perPageParam]: nextPerPage,
        });

        router.get(inertia.url, query, {
            preserveState: inertia.preserveState ?? true,
            preserveScroll: inertia.preserveScroll ?? true,
            replace: inertia.replace ?? false,
            ...(inertia.only ? { only: inertia.only } : {}),
        });
    };

    const handlePageChange = (nextPage: number) => {
        const clamped = Math.min(Math.max(1, nextPage), resolvedTotalPages);
        if (clamped === resolvedCurrentPage || isLoading) return;

        if (onPageChange) {
            onPageChange(clamped);
        } else if (inertia) {
            navigateInertia(clamped, resolvedPageSize);
        } else if (table) {
            table.setPageIndex(clamped - 1);
        }
    };

    const handlePageSizeChange = (nextSize: number) => {
        if (nextSize === resolvedPageSize || isLoading) return;

        if (onPageSizeChange) {
            onPageSizeChange(nextSize);
        } else if (inertia) {
            navigateInertia(1, nextSize);
        } else if (table) {
            table.setPageSize(nextSize);
            table.setPageIndex(0);
        }
    };

    const showPageSizeSelector =
        !hidePageSizeSelector && Boolean(onPageSizeChange || inertia || table);

    const containerChrome = embedded
        ? 'border-t border-slate-200 bg-slate-50/70 px-4 py-3 sm:px-6'
        : 'rounded-xl border border-slate-200 bg-white px-4 py-3 sm:px-6 shadow-xs';

    return (
        <nav
            role="navigation"
            aria-label="Table pagination"
            data-testid={testId}
            className={`pagination-container print:hidden flex w-full max-w-full min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between select-none text-xs text-slate-600 ${containerChrome} ${className}`}
        >
            {/* Left: Record range summary & rows per page selector */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:justify-start">
                <p
                    className="font-sans text-xs text-slate-600 tabular-nums"
                    data-testid={testId ? `${testId}-summary` : undefined}
                >
                    {resolvedTotalItems === 0 ? (
                        <>
                            Showing <span className="font-semibold text-slate-900">0</span> of{' '}
                            <span className="font-semibold text-slate-900">0</span> {itemLabel}
                        </>
                    ) : (
                        <>
                            Showing{' '}
                            <span className="font-semibold text-slate-900">
                                {startItem.toLocaleString()}–{endItem.toLocaleString()}
                            </span>{' '}
                            of{' '}
                            <span className="font-semibold text-slate-900">
                                {resolvedTotalItems.toLocaleString()}
                            </span>{' '}
                            {itemLabel}
                        </>
                    )}
                </p>

                {showPageSizeSelector && (
                    <div className="flex items-center gap-2 sm:border-l sm:border-slate-200 sm:pl-4">
                        <label
                            htmlFor={pageSizeSelectId}
                            className="whitespace-nowrap text-xs text-slate-500"
                        >
                            Rows per page
                        </label>
                        <select
                            id={pageSizeSelectId}
                            value={resolvedPageSize}
                            onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                            disabled={isLoading}
                            aria-label="Rows per page"
                            data-testid={testId ? `${testId}-page-size` : undefined}
                            className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:border-slate-300 focus-visible:border-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {normalizedPageSizeOptions.map((size) => (
                                <option key={size} value={size}>
                                    {size}
                                </option>
                            ))}
                        </select>
                    </div>
                )}
            </div>

            {/* Right: Stepper controls (On mobile, Next is positioned next to Previous on the left to avoid FAB overlap) */}
            <div className="flex items-center gap-1.5 justify-start sm:justify-end">
                <button
                    type="button"
                    onClick={() => handlePageChange(resolvedCurrentPage - 1)}
                    disabled={isFirstPage || isLoading}
                    aria-label="Previous page"
                    data-testid={testId ? `${testId}-prev` : undefined}
                    className="order-1 inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-white disabled:hover:text-slate-700"
                >
                    <i className="bi bi-chevron-left text-[11px]" aria-hidden="true" />
                    <span>Previous</span>
                </button>

                <button
                    type="button"
                    onClick={() => handlePageChange(resolvedCurrentPage + 1)}
                    disabled={isLastPage || isLoading}
                    aria-label="Next page"
                    data-testid={testId ? `${testId}-next` : undefined}
                    className="order-2 sm:order-last inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-white disabled:hover:text-slate-700"
                >
                    <span>Next</span>
                    <i className="bi bi-chevron-right text-[11px]" aria-hidden="true" />
                </button>

                {/* Mobile compact page indicator */}
                <span className="order-3 px-2 text-xs font-medium text-slate-700 tabular-nums sm:hidden">
                    Page {resolvedCurrentPage} of {resolvedTotalPages}
                </span>

                {/* Desktop numbered stepper */}
                <div className="order-4 sm:order-2 mx-1 hidden items-center gap-1 sm:flex">
                    {pages.map((entry, idx) => {
                        if (entry === 'ellipsis') {
                            return (
                                <span
                                    key={`ellipsis-${idx}`}
                                    aria-hidden="true"
                                    className="inline-flex h-8 w-7 items-center justify-center text-xs text-slate-400"
                                >
                                    …
                                </span>
                            );
                        }

                        const isActive = entry === resolvedCurrentPage;
                        return (
                            <button
                                key={entry}
                                type="button"
                                onClick={() => handlePageChange(entry)}
                                disabled={isLoading}
                                aria-current={isActive ? 'page' : undefined}
                                aria-label={`Page ${entry}`}
                                data-testid={testId ? `${testId}-page-${entry}` : undefined}
                                className={`inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg border px-2 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-50 ${
                                    isActive
                                        ? 'border-[#122a50] bg-[#122a50] text-white shadow-2xs'
                                        : 'border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-100 hover:text-[#122a50]'
                                }`}
                            >
                                {entry}
                            </button>
                        );
                    })}
                </div>
            </div>
        </nav>
    );
}
