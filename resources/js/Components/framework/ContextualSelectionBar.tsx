import React from 'react';

export interface ContextualSelectionBarProps {
    /** Number of currently selected items */
    selectedCount: number;
    /** Callback to clear selection */
    onClearSelection: () => void;
    /** Custom actions rendered on the right side */
    actions?: React.ReactNode;
    /** Optional children rendered in actions area if actions prop not used */
    children?: React.ReactNode;
    /** Label for the selection counter (default: "selected") */
    itemLabel?: string;
    /** Additional CSS classes for the outer container */
    className?: string;
    /** Custom test ID */
    testId?: string;
}

/**
 * ContextualSelectionBar: Premium floating contextual action bar for mobile & desktop.
 * - Appears only when selectedCount > 0.
 * - Positioned safely above MobileBottomNav on mobile (calc(4.5rem + env(safe-area-inset-bottom)))
 * - Accessible live region (role="region", aria-live="polite").
 * - Clean DENTRA navy theme with teal accents.
 */
export const ContextualSelectionBar: React.FC<ContextualSelectionBarProps> = ({
    selectedCount,
    onClearSelection,
    actions,
    children,
    itemLabel = 'selected',
    className = '',
    testId = 'contextual-selection-bar',
}) => {
    if (selectedCount <= 0) {
        return null;
    }

    return (
        <aside
            data-testid={testId}
            role="region"
            aria-label="Selection actions"
            aria-live="polite"
            className={`fixed z-[1020] inset-x-0 lg:left-[var(--app-sidebar-width,0px)] lg:right-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-6 pointer-events-none flex justify-center px-4 sm:px-6 transition-all duration-200 ease-out animate-in fade-in slide-in-from-bottom-3 ${className}`}
        >
            <div className="w-full max-w-xl pointer-events-auto bg-[#122a50]/95 backdrop-blur-md text-white rounded-2xl px-4 py-2.5 sm:px-5 sm:py-3 shadow-[0_16px_36px_-6px_rgba(18,42,80,0.36),0_4px_12px_rgba(0,0,0,0.12)] border border-white/12 ring-1 ring-black/10 flex items-center justify-between gap-3">
                {/* Left: Count Indicator & Clear Button */}
                <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    <span
                        data-testid="selection-count-badge"
                        className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1 rounded-full text-xs font-semibold tracking-tight bg-teal-500/20 text-teal-200 border border-teal-400/30 tabular-nums shrink-0"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse" />
                        <span>
                            {selectedCount} {itemLabel}
                        </span>
                    </span>
                    <button
                        type="button"
                        onClick={onClearSelection}
                        data-testid="btn-clear-selection"
                        className="text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 px-2.5 py-1 rounded-lg transition-colors cursor-pointer shrink-0 select-none"
                    >
                        Clear
                    </button>
                </div>

                {/* Right: Contextual Actions */}
                <div className="flex items-center gap-2 shrink-0">
                    {actions || children}
                </div>
            </div>
        </aside>
    );
};
