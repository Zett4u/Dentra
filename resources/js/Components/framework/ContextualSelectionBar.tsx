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
            <div className="w-auto max-w-fit pointer-events-auto bg-white/95 backdrop-blur-xl text-slate-900 rounded-2xl px-3.5 py-2 sm:px-4 sm:py-2.5 shadow-[0_20px_45px_-8px_rgba(15,23,42,0.22),0_6px_18px_rgba(15,23,42,0.08)] border border-slate-200/90 ring-1 ring-black/5 flex items-center gap-2.5 sm:gap-3.5">
                {/* Left: Count Indicator & Clear Button */}
                <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                    <span
                        data-testid="selection-count-badge"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-[#122a50] text-white tabular-nums shadow-2xs"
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
                        className="text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 px-2 py-1 rounded-lg transition-colors cursor-pointer shrink-0 select-none"
                    >
                        Clear
                    </button>
                </div>

                {/* Subtle Divider */}
                <div className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />

                {/* Right: Contextual Actions */}
                <div className="flex items-center gap-2 shrink-0">
                    {actions || children}
                </div>
            </div>
        </aside>
    );
};
