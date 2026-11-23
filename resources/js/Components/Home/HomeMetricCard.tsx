import React from 'react';
import { Link } from '@inertiajs/react';
import { TapScale } from '@/Components/mobile/MotionPrimitives';

export interface HomeMetricCardProps {
    label: string;
    value: number | string;
    sublabel?: string;
    badge?: string;
    badgeVariant?: 'neutral' | 'success' | 'warning' | 'urgent' | 'info';
    href?: string;
    testId?: string;
}

function getBadgeStyles(variant?: string): string {
    switch (variant) {
        case 'success':
            return 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
        case 'warning':
            return 'bg-amber-50 text-amber-800 border-amber-200/80';
        case 'urgent':
            return 'bg-rose-50 text-rose-700 border-rose-200/80';
        case 'info':
            return 'bg-sky-50 text-sky-700 border-sky-200/80';
        default:
            return 'bg-slate-100 text-slate-600 border-slate-200/80';
    }
}

export const HomeMetricCard: React.FC<HomeMetricCardProps> = ({
    label,
    value,
    sublabel,
    badge,
    badgeVariant = 'neutral',
    href,
    testId,
}) => {
    const content = (
        <div
            data-testid={testId}
            className="flex flex-col justify-between p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs hover:border-teal-400/80 transition-all min-h-[96px] h-full select-none"
        >
            <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-600 leading-snug break-words">
                    {label}
                </span>
                {badge && (
                    <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${getBadgeStyles(
                            badgeVariant
                        )} shrink-0`}
                    >
                        {badge}
                    </span>
                )}
            </div>

            <div className="mt-2 flex items-baseline justify-between gap-2">
                <div className="text-xl sm:text-2xl font-bold tracking-tight text-[#122a50] tabular-nums leading-none">
                    {value}
                </div>
                {sublabel && (
                    <span className="text-[11px] text-slate-500 font-medium truncate">{sublabel}</span>
                )}
            </div>
        </div>
    );

    if (href) {
        return (
            <TapScale className="h-full">
                <Link href={href} className="no-underline block h-full min-h-[44px]">
                    {content}
                </Link>
            </TapScale>
        );
    }

    return content;
};
