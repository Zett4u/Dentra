import React from 'react';
import { TOKENS } from '@/Components/framework/tokens';

export interface PageHeaderProps {
    eyebrow?: string;
    title: string;
    subtitle?: string;
    badge?: React.ReactNode;
    actions?: React.ReactNode;
    testId?: string;
    className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
    eyebrow,
    title,
    subtitle,
    badge,
    actions,
    testId = 'page-header',
    className = '',
}) => {
    return (
        <header
            data-testid={testId}
            className={`rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-xs ${className}`.trim()}
        >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                    {eyebrow && (
                        <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700 mb-1">
                            {eyebrow}
                        </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className={TOKENS.typography.pageTitle}>
                            {title}
                        </h1>
                        {badge}
                    </div>
                    {subtitle && (
                        <p className={`mt-1 max-w-3xl ${TOKENS.typography.subText}`}>
                            {subtitle}
                        </p>
                    )}
                </div>
                {actions && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:gap-2.5">
                        {actions}
                    </div>
                )}
            </div>
        </header>
    );
};
