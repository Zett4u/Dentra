import React, { useEffect, useId, useRef, useState } from 'react';
import type { StatusTone } from './StatusBadge';

export interface TableToolbarSearchConfig {
    value: string;
    onChange: (value: string) => void;
    /** Optional submit handler invoked immediately on Enter or clear. */
    onSubmit?: (value: string) => void;
    placeholder?: string;
    label?: string;
    /** Debounce duration in ms for onChange (0 or omitted = instant updates). */
    debounceMs?: number;
    id?: string;
    disabled?: boolean;
    testId?: string;
}

export interface TableToolbarSelectOption {
    value: string;
    label: string;
}

export interface TableToolbarSelectFilter {
    key: string;
    label: string;
    value: string;
    options: TableToolbarSelectOption[];
    onChange: (value: string) => void;
    /** Optional placeholder / reset option prepended with value "". */
    allLabel?: string;
    disabled?: boolean;
    className?: string;
    testId?: string;
}

export interface TableToolbarFilterBadge {
    key: string;
    label: string;
    count?: number;
    active: boolean;
    onClick: () => void;
    tone?: StatusTone;
    disabled?: boolean;
    testId?: string;
    ariaLabel?: string;
}

export interface TableToolbarDateRange {
    from: string;
    to: string;
    onFromChange: (value: string) => void;
    onToChange: (value: string) => void;
    fromLabel?: string;
    toLabel?: string;
    min?: string;
    max?: string;
    disabled?: boolean;
    testId?: string;
}

export interface TableToolbarProps {
    search?: TableToolbarSearchConfig;
    filters?: TableToolbarSelectFilter[];
    filterBadges?: TableToolbarFilterBadge[];
    dateRange?: TableToolbarDateRange;
    /** Action buttons rendered at the end of the primary toolbar row. */
    actions?: React.ReactNode;
    /** Optional custom inline controls inside the filter group. */
    children?: React.ReactNode;
    /** Optional secondary bar below controls (e.g. removable active filter chips or result count). */
    activeFilterSummary?: React.ReactNode;
    hasActiveFilters?: boolean;
    onResetFilters?: () => void;
    resetLabel?: string;
    /** When true, renders flush inside a DataTable card with bottom border; default false renders standalone surface. */
    embedded?: boolean;
    className?: string;
    testId?: string;
}

const BADGE_ACTIVE_CLASSES: Record<StatusTone, string> = {
    brand: 'border-[#122a50] bg-[#122a50] text-white',
    neutral: 'border-[#122a50] bg-[#122a50] text-white',
    success: 'border-emerald-700 bg-emerald-700 text-white',
    warning: 'border-amber-600 bg-amber-600 text-white',
    danger: 'border-rose-700 bg-rose-700 text-white',
    info: 'border-sky-700 bg-sky-700 text-white',
};

const BADGE_INACTIVE_CLASSES =
    'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50]';

/**
 * Standardized DENTRA V2 table toolbar:
 * - Search input supporting instant or debounced submission + Enter submit & clear button
 * - Filter dropdown selects & horizontally scrollable quick-filter badges
 * - Paired date range picker
 * - End-aligned action buttons with zero horizontal page overflow
 */
