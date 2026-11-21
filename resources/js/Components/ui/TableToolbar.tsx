import React, { useEffect, useId, useRef, useState } from 'react';
import type { StatusTone } from './StatusBadge';

export interface TableToolbarSearchConfig {
    value: string;
    onChange: (value: string) => void;
    onSubmit?: (value: string) => void;
    placeholder?: string;
    label?: string;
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
    actions?: React.ReactNode;
    children?: React.ReactNode;
    activeFilterSummary?: React.ReactNode;
    hasActiveFilters?: boolean;
    onResetFilters?: () => void;
    resetLabel?: string;
    embedded?: boolean;
    className?: string;
    testId?: string;
}

const BADGE_ACTIVE_CLASSES: Record<StatusTone, string> = {
    brand:   'border-[#122a50] bg-[#122a50] text-white',
    neutral: 'border-[#122a50] bg-[#122a50] text-white',
    success: 'border-emerald-700 bg-emerald-700 text-white',
    warning: 'border-amber-600 bg-amber-600 text-white',
    danger:  'border-rose-700 bg-rose-700 text-white',
    info:    'border-sky-700 bg-sky-700 text-white',
};

const BADGE_INACTIVE_CLASSES =
    'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50]';

/**
 * DENTRA V2 standardised table toolbar.
 * Uses type="text" (never type="search") so the browser never injects its own
 * native clear button — only our single custom ✕ appears.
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
        if (externalSearchValue !== undefined) setLocalSearch(externalSearchValue);
    }, [externalSearchValue]);

    useEffect(() => () => { if (timerRef.current !== null) clearTimeout(timerRef.current); }, []);

    const handleSearchInputChange = (nextValue: string) => {
        if (!search) return;
        setLocalSearch(nextValue);
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
        if (debounceMs > 0) {
            timerRef.current = setTimeout(() => { timerRef.current = null; search.onChange(nextValue); }, debounceMs);
        } else {
            search.onChange(nextValue);
        }
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!search) return;
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
        if (localSearch !== search.value) search.onChange(localSearch);
        search.onSubmit?.(localSearch);
    };

    const handleSearchClear = () => {
        if (!search) return;
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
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
                <div className="flex w-full min-w-0 flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                    {/* Left: search + filters */}
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        {search && (
                            <form
                                role="search"
                                onSubmit={handleSearchSubmit}
                                className="relative flex min-w-[240px] flex-1 items-center sm:max-w-xs md:max-w-sm"
                            >
                                <label htmlFor={searchId} className="sr-only">
                                    {search.label ?? 'Search'}
                                </label>
                                {/* search icon */}
                                <span
                                    className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
                                    aria-hidden="true"
                                >
                                    <i className="bi bi-search text-sm" />
                                </span>
                                {/*
                                  * type="text" — prevents the browser from rendering its own
                                  * native clear (✕) button alongside our custom one.
                                  */}
                                <input
                                    id={searchId}
                                    type="text"
                                    role="searchbox"
                                    value={localSearch}
                                    onChange={(e) => handleSearchInputChange(e.target.value)}
                                    placeholder={search.placeholder ?? 'Search…'}
                                    disabled={search.disabled}
                                    data-testid={search.testId}
                                    className={`
                                        block w-full rounded-lg border border-[#dfe6e8] bg-white py-2 pl-9 text-sm
                                        text-[#122a50] shadow-2xs placeholder:text-slate-400
                                        focus-visible:border-[#2897b3] focus-visible:outline-none
                                        focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1
                                        transition-all duration-150 motion-reduce:transition-none
                                        disabled:cursor-not-allowed disabled:opacity-50
                                        ${localSearch.length > 0 ? 'pr-9' : 'pr-3'}
                                    `}
                                />
                                {/* single ✕ button — only when there is text */}
                                {localSearch.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleSearchClear}
                                        aria-label="Clear search"
                                        data-testid={search.testId ? `${search.testId}-clear` : 'table-toolbar-search-clear'}
                                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 focus-visible:outline-none"
                                    >
                                        <i className="bi bi-x-lg text-xs" />
                                    </button>
                                )}
                            </form>
                        )}

                        {/* Select filters */}
                        {filters.map((f) => (
                            <div key={f.key} className={`flex items-center gap-1.5 ${f.className ?? ''}`}>
                                <label
                                    htmlFor={`filter-${f.key}`}
                                    className="shrink-0 text-xs font-medium text-slate-600"
                                >
                                    {f.label}
                                </label>
                                <select
                                    id={`filter-${f.key}`}
                                    value={f.value}
                                    onChange={(e) => f.onChange(e.target.value)}
                                    disabled={f.disabled}
                                    data-testid={f.testId}
                                    className="rounded-lg border border-[#dfe6e8] bg-white py-2 pl-3 pr-8 text-sm text-[#122a50] shadow-2xs focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {f.allLabel !== undefined && (
                                        <option value="">{f.allLabel}</option>
                                    )}
                                    {f.options.map((o) => (
                                        <option key={o.value} value={o.value}>{o.label}</option>
                                    ))}
                                </select>
                            </div>
                        ))}

                        {/* Date range */}
                        {dateRange && (
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="flex items-center gap-1.5">
                                    <label htmlFor={fromDateId} className="shrink-0 text-xs font-medium text-slate-600">
                                        {dateRange.fromLabel ?? 'From'}
                                    </label>
                                    <input
                                        id={fromDateId}
                                        type="date"
                                        value={dateRange.from}
                                        onChange={(e) => dateRange.onFromChange(e.target.value)}
                                        min={dateRange.min}
                                        max={dateRange.max}
                                        disabled={dateRange.disabled}
                                        data-testid={dateRange.testId ? `${dateRange.testId}-from` : undefined}
                                        className="rounded-lg border border-[#dfe6e8] bg-white px-3 py-2 text-sm text-[#122a50] shadow-2xs focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50"
                                    />
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <label htmlFor={toDateId} className="shrink-0 text-xs font-medium text-slate-600">
                                        {dateRange.toLabel ?? 'To'}
                                    </label>
                                    <input
                                        id={toDateId}
                                        type="date"
                                        value={dateRange.to}
                                        onChange={(e) => dateRange.onToChange(e.target.value)}
                                        min={dateRange.min}
                                        max={dateRange.max}
                                        disabled={dateRange.disabled}
                                        data-testid={dateRange.testId ? `${dateRange.testId}-to` : undefined}
                                        className="rounded-lg border border-[#dfe6e8] bg-white px-3 py-2 text-sm text-[#122a50] shadow-2xs focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50"
                                    />
                                </div>
                            </div>
                        )}

                        {children}
                    </div>

                    {/* Right: actions + reset */}
                    {(actions || (hasActiveFilters && onResetFilters)) && (
                        <div className="flex shrink-0 max-w-full flex-wrap items-end gap-2">
                            {hasActiveFilters && onResetFilters && (
                                <button
                                    type="button"
                                    onClick={onResetFilters}
                                    data-testid={testId ? `${testId}-reset` : undefined}
                                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700 transition-colors cursor-pointer mb-2"
                                >
                                    <i className="bi bi-arrow-counterclockwise text-xs" />
                                    {resetLabel}
                                </button>
                            )}
                            {actions}
                        </div>
                    )}
                </div>
            )}

            {/* Filter badges row */}
            {filterBadges.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5 dentra-scrollbar-hidden">
                    {filterBadges.map((badge) => {
                        const tone = badge.tone ?? 'neutral';
                        return (
                            <button
                                key={badge.key}
                                type="button"
                                onClick={badge.onClick}
                                disabled={badge.disabled}
                                data-testid={badge.testId}
                                aria-label={badge.ariaLabel ?? badge.label}
                                aria-pressed={badge.active}
                                className={`
                                    inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold
                                    transition-colors duration-150 cursor-pointer whitespace-nowrap
                                    disabled:cursor-not-allowed disabled:opacity-50
                                    ${badge.active ? BADGE_ACTIVE_CLASSES[tone] : BADGE_INACTIVE_CLASSES}
                                `}
                            >
                                {badge.label}
                                {badge.count !== undefined && (
                                    <span className={`
                                        inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold
                                        ${badge.active ? 'bg-white/20 text-inherit' : 'bg-slate-100 text-slate-600'}
                                    `}>
                                        {badge.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Active filter summary */}
            {activeFilterSummary}
        </div>
    );
}
