import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { StatusTone } from './StatusBadge';
import { ExpandableSearchBar } from './ExpandableSearchBar';
import { CustomSelect } from './CustomSelect';
import { BottomSheet } from '../mobile/BottomSheet';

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
    label: React.ReactNode;
    sheetLabel?: React.ReactNode;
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
    filterTrailing?: React.ReactNode;
    mobileMaxBadges?: number;
    showMobileMore?: boolean;
    filterSheetTitle?: string;
    filterSheetSubtitle?: string;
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

/**
 * DENTRA V2 standardised table toolbar.
 * Uses type="text" (never type="search") so the browser never injects its own
 * native clear button — only our single custom ✕ appears.
 */
export function TableToolbar({
    search,
    filters = [],
    filterBadges = [],
    filterTrailing,
    mobileMaxBadges = 3,
    showMobileMore = true,
    filterSheetTitle = 'Filter by Status',
    filterSheetSubtitle = 'Select status filter',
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

    const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

    const activeBadgeIndex = filterBadges.findIndex((b) => b.active);
    const isMoreActive = activeBadgeIndex >= mobileMaxBadges;

    const visibleMobileKeys = useMemo<Set<string>>(() => {
        if (!showMobileMore || filterBadges.length <= mobileMaxBadges) {
            return new Set(filterBadges.map((b) => b.key));
        }

        if (activeBadgeIndex === -1 || activeBadgeIndex < mobileMaxBadges) {
            return new Set(filterBadges.slice(0, mobileMaxBadges).map((b) => b.key));
        }

        const primaryKeys = filterBadges.slice(0, mobileMaxBadges - 1).map((b) => b.key);
        const activeKey = filterBadges[activeBadgeIndex]?.key;
        return new Set(activeKey ? [...primaryKeys, activeKey] : primaryKeys);
    }, [filterBadges, activeBadgeIndex, mobileMaxBadges, showMobileMore]);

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
        ? 'border-b border-slate-200 bg-white px-3.5 py-2.5 sm:px-5 sm:py-3'
        : 'rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 sm:px-5 sm:py-3 shadow-xs';

    return (
        <div
            data-testid={testId}
            className={`table-toolbar print:hidden w-full max-w-full min-w-0 space-y-2.5 ${containerChrome} ${className}`}
        >
            {hasPrimaryRow && (
                <div className="flex w-full min-w-0 flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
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
                                className={`w-full sm:w-auto sm:flex-1 sm:min-w-[160px] sm:max-w-xs md:max-w-sm ${search.className ?? ''}`}
                                expandedWidth="100%"
                            />
                        )}

                        {/* Select filters */}
                        {filters.map((f) => (
                            <div key={f.key} className={`flex flex-row items-center gap-2 w-full sm:w-auto ${f.className ?? ''}`}>
                                <label
                                    htmlFor={`filter-${f.key}`}
                                    className="sr-only sm:not-sr-only shrink-0 text-xs font-medium text-slate-600"
                                >
                                    {f.label}
                                </label>
                                <CustomSelect
                                    id={`filter-${f.key}`}
                                    value={f.value}
                                    onChange={f.onChange}
                                    disabled={f.disabled}
                                    dataTestId={f.testId}
                                    ariaLabel={f.label}
                                    sheetTitle={
                                        f.label.toLowerCase().startsWith('filter')
                                            ? f.label
                                            : `Filter by ${f.label}`
                                    }
                                    placeholder={f.allLabel ?? `Select ${f.label}`}
                                    className="w-full sm:w-auto sm:min-w-[122px]"
                                    triggerClassName="rounded-lg border-[#dfe6e8] bg-white min-h-[38px] text-xs sm:text-sm"
                                    options={[
                                        ...(f.allLabel !== undefined ? [{ value: '', label: f.allLabel }] : []),
                                        ...f.options,
                                    ]}
                                />
                            </div>
                        ))}

                        {/* Date range */}
                        {dateRange && (
                            <div className="flex w-full sm:w-auto flex-col sm:flex-row sm:items-center gap-2">
                                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 w-full sm:w-auto">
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
                                        className="w-full sm:w-auto min-w-[118px] shrink-0 min-h-[44px] md:min-h-[38px] rounded-lg border border-[#dfe6e8] bg-white px-2 py-2 text-xs sm:text-[13px] text-[#122a50] shadow-2xs focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50"
                                    />
                                </div>
                                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 w-full sm:w-auto">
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
                                        className="w-full sm:w-auto min-w-[118px] shrink-0 min-h-[44px] md:min-h-[38px] rounded-lg border border-[#dfe6e8] bg-white px-2 py-2 text-xs sm:text-[13px] text-[#122a50] shadow-2xs focus-visible:border-[#2897b3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2897b3] focus-visible:ring-offset-1 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50"
                                    />
                                </div>
                            </div>
                        )}

                        {children}

                        {hasActiveFilters && onResetFilters && !actions && (
                            <button
                                type="button"
                                onClick={onResetFilters}
                                data-testid={testId ? `${testId}-reset` : 'table-toolbar-reset-filters'}
                                className="inline-flex w-full sm:w-auto min-h-[44px] md:min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-[#122a50] transition-colors cursor-pointer shrink-0"
                            >
                                <RotateCcw className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                                <span>{resetLabel}</span>
                            </button>
                        )}
                    </div>

                    {/* Right: actions (plus reset when paired with explicit filter actions) */}
                    {actions && (
                        <div className="flex w-full sm:w-auto shrink-0 max-w-full flex-col sm:flex-row sm:flex-nowrap items-stretch sm:items-center gap-2">
                            {hasActiveFilters && onResetFilters && (
                                <button
                                    type="button"
                                    onClick={onResetFilters}
                                    data-testid={testId ? `${testId}-reset` : 'table-toolbar-reset-filters'}
                                    className="inline-flex w-full sm:w-auto min-h-[44px] md:min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-[#122a50] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                >
                                    <RotateCcw className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                                    <span>{resetLabel}</span>
                                </button>
                            )}
                            {actions}
                        </div>
                    )}
                </div>
            )}

            {/* Filter badges row (Preference Segmented Control + Mobile More Button + Optional Trailing Controls) */}
            {(filterBadges.length > 0 || filterTrailing) && (
                <div className="flex flex-wrap items-center justify-between gap-2 py-1 max-w-full min-w-0">
                    {filterBadges.length > 0 && (
                        <>
                            {/* Preference-style Segmented Control Container */}
                            <div
                                className={`flex flex-wrap ${showMobileMore && filterBadges.length > mobileMaxBadges ? 'flex-1 min-w-0' : 'w-full sm:w-auto'} md:w-auto md:flex-initial md:inline-flex p-1 bg-slate-100/90 rounded-xl gap-1 overflow-visible max-w-full`}
                                role="tablist"
                                aria-label="Status filter preference"
                            >
                        {filterBadges.map((badge) => {
                            const isVisibleOnMobile = visibleMobileKeys.has(badge.key);
                            return (
                                <button
                                    key={badge.key}
                                    type="button"
                                    onClick={badge.onClick}
                                    disabled={badge.disabled}
                                    data-testid={badge.testId}
                                    aria-label={badge.ariaLabel ?? (typeof badge.label === 'string' ? badge.label : undefined)}
                                    aria-pressed={badge.active}
                                    role="tab"
                                    aria-selected={badge.active}
                                    className={`
                                        ${isVisibleOnMobile ? 'inline-flex' : 'hidden md:inline-flex'}
                                        flex-1 md:flex-initial justify-center items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold
                                        transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0
                                        disabled:cursor-not-allowed disabled:opacity-50
                                        ${badge.active
                                            ? 'bg-[#122a50] text-white shadow-xs'
                                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}
                                        ${badge.className ?? ''}
                                    `}
                                >
                                    <span>{badge.label}</span>
                                    {badge.count !== undefined && (
                                        <span
                                            className={`
                                                inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums
                                                ${badge.active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'}
                                            `}
                                        >
                                            {badge.count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Quick More Menu Button (Mobile UI only, hidden on desktop md+) */}
                    {showMobileMore && filterBadges.length > mobileMaxBadges && (
                        <button
                            type="button"
                            onClick={() => setIsFilterSheetOpen(true)}
                            data-testid="filter-badges-burger-btn"
                            title="More status filters"
                            aria-label="More status filters"
                            className={`md:hidden inline-flex items-center justify-center h-8.5 px-2.5 rounded-xl border transition-colors shrink-0 cursor-pointer shadow-2xs gap-1.5 text-xs font-semibold ${isMoreActive
                                ? 'border-[#122a50] bg-[#122a50]/10 text-[#122a50]'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                        >
                            <i className="bi bi-list text-base" aria-hidden="true" />
                            <span className="text-xs font-bold">More</span>
                            {isMoreActive && (
                                <span className="w-1.5 h-1.5 rounded-full bg-[#122a50] shrink-0" aria-hidden="true" />
                            )}
                        </button>
                    )}

                    {/* Mobile Status Filter BottomSheet */}
                    <BottomSheet
                        isOpen={isFilterSheetOpen}
                        onClose={() => setIsFilterSheetOpen(false)}
                        title={filterSheetTitle}
                        subtitle={filterSheetSubtitle}
                        testId="table-toolbar-status-sheet"
                    >
                        <div className="space-y-1.5 p-1">
                            {filterBadges.map((badge) => (
                                <button
                                    key={`sheet-${badge.key}`}
                                    type="button"
                                    onClick={() => {
                                        badge.onClick();
                                        setIsFilterSheetOpen(false);
                                    }}
                                    data-testid={`sheet-badge-${badge.key}`}
                                    className={`w-full flex items-center justify-between p-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${badge.active
                                        ? 'bg-[#122a50] text-white shadow-xs'
                                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-100'
                                        }`}
                                >
                                    <div className="flex items-center gap-2.5">
                                        <span
                                            className={`h-2.5 w-2.5 rounded-full ${badge.tone === 'success'
                                                ? 'bg-emerald-500'
                                                : badge.tone === 'warning'
                                                    ? 'bg-amber-500'
                                                    : badge.tone === 'danger'
                                                        ? 'bg-rose-500'
                                                        : badge.tone === 'info'
                                                            ? 'bg-sky-500'
                                                            : badge.active
                                                                ? 'bg-white'
                                                                : 'bg-slate-400'
                                                }`}
                                        />
                                        <span className="text-sm">{badge.sheetLabel ?? badge.label}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {badge.count !== undefined && (
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${badge.active
                                                    ? 'bg-white/20 text-white'
                                                    : 'bg-slate-200 text-slate-700'
                                                    }`}
                                            >
                                                {badge.count}
                                            </span>
                                        )}
                                        {badge.active && (
                                            <i className="bi bi-check2 text-lg text-white ml-1" />
                                        )}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </BottomSheet>
                        </>
                    )}

                    {filterTrailing && (
                        <div className="basis-full sm:basis-auto shrink-0">
                            {filterTrailing}
                        </div>
                    )}
                </div>
            )}

            {/* Active filter summary */}
            {activeFilterSummary}
        </div>
    );
}
