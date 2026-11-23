import React from 'react';
import { TOKENS } from './tokens';

export interface PageHeaderProps {
    title: string;
    subtitle?: string;
    eyebrow?: string;
    badge?: React.ReactNode;
    actions?: React.ReactNode;
    testId?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
    title,
    subtitle,
    eyebrow,
    badge,
    actions,
    testId = 'page-header',
}) => {
    return (
        <div data-testid={testId} className="space-y-3">
            {/* Context Eyebrow / Breadcrumb */}
            {eyebrow && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-700 uppercase tracking-wider">
                    <span>{eyebrow}</span>
                </div>
            )}

            {/* Title & Actions Row */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className={TOKENS.typography.pageTitle}>
                            {title}
                        </h1>
                        {badge && (
                            <div className="shrink-0">{badge}</div>
                        )}
                    </div>
                    {subtitle && (
                        <p className={`mt-1 max-w-3xl ${TOKENS.typography.subText}`}>
                            {subtitle}
                        </p>
                    )}
                </div>

                {/* Primary Action Cluster — Responsive Stack on Mobile */}
                {actions && (
                    <div className="w-full sm:w-auto shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5">
                        {actions}
                    </div>
                )}
            </div>
        </div>
    );
};
