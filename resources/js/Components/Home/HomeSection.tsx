import React from 'react';

export interface HomeSectionProps {
    title: string;
    subtitle?: string;
    action?: React.ReactNode;
    badge?: React.ReactNode;
    testId?: string;
    className?: string;
    children: React.ReactNode;
}

export const HomeSection: React.FC<HomeSectionProps> = ({
    title,
    subtitle,
    action,
    badge,
    testId,
    className = '',
    children,
}) => {
    return (
        <section data-testid={testId} aria-label={title} className={`space-y-2.5 ${className}`}>
            <div className="flex items-center justify-between px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 truncate">
                        {title}
                    </h2>
                    {badge}
                </div>
                {action ? (
                    <div className="shrink-0">{action}</div>
                ) : subtitle ? (
                    <span className="text-[11px] text-slate-500 font-medium truncate shrink-0 hidden sm:inline">{subtitle}</span>
                ) : null}
            </div>
            {children}
        </section>
    );
};
