import React from 'react';

export interface PageHeaderProps {
    eyebrow?: string;
    title: string;
    subtitle?: string;
    badge?: React.ReactNode;
    actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
    eyebrow,
    title,
    subtitle,
    badge,
    actions,
}) => {
    return (
        <header className="border-b border-[#dfe6e8] bg-white px-4 py-5 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                    {eyebrow && (
                        <p className="text-xs font-semibold uppercase tracking-wider text-[#354a78]">
                            {eyebrow}
                        </p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2.5">
                        <h1 className="text-xl font-bold tracking-tight text-[#122a50] sm:text-2xl">
                            {title}
                        </h1>
                        {badge}
                    </div>
                    {subtitle && (
                        <p className="mt-1 text-sm text-slate-500 max-w-3xl">
                            {subtitle}
                        </p>
                    )}
                </div>
                {actions && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                        {actions}
                    </div>
                )}
            </div>
        </header>
    );
};
