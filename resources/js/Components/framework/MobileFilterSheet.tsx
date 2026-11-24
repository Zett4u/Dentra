import React from 'react';

export interface MobileFilterSheetProps {
    title?: string;
    subtitle?: string;
    activeFilterCount?: number;
    isOpen: boolean;
    onClose: () => void;
    onReset?: () => void;
    onApply?: () => void;
    children: React.ReactNode;
    testId?: string;
}

export const MobileFilterSheet: React.FC<MobileFilterSheetProps> = ({
    title = 'Filter Records',
    subtitle,
    activeFilterCount = 0,
    isOpen,
    onClose,
    onReset,
    onApply,
    children,
    testId = 'mobile-filter-sheet',
}) => {
    if (!isOpen) return null;

    return (
        <div
            data-testid={testId}
            className="fixed inset-0 z-[1100] flex flex-col justify-end bg-slate-900/60 backdrop-blur-xs transition-opacity sm:hidden"
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            {/* Backdrop Dismiss */}
            <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />

            {/* Bottom Sheet Drawer */}
            <div className="relative w-full max-h-[85vh] bg-white rounded-t-3xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom duration-200">
                {/* Drag Handle */}
                <div className="w-full flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-slate-300" />
                </div>

                {/* Header */}
                <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="font-bold text-slate-900 text-base">{title}</h3>
                            {activeFilterCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-xs font-black bg-teal-100 text-teal-800">
                                    {activeFilterCount} active
                                </span>
                            )}
                        </div>
                        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 -mr-1 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 active:bg-slate-200"
                        aria-label="Close filters"
                    >
                        <i className="bi bi-x-lg text-base" aria-hidden="true" />
                    </button>
                </div>

                {/* Filter Form Body */}
                <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1">
                    {children}
                </div>

                {/* Footer Actions */}
                <div className="px-5 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] border-t border-slate-100 bg-slate-50 flex items-center gap-3 shrink-0">
                    {onReset && (
                        <button
                            type="button"
                            onClick={() => {
                                onReset();
                                onClose();
                            }}
                            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 active:bg-slate-200 transition-colors"
                        >
                            Reset All
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            onApply?.();
                            onClose();
                        }}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#122a50] text-xs font-bold text-white hover:bg-[#1a3a6c] active:bg-[#0e2238] shadow-xs transition-colors"
                    >
                        Apply Filters
                    </button>
                </div>
            </div>
        </div>
    );
};
