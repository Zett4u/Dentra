import React, { useEffect, useId, useRef, useState } from 'react';
import type { StatusTone } from './StatusBadge';
import { ExpandableSearchBar } from './ExpandableSearchBar';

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
    className?: string;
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
    className?: string;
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
    className?: string;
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
    hasActiveFilters: _hasActiveFilters = false,
    onResetFilters: _onResetFilters,
    resetLabel: _resetLabel = 'Clear filters',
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

    const handleSearchSubmit = (submittedValue?: string) => {
        if (!search) return;
        const targetValue = submittedValue ?? localSearch;
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
        if (targetValue !== search.value) search.onChange(targetValue);
        search.onSubmit?.(targetValue);
    };

    const handleSearchClear = () => {
        if (!search) return;
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
        setLocalSearch('');
        search.onChange('');
        search.onSubmit?.('');
    };

    const hasPrimaryRow = Boolean(
        search || filters.length > 0 || dateRange || children || actions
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
                    {/* Left: search + filters */}
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        {search && (
                            <ExpandableSearchBar
                                id={searchId}
                                testId={search.testId}
                                clearTestId={search.testId ? `${search.testId}-clear` : 'table-toolbar-search-clear'}
                                value={localSearch}
                                onChange={handleSearchInputChange}
                                onSubmit={handleSearchSubmit}
                                onClear={handleSearchClear}
                                placeholder={search.placeholder ?? 'Search…'}
                                inputAriaLabel={search.label ?? 'Search'}
                                disabled={search.disabled}
                                collapsible={false}
                                expandDirection="right"
                                size="md"
                                shortcutKey="/"
                                className={`w-full sm:w-auto sm:flex-1 sm:min-w-[240px] sm:max-w-xs md:max-w-sm ${search.className ?? ''}`}
                                expandedWidth="100%"
                            />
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

                    {/* Right: actions */}
                    {actions && (
                        <div className="flex shrink-0 max-w-full flex-wrap items-center gap-2">
                            {actions}
                        </div>
                    )}
                </div>
            )}

            {/* Filter badges row */}
            {filterBadges.length > 0 && (
                <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden py-1 dentra-scrollbar-hidden overscroll-x-contain">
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
                                    transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0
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
