import { useEffect, useRef } from 'react';

export type FollowUpViewMode = 'card' | 'list';

export interface ViewModeToggleProps {
    viewMode: FollowUpViewMode;
    onViewModeChange: (mode: FollowUpViewMode) => void;
}

/** Patient-Directory style segmented Card View / List View toggle for TableToolbar filterTrailing. */
export function FollowUpViewModeToggle({ viewMode, onViewModeChange }: ViewModeToggleProps) {
    return (
        <div
            role="group"
            aria-label="View layout switcher"
            data-testid="followup-display-mode-toggle"
            className="inline-flex items-center p-1 bg-slate-100/90 rounded-xl gap-1 shrink-0"
        >
            <button
                type="button"
                data-testid="btn-view-card"
                aria-pressed={viewMode === 'card'}
                onClick={() => onViewModeChange('card')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    viewMode === 'card'
                        ? 'bg-[#122a50] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
            >
                <i className="bi bi-grid text-[11px]" aria-hidden="true" />
                <span>Card View</span>
            </button>
            <button
                type="button"
                data-testid="btn-view-list"
                aria-pressed={viewMode === 'list'}
                onClick={() => onViewModeChange('list')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    viewMode === 'list'
                        ? 'bg-[#122a50] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
            >
                <i className="bi bi-list-ul text-[11px]" aria-hidden="true" />
                <span>List View</span>
            </button>
        </div>
    );
}

export interface SelectionViewToolbarProps {
    showCheckbox?: boolean;
    allSelected: boolean;
    someSelected: boolean;
    selectedCount: number;
    pageSelectableCount: number;
    totalSelectableCount: number;
    onToggleSelectAllPage: () => void;
    onSelectAllFiltered?: () => void;
    onClearSelection: () => void;
    itemLabel?: string;
    disabled?: boolean;
}

/**
 * Compact page/filtered selection strip for Card View & Mobile List View
 * (and summary-only filtered helper when Desktop List View uses table header checkbox).
 */
export function SelectionViewToolbar({
    showCheckbox = true,
    allSelected,
    someSelected,
    selectedCount,
    pageSelectableCount,
    totalSelectableCount,
    onToggleSelectAllPage,
    onSelectAllFiltered,
    onClearSelection,
    itemLabel = 'records',
    disabled = false,
}: SelectionViewToolbarProps) {
    const checkboxRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        if (checkboxRef.current) {
            checkboxRef.current.indeterminate = someSelected && !allSelected;
        }
    }, [someSelected, allSelected, showCheckbox]);

    if (!showCheckbox && selectedCount === 0) {
        return null;
    }

    return (
        <div
            data-testid="selection-view-toolbar"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2 shadow-2xs"
        >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                {showCheckbox && (
                    <label className="inline-flex min-h-[36px] cursor-pointer select-none items-center gap-2 pr-1 text-xs font-semibold text-slate-800">
                        <input
                            ref={checkboxRef}
                            type="checkbox"
                            data-testid="toolbar-select-all"
                            aria-label={`Select all ${itemLabel} on this page`}
                            checked={allSelected}
                            disabled={disabled || pageSelectableCount === 0}
                            onChange={onToggleSelectAllPage}
                            className="h-4 w-4 cursor-pointer rounded border-slate-300 text-[#122a50] focus:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        <span>
                            {allSelected ? 'Deselect Page' : 'Select Page'}
                            <span className="ml-1 font-medium text-slate-400 tabular-nums">
                                ({pageSelectableCount})
                            </span>
                        </span>
                    </label>
                )}

                {selectedCount > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span
                            data-testid="toolbar-selected-count"
                            className="inline-flex items-center rounded-full border border-teal-200/80 bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0f766e] tabular-nums"
                        >
                            {selectedCount} of {totalSelectableCount} selected
                        </span>

                        {onSelectAllFiltered &&
                            totalSelectableCount > pageSelectableCount &&
                            selectedCount < totalSelectableCount && (
                                <button
                                    type="button"
                                    data-testid="btn-select-all-filtered"
                                    onClick={onSelectAllFiltered}
                                    className="min-h-[32px] rounded-lg px-2 text-[11px] font-semibold text-[#122a50] underline decoration-slate-300 underline-offset-2 hover:text-[#0d9488]"
                                >
                                    Select all {totalSelectableCount}
                                </button>
                            )}

                        <button
                            type="button"
                            onClick={onClearSelection}
                            className="min-h-[32px] rounded-lg px-2 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                            Clear
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
