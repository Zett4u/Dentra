import React from 'react';
import { TOKENS } from './tokens';

export interface ContentPanelProps {
    title?: string;
    subtitle?: string;
    badge?: React.ReactNode;
    headerActions?: React.ReactNode;
    toolbar?: React.ReactNode;
    footer?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
    bodyClassName?: string;
    noPadding?: boolean;
    testId?: string;
}

export const ContentPanel: React.FC<ContentPanelProps> = ({
    title,
    subtitle,
    badge,
    headerActions,
    toolbar,
    footer,
    children,
    className = '',
    bodyClassName = '',
    noPadding = false,
    testId,
}) => {
    const hasHeader = Boolean(title || subtitle || badge || headerActions);

    return (
        <section
            data-testid={testId}
            className={`${TOKENS.layout.cardSurface} ${className}`.trim()}
        >
            {/* Optional Panel Header */}
            {hasHeader && (
                <div className="p-4 sm:p-5 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            {title && (
                                <h2 className={TOKENS.typography.panelTitle}>
                                    {title}
                                </h2>
                            )}
                            {badge && <div>{badge}</div>}
                        </div>
                        {subtitle && (
                            <p className={`mt-0.5 ${TOKENS.typography.subText}`}>
                                {subtitle}
                            </p>
                        )}
                    </div>

                    {headerActions && (
                        <div className="shrink-0 flex items-center gap-2 self-start sm:self-auto w-full sm:w-auto justify-end">
                            {headerActions}
                        </div>
                    )}
                </div>
            )}

            {/* Optional Toolbar Slot (Search, Filters, Column Visibility) */}
            {toolbar && (
                <div className="border-b border-slate-200/80 bg-slate-50/50 p-3 sm:p-4">
                    {toolbar}
                </div>
            )}

            {/* Main Panel Content */}
            <div className={noPadding ? bodyClassName : `p-4 sm:p-6 ${bodyClassName}`.trim()}>
                {children}
            </div>

            {/* Optional Footer Slot (Pagination, Action Row) */}
            {footer && (
                <div className="border-t border-slate-200/80 bg-slate-50/50 px-4 py-3 sm:px-6">
                    {footer}
                </div>
            )}
        </section>
    );
};
