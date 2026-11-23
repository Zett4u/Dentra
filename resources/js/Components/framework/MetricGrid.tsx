import React from 'react';
import { HomeMetricCard } from '@/Components/Home/HomeMetricCard';

export interface MetricItem {
    id?: string;
    label: string;
    value: string | number;
    sublabel?: string;
    badge?: string;
    badgeVariant?: 'success' | 'warning' | 'urgent' | 'info' | 'neutral';
    href?: string;
    icon?: string;
    testId?: string;
}

export interface MetricGridProps {
    metrics: MetricItem[];
    columns?: 2 | 3 | 4;
    className?: string;
    testId?: string;
}

export const MetricGrid: React.FC<MetricGridProps> = ({
    metrics,
    columns = 4,
    className = '',
    testId = 'metric-grid',
}) => {
    const colClasses = {
        2: 'grid-cols-2',
        3: 'grid-cols-1 sm:grid-cols-3',
        4: 'grid-cols-2 sm:grid-cols-4',
    }[columns];

    return (
        <div
            data-testid={testId}
            className={`grid ${colClasses} gap-2.5 sm:gap-3 ${className}`.trim()}
        >
            {metrics.map((metric, idx) => (
                <HomeMetricCard
                    key={metric.id || `metric-${idx}`}
                    label={metric.label}
                    value={metric.value}
                    sublabel={metric.sublabel}
                    badge={metric.badge}
                    badgeVariant={metric.badgeVariant}
                    href={metric.href}
                    testId={metric.testId || `metric-card-${idx}`}
                />
            ))}
        </div>
    );
};
