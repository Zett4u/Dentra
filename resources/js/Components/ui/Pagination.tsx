import React from 'react';

export interface PaginationProps {
    currentPage: number;
    totalPages: number;
    totalItems?: number;
    pageSize?: number;
    pageSizeOptions?: number[];
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
    isLoading?: boolean;
    className?: string;
    compact?: boolean;
    itemLabel?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
    currentPage,
    totalPages,
    totalItems,
    pageSize = 25,
    pageSizeOptions = [10, 25, 50, 100],
    onPageChange,
    onPageSizeChange,
    isLoading = false,
    className = '',
    compact = false,
    itemLabel = 'entries',
}) => {
    const effectiveTotalPages = Math.max(1, totalPages);
    const isFirstPage = currentPage <= 1;
    const isLastPage = currentPage >= effectiveTotalPages;

    const startItem = totalItems !== undefined && totalItems > 0
        ? Math.min((currentPage - 1) * pageSize + 1, totalItems)
        : 0;
    const endItem = totalItems !== undefined
        ? Math.min(currentPage * pageSize, totalItems)
        : 0;

    // Generate numbered pages with sliding window
    const getPageNumbers = (): (number | 'ellipsis')[] => {
        const pages: (number | 'ellipsis')[] = [];
        if (effectiveTotalPages <= 7) {
            for (let i = 1; i <= effectiveTotalPages; i++) {
                pages.push(i);
            }
        } else {
            pages.push(1);
            if (currentPage > 3) {
                pages.push('ellipsis');
            }
            const start = Math.max(2, currentPage - 1);
            const end = Math.min(effectiveTotalPages - 1, currentPage + 1);
            for (let i = start; i <= end; i++) {
                pages.push(i);
            }
            if (currentPage < effectiveTotalPages - 2) {
                pages.push('ellipsis');
            }
            pages.push(effectiveTotalPages);
        }
        return pages;
    };

    return (
        <nav
            role="navigation"
            aria-label="Pagination Navigation"
            className={`flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/50 select-none text-xs text-slate-500 transition-colors ${className}`}
        >
            {/* Left: Summary and Page Size Selector */}
            <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-start">
                <div className="flex items-center gap-1.5 text-xs text-slate-600 font-sans">
                    {totalItems !== undefined ? (
                        totalItems === 0 ? (
                            <span>No {itemLabel} found</span>
                        ) : (
                            <span>
                                Showing <strong className="font-bold text-slate-900">{startItem}</strong> to{' '}
                                <strong className="font-bold text-slate-900">{endItem}</strong> of{' '}
                                <strong className="font-bold text-slate-900">{totalItems}</strong> {itemLabel}
                            </span>
                        )
                    ) : (
                        <span>
                            Page <strong className="font-bold text-slate-900">{currentPage}</strong> of{' '}
                            <strong className="font-bold text-slate-900">{effectiveTotalPages}</strong>
                        </span>
                    )}
                </div>

                {onPageSizeChange && (
                    <div className="flex items-center gap-1.5 pl-2 sm:border-l border-slate-200">
                        <span className="text-[11px] text-slate-500 hidden md:inline whitespace-nowrap">
                            Rows per page:
                        </span>
                        <select
                            value={pageSize}
                            onChange={(e) => onPageSizeChange(Number(e.target.value))}
                            disabled={isLoading}
                            aria-label="Select rows per page"
                            className="text-xs font-semibold rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                        >
                            {pageSizeOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                    {opt}
                                </option>
                            ))}
                        </select>
                    </div>
                )}
            </div>

            {/* Right: Navigation Controls */}
            <div className="flex items-center gap-1">
                {/* First page button */}
                {!compact && effectiveTotalPages > 2 && (
                    <button
                        type="button"
                        onClick={() => onPageChange(1)}
                        disabled={isFirstPage || isLoading}
                        className="hidden sm:inline-flex w-7 h-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition shadow-2xs"
                        title="First page"
                        aria-label="Go to first page"
                    >
                        <i className="bi bi-chevron-double-left text-[11px]" />
                    </button>
                )}

                {/* Previous page button */}
                <button
                    type="button"
                    onClick={() => onPageChange(currentPage - 1)}
                    disabled={isFirstPage || isLoading}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none font-medium transition shadow-2xs"
                    title="Previous page"
                    aria-label="Go to previous page"
                >
                    <i className="bi bi-chevron-left text-[11px]" />
                    <span className="hidden md:inline text-[11px]">Previous</span>
                </button>

                {/* Mobile compact indicator */}
                <span className="sm:hidden px-2 py-0.5 text-xs font-medium text-slate-800">
                    {currentPage} / {effectiveTotalPages}
                </span>

                {/* Numbered buttons for desktop */}
                {!compact && (
                    <div className="hidden sm:flex items-center gap-1 mx-1">
                        {getPageNumbers().map((p, idx) => {
                            if (p === 'ellipsis') {
                                return (
                                    <span
                                        key={`ellipsis-${idx}`}
                                        className="w-7 h-7 flex items-center justify-center text-slate-400 text-xs"
                                    >
                                        …
                                    </span>
                                );
                            }
                            const isActive = p === currentPage;
                            return (
                                <button
                                    key={p}
                                    type="button"
                                    onClick={() => onPageChange(p)}
                                    disabled={isLoading}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`w-7 h-7 flex items-center justify-center rounded-lg text-xs font-bold transition shadow-2xs ${
                                        isActive
                                            ? 'bg-[#122a50] text-white'
                                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                                    }`}
                                    aria-label={`Go to page ${p}`}
                                >
                                    {p}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Next page button */}
                <button
                    type="button"
                    onClick={() => onPageChange(currentPage + 1)}
                    disabled={isLastPage || isLoading}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none font-medium transition shadow-2xs"
                    title="Next page"
                    aria-label="Go to next page"
                >
                    <span className="hidden md:inline text-[11px]">Next</span>
                    <i className="bi bi-chevron-right text-[11px]" />
                </button>

                {/* Last page button */}
                {!compact && effectiveTotalPages > 2 && (
                    <button
                        type="button"
                        onClick={() => onPageChange(effectiveTotalPages)}
                        disabled={isLastPage || isLoading}
                        className="hidden sm:inline-flex w-7 h-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition shadow-2xs"
                        title="Last page"
                        aria-label="Go to last page"
                    >
                        <i className="bi bi-chevron-double-right text-[11px]" />
                    </button>
                )}
            </div>
        </nav>
    );
};
