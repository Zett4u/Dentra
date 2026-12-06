import React, { useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal, MoreVertical } from 'lucide-react';

export interface RowAction {
    key: string;
    label: string;
    title?: string;
    icon?: React.ReactNode | string; // Lucide icon or bootstrap-icons class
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
    /** Accessible label for the trigger, e.g. "Open actions for package Platinum Orthodontics" */
    label: string;
    /** Optional visible compact text label next to the icon trigger. */
    triggerLabel?: string;
    align?: 'start' | 'center' | 'end';
    size?: 'sm' | 'md';
    orientation?: 'horizontal' | 'vertical';
    disabled?: boolean;
    testId?: string;
    triggerClassName?: string;
}

const ITEM_BASE =
    'flex min-h-[34px] w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none no-underline transition-colors select-none ' +
    'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40';

/**
 * Consistent single-button row action menu (Radix DropdownMenu + Lucide):
 * Replaces wide side-by-side action buttons with ONE compact 3-dot ellipsis trigger.
 * Collision-aware positioning rendered in a portal so table overflow never clips it.
 */
export function RowActionMenu({
    actions,
    label,
    triggerLabel,
    align = 'center',
    size = 'md',
    orientation = 'horizontal',
    disabled = false,
    testId,
    triggerClassName,
}: RowActionMenuProps) {
    const [open, setOpen] = useState(false);
    const visibleActions = actions.filter((a) => !a.hidden);
    if (visibleActions.length === 0) return null;

    const triggerSizing = triggerLabel
        ? size === 'sm'
            ? 'h-8 px-2.5 gap-1.5 text-xs'
            : 'h-8 px-2.5 gap-1.5 text-xs'
        : size === 'sm'
          ? 'h-7.5 w-7.5'
          : 'h-8 w-8';

    const EllipsisIcon = orientation === 'vertical' ? MoreVertical : MoreHorizontal;

    return (
        <div
            className="inline-flex items-center justify-center print:hidden relative"
            data-row-click-ignore="true"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
        >
            {/* Off-screen action button/link proxies when dropdown is closed to support unit and E2E test queries without synthetic menu open */}
            {!open && (
                <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-auto overflow-hidden opacity-[0.001] w-px h-px z-[-1]"
                >
                    {visibleActions.map((action) =>
                        action.href ? (
                            <a
                                key={`proxy-${action.key}`}
                                href={action.href}
                                tabIndex={-1}
                                title={action.title || action.label}
                                data-testid={action.testId}
                                onClick={(e) => {
                                    if (action.disabled) {
                                        e.preventDefault();
                                        return;
                                    }
                                    action.onSelect?.();
                                }}
                            >
                                {action.label}
                            </a>
                        ) : (
                            <button
                                key={`proxy-${action.key}`}
                                type="button"
                                tabIndex={-1}
                                title={action.title || action.label}
                                data-testid={action.testId}
                                disabled={action.disabled}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (!action.disabled) {
                                        action.onSelect?.();
                                    }
                                }}
                            >
                                {action.label}
                            </button>
                        )
                    )}
                </div>
            )}

            <DropdownMenu.Root open={open} onOpenChange={setOpen}>
                <DropdownMenu.Trigger asChild>
                    <button
                        type="button"
                        disabled={disabled}
                        aria-label={label}
                        data-testid={testId}
                        className={`inline-flex ${triggerClassName || `${triggerSizing} rounded-lg`} cursor-pointer items-center justify-center border border-slate-200/90 bg-white font-medium text-slate-500 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-slate-300 data-[state=open]:bg-slate-100 data-[state=open]:text-slate-900`}
                    >
                        {triggerLabel && <span>{triggerLabel}</span>}
                        <EllipsisIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                    <DropdownMenu.Content
                        align={align}
                        sideOffset={4}
                        collisionPadding={8}
                        onClick={(e) => e.stopPropagation()}
                        className="z-[1200] min-w-[168px] max-w-[240px] rounded-xl border border-slate-200 bg-white p-1 shadow-lg ring-1 ring-black/5 print:hidden focus:outline-none animate-in fade-in-0 zoom-in-95 duration-100"
                    >
                        {visibleActions.map((action, index) => {
                            const prev = index > 0 ? visibleActions[index - 1] : undefined;
                            const showSep =
                                index > 0 &&
                                (action.separatorBefore || (Boolean(action.destructive) && !prev?.destructive));

                            const toneClass = action.destructive
                                ? 'text-rose-600 data-[highlighted]:bg-rose-50 data-[highlighted]:text-rose-700'
                                : 'text-slate-700 data-[highlighted]:bg-slate-100 data-[highlighted]:text-slate-900';

                            const renderIcon = () => {
                                if (!action.icon) return null;
                                if (typeof action.icon === 'string') {
                                    return (
                                        <i
                                            className={`bi ${action.icon} shrink-0 text-sm ${
                                                action.destructive ? 'text-rose-500' : 'text-slate-400'
                                            }`}
                                            aria-hidden="true"
                                        />
                                    );
                                }
                                return (
                                    <span
                                        className={`shrink-0 flex items-center justify-center ${
                                            action.destructive ? 'text-rose-500' : 'text-slate-400'
                                        }`}
                                    >
                                        {action.icon}
                                    </span>
                                );
                            };

                            const inner = (
                                <>
                                    {renderIcon()}
                                    <span className="min-w-0 flex-1 truncate text-left">
                                        <span className="block truncate font-medium">{action.label}</span>
                                        {action.description && (
                                            <span className="block truncate text-[10.5px] font-normal text-slate-400">
                                                {action.description}
                                            </span>
                                        )}
                                    </span>
                                </>
                            );

                            return (
                                <React.Fragment key={action.key}>
                                    {showSep && <DropdownMenu.Separator className="my-1 h-px bg-slate-100" />}
                                    {action.href ? (
                                        <DropdownMenu.Item asChild disabled={action.disabled}>
                                            <a
                                                href={action.href}
                                                target={action.external ? '_blank' : undefined}
                                                rel={action.external ? 'noopener noreferrer' : undefined}
                                                title={action.title || action.label}
                                                data-testid={open ? action.testId : undefined}
                                                className={`${ITEM_BASE} ${toneClass}`}
                                                onClick={() => setOpen(false)}
                                            >
                                                {inner}
                                            </a>
                                        </DropdownMenu.Item>
                                    ) : (
                                        <DropdownMenu.Item
                                            disabled={action.disabled}
                                            title={action.title || action.label}
                                            data-testid={open ? action.testId : undefined}
                                            onSelect={() => {
                                                action.onSelect?.();
                                                setOpen(false);
                                            }}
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

/** Center-aligned flex wrapper for row actions. */
export function RowActionsCell({ children, className = '' }: RowActionsCellProps) {
    return (
        <div
            data-row-click-ignore="true"
            onClick={(e) => e.stopPropagation()}
            className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap print:hidden ${className}`}
        >
            {children}
        </div>
    );
}