export function TableToolbar({
    search,
    filters = [],
    filterBadges = [],
    dateRange,
    actions,
    children,
    activeFilterSummary,
    hasActiveFilters = false,
    onResetFilters,
    resetLabel = 'Clear filters',
    embedded = false,
    className = '',
    testId,
}: TableToolbarProps) {
    const generatedSearchId = useId();
    const fromDateId = useId();
    const toDateId = useId();

    const searchId = search?.id ?? generatedSearchId;
    const debounceMs = search?.debounceMs ?? 0;
    const externalSearchValue = search?.value;

    const [localSearch, setLocalSearch] = useState<string>(externalSearchValue ?? '');
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (externalSearchValue !== undefined) {
            setLocalSearch(externalSearchValue);
        }
    }, [externalSearchValue]);

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) {
                clearTimeout(timerRef.current);
            }
        };
    }, []);

    const handleSearchInputChange = (nextValue: string) => {
        if (!search) return;
        setLocalSearch(nextValue);

        if (timerRef.current !== null) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }

        if (debounceMs > 0) {
            timerRef.current = setTimeout(() => {
                timerRef.current = null;
                search.onChange(nextValue);
            }, debounceMs);
        } else {
            search.onChange(nextValue);
        }
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!search) return;

        if (timerRef.current !== null) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }

        if (localSearch !== search.value) {
            search.onChange(localSearch);
        }
        search.onSubmit?.(localSearch);
    };

    const handleSearchClear = () => {
        if (!search) return;
        if (timerRef.current !== null) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        setLocalSearch('');
        search.onChange('');
        search.onSubmit?.('');
    };

    const hasPrimaryRow = Boolean(
        search || filters.length > 0 || dateRange || children || actions || (hasActiveFilters && onResetFilters)
    );

    const containerChrome = embedded
        ? 'border-b border-slate-200 bg-white px-3.5 py-3 sm:px-4'
        : 'rounded-xl border border-slate-200 bg-white px-4 py-3.5 sm:px-6 shadow-xs';

    return (
        <div
            data-testid={testId}
            className={`table-toolbar print:hidden w-full max-w-full min-w-0 space-y-3 ${containerChrome} ${className}`}
        >
            {hasPrimaryRow && (
                <div className="flex w-full min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    {/* Left controls: Search, select filters, date range, custom slots */}
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                        {search && (
                            <form
                                role="search"
                                aria-label={search.label ?? 'Search table'}
                                onSubmit={handleSearchSubmit}
                                className="relative w-full min-w-0 sm:max-w-xs lg:max-w-sm"
                            >
                                <label htmlFor={searchId} className="sr-only">
                                    {search.label ?? 'Search records'}
                                </label>
                                <span
                                    className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
                                    aria-hidden="true"
                                >
                                    <i className="bi bi-search text-sm" />
                                </span>
                                <input
                                    id={searchId}
                                    type="search"
                                    value={localSearch}
                                    onChange={(e) => handleSearchInputChange(e.target.value)}
                                    placeholder={search.placeholder ?? 'Search records...'}
                                    disabled={search.disabled}
                                    data-testid={search.testId}
                                    className="block h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-900 shadow-2xs placeholder:text-slate-400 transition-colors hover:border-slate-300 focus-visible:border-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60 sm:h-9"
                                />
                                {localSearch.length > 0 && !search.disabled && (
                                    <button
                                        type="button"
                                        onClick={handleSearchClear}
                                        aria-label="Clear search"
                                        data-testid={search.testId ? `${search.testId}-clear` : undefined}
                                        className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-2.5 text-slate-400 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] rounded-md"
                                    >
                                        <i className="bi bi-x-lg text-xs" aria-hidden="true" />
                                    </button>
                                )}
                            </form>
                        )}

                        {filters.map((filter) => (
                            <div key={filter.key} className="min-w-0 max-w-full sm:w-auto">
                                <label htmlFor={`toolbar-filter-${filter.key}`} className="sr-only">
                                    {filter.label}
                                </label>
                                <select
                                    id={`toolbar-filter-${filter.key}`}
                                    aria-label={filter.label}
                                    value={filter.value}
                                    onChange={(e) => filter.onChange(e.target.value)}
                                    disabled={filter.disabled}
                                    data-testid={filter.testId}
                                    className={`h-10 w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 focus-visible:border-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60 sm:h-9 sm:w-auto sm:text-xs ${filter.className ?? ''}`}
                                >
                                    {filter.allLabel !== undefined && (
                                        <option value="">{filter.allLabel}</option>
                                    )}
                                    {filter.options.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        ))}

                        {dateRange && (
                            <div
                                data-testid={dateRange.testId}
                                className="flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1"
                            >
                                <i className="bi bi-calendar3 text-xs text-slate-400" aria-hidden="true" />
                                <label htmlFor={fromDateId} className="sr-only">
                                    {dateRange.fromLabel ?? 'From date'}
                                </label>
                                <input
                                    id={fromDateId}
                                    type="date"
                                    value={dateRange.from}
                                    min={dateRange.min}
                                    max={dateRange.to || dateRange.max}
                                    disabled={dateRange.disabled}
                                    aria-label={dateRange.fromLabel ?? 'From date'}
                                    data-testid={dateRange.testId ? `${dateRange.testId}-from` : undefined}
                                    onChange={(e) => dateRange.onFromChange(e.target.value)}
                                    className="h-8 cursor-pointer rounded-md border border-transparent bg-transparent px-1 text-xs font-medium text-slate-700 tabular-nums focus-visible:border-slate-300 focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-60"
                                />
                                <span className="text-xs text-slate-400" aria-hidden="true">
                                    –
                                </span>
                                <label htmlFor={toDateId} className="sr-only">
                                    {dateRange.toLabel ?? 'To date'}
                                </label>
                                <input
                                    id={toDateId}
                                    type="date"
                                    value={dateRange.to}
                                    min={dateRange.from || dateRange.min}
                                    max={dateRange.max}
                                    disabled={dateRange.disabled}
                                    aria-label={dateRange.toLabel ?? 'To date'}
                                    data-testid={dateRange.testId ? `${dateRange.testId}-to` : undefined}
                                    onChange={(e) => dateRange.onToChange(e.target.value)}
                                    className="h-8 cursor-pointer rounded-md border border-transparent bg-transparent px-1 text-xs font-medium text-slate-700 tabular-nums focus-visible:border-slate-300 focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-60"
                                />
                            </div>
                        )}

                        {children}

                        {hasActiveFilters && onResetFilters && (
                            <button
                                type="button"
                                onClick={onResetFilters}
                                data-testid={testId ? `${testId}-reset` : undefined}
                                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
                            >
                                <i className="bi bi-arrow-counterclockwise text-xs" aria-hidden="true" />
                                <span>{resetLabel}</span>
                            </button>
                        )}
                    </div>

                    {/* Right actions slot */}
                    {actions && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
                            {actions}
                        </div>
                    )}
                </div>
            )}

            {/* Quick filter badge strip inside a controlled horizontal scroll container */}
            {filterBadges.length > 0 && (
                <div
                    role="group"
                    aria-label="Quick filters"
                    className="flex w-full max-w-full min-w-0 items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-wrap"
                >
                    {filterBadges.map((badge) => {
                        const tone: StatusTone = badge.tone ?? 'brand';
                        return (
                            <button
                                key={badge.key}
                                type="button"
                                aria-label={badge.ariaLabel ?? (badge.count !== undefined ? `${badge.label} ${badge.count}` : badge.label)}
                                aria-pressed={badge.active}
                                disabled={badge.disabled}
                                onClick={badge.onClick}
                                data-testid={badge.testId}
                                className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-50 ${
                                    badge.active ? BADGE_ACTIVE_CLASSES[tone] : BADGE_INACTIVE_CLASSES
                                }`}
                            >
                                <span>{badge.label}</span>
                                {badge.count !== undefined && (
                                    <span
                                        className={`inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
                                            badge.active
                                                ? 'bg-white/20 text-white'
                                                : 'bg-slate-100 text-slate-600'
                                        }`}
                                    >
                                        {badge.count.toLocaleString()}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {activeFilterSummary && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                    {activeFilterSummary}
                </div>
            )}
        </div>
    );
}
