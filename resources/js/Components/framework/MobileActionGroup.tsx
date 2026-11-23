import React from 'react';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';

export interface MobileActionItem {
    key?: string;
    label: string;
    icon?: string;
    onClick: () => void;
    variant?: 'primary' | 'secondary' | 'danger';
    disabled?: boolean;
    testId?: string;
}

export interface MobileActionGroupProps {
    primaryAction?: MobileActionItem;
    secondaryActions?: MobileActionItem[];
    className?: string;
    testId?: string;
}

export const MobileActionGroup: React.FC<MobileActionGroupProps> = ({
    primaryAction,
    secondaryActions = [],
    className = '',
    testId = 'mobile-action-group',
}) => {
    // Map secondary actions to RowAction items for the contextual dropdown on mobile
    const rowActions: RowAction[] = secondaryActions.map((act, index) => ({
        key: act.key ?? `action-${index}-${act.label}`,
        label: act.label,
        icon: act.icon,
        tone: act.variant === 'danger' ? 'danger' : 'default',
        disabled: act.disabled,
        testId: act.testId,
        onSelect: act.onClick,
    }));

    return (
        <div
            data-testid={testId}
            className={`w-full sm:w-auto flex items-center justify-between sm:justify-end gap-2 ${className}`}
        >
            {/* Primary Action Button (Full on Mobile if alone, or flex-1 with secondary menu) */}
            {primaryAction && (
                <button
                    type="button"
                    onClick={primaryAction.onClick}
                    disabled={primaryAction.disabled}
                    data-testid={primaryAction.testId ?? 'primary-action-btn'}
                    className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        secondaryActions.length > 0 ? 'flex-1 sm:flex-initial' : 'w-full sm:w-auto'
                    } ${
                        primaryAction.variant === 'danger'
                            ? 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white'
                            : primaryAction.variant === 'secondary'
                              ? 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs'
                              : 'bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white'
                    }`}
                >
                    {primaryAction.icon && (
                        <i className={`bi ${primaryAction.icon} text-sm`} aria-hidden="true" />
                    )}
                    <span>{primaryAction.label}</span>
                </button>
            )}

            {/* Mobile Contextual Actions Menu (collapses secondary actions cleanly) */}
            {secondaryActions.length > 0 && (
                <div className="sm:hidden">
                    <RowActionMenu
                        label="More actions"
                        actions={rowActions}
                        triggerLabel="More actions"
                        testId={`${testId}-more`}
                    />
                </div>
            )}

            {/* Desktop / Tablet Inline Buttons */}
            {secondaryActions.length > 0 && (
                <div className="hidden sm:flex items-center gap-2">
                    {secondaryActions.map((act, i) => (
                        <button
                            key={act.key ?? i}
                            type="button"
                            onClick={act.onClick}
                            disabled={act.disabled}
                            data-testid={act.testId}
                            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                act.variant === 'danger'
                                    ? 'bg-white hover:bg-rose-50 text-rose-700 border border-rose-200'
                                    : act.variant === 'primary'
                                      ? 'bg-[#122a50] hover:bg-[#1a3a6c] text-white'
                                      : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 shadow-2xs'
                            }`}
                        >
                            {act.icon && (
                                <i className={`bi ${act.icon} text-xs`} aria-hidden="true" />
                            )}
                            <span>{act.label}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};
