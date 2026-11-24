import React from 'react';
import { BottomSheet } from '@/Components/mobile/BottomSheet';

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

/**
 * MobileFilterSheet: Native draggable bottom sheet for filtering admin module records.
 * Built on top of DENTRA's standardized BottomSheet with motion/react physics,
 * draggable drag-handle pill, safe-area inset protection, and no bottom gaps.
 */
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
    return (
        <BottomSheet
            isOpen={isOpen}
            onClose={onClose}
            testId={testId}
            title={
                <div className="flex items-center gap-2">
                    <span>{title}</span>
                    {activeFilterCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-black bg-teal-100 text-teal-800">
                            {activeFilterCount} active
                        </span>
                    )}
                </div>
            }
            subtitle={subtitle}
            dragToDismiss={true}
            showCloseButton={true}
            footer={
                <div className="flex items-center gap-3 w-full">
                    {onReset && (
                        <button
                            type="button"
                            onClick={() => {
                                onReset();
                                onClose();
                            }}
                            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer"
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
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#122a50] text-xs font-bold text-white hover:bg-[#1a3a6c] active:bg-[#0e2238] shadow-xs transition-colors cursor-pointer"
                    >
                        Apply Filters
                    </button>
                </div>
            }
        >
            <div className="space-y-4">
                {children}
            </div>
        </BottomSheet>
    );
};
