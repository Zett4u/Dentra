import { useEffect, useRef } from 'react';

export type FollowUpViewMode = 'card' | 'list';

export interface SelectionViewToolbarProps {
    viewMode: FollowUpViewMode;
    onViewModeChange: (mode: FollowUpViewMode) => void;
    showSelection?: boolean;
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
    bulkActionLabel?: string;
    bulkBusy?: boolean;
    onBulkAction?: () => void;
}

export function SelectionViewToolbar({
    viewMode,
    onViewModeChange,
    showSelection = true,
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
    bulkActionLabel,
    bulkBusy = false,
    onBulkAction,
}: SelectionViewToolbarProps) {
    const checkboxRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        if (checkboxRef.current) {
            checkboxRef.current.indeterminate = someSelected && !allSelected;
        }
    }, [someSelected, allSelected]);

    return (
        <div
            data-testid="selection-view-toolbar"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-2xs sm:px-4"
        >
            {/* Left: Selection checkbox, count & contextual batch triggers */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                {showSelection ? (
                    <>
                        <label className="inline-flex min-h-[40px] cursor-pointer select-none items-center gap-2 rounded-xl pr-1 text-xs font-semibold text-slate-800">
                            <input
                                ref={checkboxRef}
                                type="checkbox"
                                data-testid="toolbar-select-all"
                                aria-label={`Select all ${itemLabel} on this page`}
                                checked={allSelected}
                                disabled={disabled || pageSelectableCount === 0}
                                onChange={onToggleSelectAllPage}
                                className="h-4.5 w-4.5 cursor-pointer rounded border-slate-300 text-[#122a50] focus:ring-[#0d9488] disabled:cursor-not-allowed disabled:opacity-40"
                            />
                            <span>
                                {allSelected ? 'Deselect Page' : 'Select Page'}
                                <span className="ml-1 font-medium text-slate-400 tabular-nums">
                                    ({pageSelectableCount})
                                </span>
                            </span>
                        </label>

                        {selectedCount > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                    data-testid="toolbar-selected-count"
                                    className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0f766e] border border-teal-200/80 tabular-nums"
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
                                            className="min-h-[34px] rounded-lg px-2 text-[11px] font-semibold text-[#122a50] underline decoration-slate-300 underline-offset-2 hover:text-[#0d9488]"
                                        >
                                            Select all {totalSelectableCount}
                                        </button>
                                    )}

                                <button
                                    type="button"
                                    onClick={onClearSelection}
                                    className="min-h-[34px] rounded-lg px-2 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                                >
                                    Clear
                                </button>
                            </div>
                        )}

                        {selectedCount > 0 && bulkActionLabel && onBulkAction && (
                            <button
                                type="button"
                                data-testid="toolbar-bulk-action"
                                disabled={bulkBusy}
                                onClick={onBulkAction}
                                className="hidden min-h-[36px] items-center gap-1.5 rounded-xl bg-[#0d9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0f766e] disabled:opacity-50 sm:inline-flex"
                            >
                                <i className={`bi ${bulkBusy ? 'bi-arrow-repeat animate-spin' : 'bi-send'}`} aria-hidden="true" />
                                <span>{bulkActionLabel}</span>
                            </button>
                        )}
                    </>
                ) : (
                    <span className="text-xs font-semibold text-slate-600">
                        {totalSelectableCount} {itemLabel}
                    </span>
                )}
            </div>

            {/* Right: Card View / List View Segmented Switch */}
            <div
                role="group"
                aria-label="View layout switcher"
                className="inline-flex shrink-0 items-center rounded-xl border border-slate-200/90 bg-slate-100 p-0.5"
            >
                <button
                    type="button"
                    data-testid="btn-view-card"
                    aria-pressed={viewMode === 'card'}
                    onClick={() => onViewModeChange('card')}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        viewMode === 'card'
                            ? 'bg-white text-[#122a50] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                    <i className="bi bi-grid text-xs" aria-hidden="true" />
                    <span>Card</span>
                </button>
                <button
                    type="button"
                    data-testid="btn-view-list"
                    aria-pressed={viewMode === 'list'}
                    onClick={() => onViewModeChange('list')}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        viewMode === 'list'
                            ? 'bg-white text-[#122a50] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                    <i className="bi bi-list-ul text-xs" aria-hidden="true" />
                    <span>List</span>
                </button>
            </div>
        </div>
    );
}
