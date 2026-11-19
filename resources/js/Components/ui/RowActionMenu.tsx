import React from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';

export interface RowAction {
    key: string;
    label: string;
    icon?: string; // bootstrap-icons class, e.g. 'bi-send'
    onSelect?: () => void;
    href?: string;
    external?: boolean;
    disabled?: boolean;
    destructive?: boolean;
    hidden?: boolean;
    separatorBefore?: boolean;
    description?: string;
    testId?: string;
}

export interface RowActionMenuProps {
    actions: RowAction[];
    /** Accessible label for the trigger, e.g. "Actions for Jane Doe" */
    label: string;
    /** Optional visible compact text label next to the icon trigger. */
    triggerLabel?: string;
    align?: 'start' | 'center' | 'end';
    size?: 'sm' | 'md';
    disabled?: boolean;
    testId?: string;
}

const ITEM_BASE =
    'flex min-h-[38px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium outline-none no-underline transition-colors ' +
    'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50';

/**
 * Consistent row action menu (Radix DropdownMenu): keyboard navigation, collision-aware
 * positioning rendered in a portal so table overflow never clips it.
 */
export function RowActionMenu({
    actions,
    label,
    triggerLabel,
    align = 'end',
    size = 'md',
    disabled = false,
    testId,
}: RowActionMenuProps) {
    const visibleActions = actions.filter((a) => !a.hidden);
    if (visibleActions.length === 0) return null;

    const triggerSizing = triggerLabel
        ? size === 'sm'
            ? 'h-8 px-2.5 gap-1.5 text-xs'
            : 'h-9 px-3 gap-1.5 text-xs'
        : size === 'sm'
          ? 'h-8 w-8'
          : 'h-9 w-9';

    return (
        <div
            className="inline-flex items-center justify-end print:hidden"
            data-row-click-ignore="true"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
        >
            <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                    <button
                        type="button"
                        disabled={disabled}
                        aria-label={label}
                        data-testid={testId}
                        className={`inline-flex ${triggerSizing} cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white font-medium text-slate-600 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-slate-300 data-[state=open]:bg-slate-100 data-[state=open]:text-[#122a50]`}
                    >
                        {triggerLabel && <span>{triggerLabel}</span>}
                        <i className="bi bi-three-dots-vertical text-sm" aria-hidden="true" />
                    </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                    <DropdownMenu.Content
                        align={align}
                        sideOffset={6}
                        collisionPadding={12}
                        className="z-[1200] min-w-[200px] max-w-[260px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg print:hidden"
                    >
                        {visibleActions.map((action, index) => {
                            const prev = index > 0 ? visibleActions[index - 1] : undefined;
                            const showSep =
                                index > 0 &&
                                (action.separatorBefore || (Boolean(action.destructive) && !prev?.destructive));

                            const toneClass = action.destructive
                                ? 'text-rose-700 data-[highlighted]:bg-rose-50 data-[highlighted]:text-rose-800'
                                : 'text-slate-700 data-[highlighted]:bg-slate-100 data-[highlighted]:text-[#122a50]';

                            const inner = (
                                <>
                                    {action.icon && (
                                        <i
                                            className={`bi ${action.icon} shrink-0 text-sm ${
                                                action.destructive ? 'text-rose-600' : 'text-slate-500'
                                            }`}
                                            aria-hidden="true"
                                        />
                                    )}
                                    <span className="min-w-0 flex-1 truncate text-left">
                                        <span className="block truncate">{action.label}</span>
                                        {action.description && (
                                            <span className="block truncate text-[11px] font-normal text-slate-500">
                                                {action.description}
                                            </span>
                                        )}
                                    </span>
                                </>
                            );

                            return (
                                <React.Fragment key={action.key}>
                                    {showSep && <DropdownMenu.Separator className="my-1.5 h-px bg-slate-200/80" />}
                                    {action.href ? (
                                        <DropdownMenu.Item asChild disabled={action.disabled}>
                                            <a
                                                href={action.href}
                                                target={action.external ? '_blank' : undefined}
                                                rel={action.external ? 'noopener noreferrer' : undefined}
                                                data-testid={action.testId}
                                                className={`${ITEM_BASE} ${toneClass}`}
                                            >
                                                {inner}
                                            </a>
                                        </DropdownMenu.Item>
                                    ) : (
                                        <DropdownMenu.Item
                                            disabled={action.disabled}
                                            data-testid={action.testId}
                                            onSelect={() => action.onSelect?.()}
                                            className={`${ITEM_BASE} ${toneClass}`}
                                        >
                                            {inner}
                                        </DropdownMenu.Item>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </DropdownMenu.Content>
                </DropdownMenu.Portal>
            </DropdownMenu.Root>
        </div>
    );
}

export interface RowActionsCellProps {
    children: React.ReactNode;
    className?: string;
}

/** End-aligned flex wrapper for combining primary inline row buttons with a RowActionMenu. */
export function RowActionsCell({ children, className = '' }: RowActionsCellProps) {
    return (
        <div
            data-row-click-ignore="true"
            onClick={(e) => e.stopPropagation()}
            className={`inline-flex items-center justify-end gap-1.5 whitespace-nowrap print:hidden ${className}`}
        >
            {children}
        </div>
    );
}
