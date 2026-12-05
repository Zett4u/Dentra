import React, { useEffect, useState } from 'react';
import {
    LoadingSkeletonCard,
    LoadingSkeletonTable,
    LoadingSkeletonTimeline,
} from './StateFeedback';

/**
 * Delay surfacing route skeletons slightly so near-instant cache/redirect visits never flash.
 */
export function useDelayedLoading(isLoading: boolean, delayMs = 150): boolean {
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (!isLoading) {
            setVisible(false);
            return;
        }
        if (delayMs <= 0) {
            setVisible(true);
            return;
        }

        const timer = window.setTimeout(() => {
            setVisible(true);
        }, delayMs);

        return () => window.clearTimeout(timer);
    }, [isLoading, delayMs]);

    return visible;
}

export const MobileCardsSkeleton: React.FC<{ count?: number; label?: string }> = ({
    count = 4,
    label = 'Loading mobile records...',
}) => (
    <div
        role="status"
        aria-busy="true"
        aria-label={label}
        data-testid="mobile-cards-skeleton"
        className="space-y-2.5"
    >
        <span className="sr-only">{label}</span>
        {Array.from({ length: count }).map((_, index) => (
            <div
                key={index}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs space-y-3"
            >
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="dentra-skeleton h-10 w-10 rounded-full shrink-0" />
                        <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="dentra-skeleton h-4 w-3/4 rounded" />
                            <div className="dentra-skeleton h-3 w-1/2 rounded" />
                        </div>
                    </div>
                    <div className="dentra-skeleton h-6 w-16 rounded-full shrink-0" />
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="dentra-skeleton h-3 w-24 rounded" />
                    <div className="dentra-skeleton h-8 w-20 rounded-lg" />
                </div>
            </div>
        ))}
    </div>
);

export const SlotChipsSkeleton: React.FC<{ count?: number; label?: string }> = ({
    count = 6,
    label = 'Loading available appointment slots...',
}) => (
    <div
        role="status"
        aria-busy="true"
        aria-label={label}
        data-testid="slot-chips-skeleton"
        className="space-y-2"
    >
        <span className="sr-only">{label}</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Array.from({ length: count }).map((_, index) => (
                <div
                    key={index}
                    className="h-10 rounded-lg border border-slate-200/80 bg-slate-50 p-2 flex items-center justify-between gap-2"
                >
                    <div className="dentra-skeleton h-3.5 w-16 rounded" />
                    <div className="dentra-skeleton h-4 w-8 rounded-full" />
                </div>
            ))}
        </div>
    </div>
);

export const DashboardSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading dashboard..."
        data-testid="skeleton-dashboard"
        className="space-y-6"
    >
        <span className="sr-only">Loading dashboard...</span>
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-2">
                <div className="dentra-skeleton h-6 w-52 rounded-lg" />
                <div className="dentra-skeleton h-3.5 w-72 rounded" />
            </div>
            <div className="dentra-skeleton h-9 w-36 rounded-xl" />
        </div>
        <LoadingSkeletonCard count={4} label="Loading dashboard metrics..." />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
            <div className="lg:col-span-7">
                <LoadingSkeletonTable rows={5} label="Loading today schedule..." />
            </div>
            <div className="lg:col-span-5">
                <LoadingSkeletonTimeline items={4} label="Loading activity stream..." />
            </div>
        </div>
    </div>
);

export const PatientRegistrySkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading patients directory..."
        data-testid="skeleton-patients"
        className="space-y-5"
    >
        <span className="sr-only">Loading patients directory...</span>
        <LoadingSkeletonCard count={4} label="Loading patient registry metrics..." />
        <div className="hidden md:block">
            <LoadingSkeletonTable rows={6} label="Loading patients table..." />
        </div>
        <div className="md:hidden">
            <MobileCardsSkeleton count={4} label="Loading patient cards..." />
        </div>
    </div>
);

export const PatientProfileSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading patient profile..."
        data-testid="skeleton-patient-profile"
        className="space-y-5"
    >
        <span className="sr-only">Loading patient profile...</span>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                    <div className="dentra-skeleton h-12 w-12 sm:h-14 sm:w-14 rounded-full shrink-0" />
                    <div className="space-y-2">
                        <div className="dentra-skeleton h-5 w-48 rounded" />
                        <div className="dentra-skeleton h-3.5 w-36 rounded" />
                    </div>
                </div>
                <div className="flex gap-2">
                    <div className="dentra-skeleton h-9 w-24 rounded-xl" />
                    <div className="dentra-skeleton h-9 w-28 rounded-xl" />
                </div>
            </div>
            <div className="flex gap-2 overflow-x-hidden pt-2 border-t border-slate-100">
                {[0, 1, 2, 3, 4].map((tab) => (
                    <div key={tab} className="dentra-skeleton h-8 w-24 rounded-lg shrink-0" />
                ))}
            </div>
        </div>
        <LoadingSkeletonCard count={4} label="Loading patient overview..." />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7">
                <LoadingSkeletonTimeline items={4} label="Loading patient clinical history..." />
            </div>
            <div className="lg:col-span-5">
                <LoadingSkeletonTable rows={4} label="Loading patient upcoming visits..." />
            </div>
        </div>
    </div>
);

export const CalendarSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading appointment calendar..."
        data-testid="skeleton-calendar"
        className="p-4 sm:p-6 space-y-4"
    >
        <span className="sr-only">Loading appointment calendar...</span>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
            <div className="flex items-center gap-2">
                <div className="dentra-skeleton h-9 w-24 rounded-lg" />
                <div className="dentra-skeleton h-9 w-36 rounded-lg" />
            </div>
            <div className="flex items-center gap-2">
                <div className="dentra-skeleton h-9 w-28 rounded-lg" />
                <div className="dentra-skeleton h-9 w-32 rounded-xl" />
            </div>
        </div>
        <div className="hidden md:grid grid-cols-12 gap-4">
            <div className="col-span-3 rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3">
                <div className="dentra-skeleton h-40 w-full rounded-xl" />
                <div className="dentra-skeleton h-4 w-28 rounded" />
                <div className="dentra-skeleton h-20 w-full rounded-lg" />
            </div>
            <div className="col-span-9 rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3">
                <div className="grid grid-cols-7 gap-2">
                    {Array.from({ length: 21 }).map((_, idx) => (
                        <div key={idx} className="dentra-skeleton h-20 rounded-lg" />
                    ))}
                </div>
            </div>
        </div>
        <div className="md:hidden">
            <MobileCardsSkeleton count={4} label="Loading mobile calendar agenda..." />
        </div>
    </div>
);

export const ClinicalWorkspaceSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading clinical workspace..."
        data-testid="skeleton-clinical"
        className="space-y-5"
    >
        <span className="sr-only">Loading clinical workspace...</span>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="dentra-skeleton h-6 w-56 rounded" />
                <div className="dentra-skeleton h-9 w-32 rounded-xl" />
            </div>
            <div className="grid grid-cols-8 gap-2 pt-2">
                {Array.from({ length: 16 }).map((_, idx) => (
                    <div key={idx} className="dentra-skeleton h-10 rounded-md" />
                ))}
            </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6">
                <LoadingSkeletonTimeline items={4} label="Loading SOAP notes..." />
            </div>
            <div className="lg:col-span-6">
                <LoadingSkeletonTable rows={4} label="Loading treatment ledger..." />
            </div>
        </div>
    </div>
);

export const BillingSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading billing hub..."
        data-testid="skeleton-billing"
        className="space-y-5"
    >
        <span className="sr-only">Loading billing hub...</span>
        <LoadingSkeletonCard count={4} label="Loading billing metrics..." />
        <div className="hidden md:block">
            <LoadingSkeletonTable rows={6} label="Loading invoices table..." />
        </div>
        <div className="md:hidden">
            <MobileCardsSkeleton count={4} label="Loading invoices..." />
        </div>
    </div>
);

export const WorkforceSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading workforce console..."
        data-testid="skeleton-workforce"
        className="space-y-5"
    >
        <span className="sr-only">Loading workforce console...</span>
        <LoadingSkeletonCard count={3} label="Loading seat governance summary..." />
        <div className="hidden md:block">
            <LoadingSkeletonTable rows={5} label="Loading workforce members..." />
        </div>
        <div className="md:hidden">
            <MobileCardsSkeleton count={4} label="Loading workforce cards..." />
        </div>
    </div>
);

export const ReportsSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading clinic reports..."
        data-testid="skeleton-reports"
        className="space-y-5"
    >
        <span className="sr-only">Loading clinic reports...</span>
        <LoadingSkeletonCard count={4} label="Loading report metrics..." />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3">
                <div className="dentra-skeleton h-4 w-40 rounded" />
                <div className="dentra-skeleton h-44 w-full rounded-xl" />
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3">
                <div className="dentra-skeleton h-4 w-40 rounded" />
                <div className="dentra-skeleton h-44 w-full rounded-xl" />
            </div>
        </div>
        <LoadingSkeletonTable rows={4} label="Loading breakdown table..." />
    </div>
);

export const FollowUpSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading follow-up center..."
        data-testid="skeleton-followup"
        className="space-y-5"
    >
        <span className="sr-only">Loading follow-up center...</span>
        <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3, 4].map((pill) => (
                <div key={pill} className="dentra-skeleton h-9 w-28 rounded-full" />
            ))}
        </div>
        <div className="hidden md:block">
            <LoadingSkeletonTable rows={5} label="Loading follow-up queue..." />
        </div>
        <div className="md:hidden">
            <MobileCardsSkeleton count={4} label="Loading follow-up cards..." />
        </div>
    </div>
);

export const NotificationDrawerSkeleton: React.FC = () => (
    <div
        role="status"
        aria-busy="true"
        aria-label="Loading details..."
        data-testid="skeleton-notification-drawer"
        className="space-y-4"
    >
        <span className="sr-only">Loading details...</span>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-2">
            <div className="dentra-skeleton h-4 w-40 rounded" />
            <div className="dentra-skeleton h-3 w-56 rounded" />
        </div>
        <LoadingSkeletonTimeline items={3} label="Loading entries..." />
    </div>
);

export const RouteTransitionSkeleton: React.FC<{ path: string }> = ({ path }) => {
    const cleanPath = (path.split('?')[0] ?? path).toLowerCase();

    if (/^\/app\/patients\/\d+/.test(cleanPath)) {
        return <PatientProfileSkeleton />;
    }
    if (cleanPath.startsWith('/app/patients')) {
        return <PatientRegistrySkeleton />;
    }
    if (cleanPath.startsWith('/app/calendar')) {
        return <CalendarSkeleton />;
    }
    if (cleanPath.startsWith('/app/clinical') || cleanPath.startsWith('/app/dcc')) {
        return <ClinicalWorkspaceSkeleton />;
    }
    if (cleanPath.startsWith('/app/billing') || cleanPath.startsWith('/app/packages')) {
        return <BillingSkeleton />;
    }
    if (
        cleanPath.startsWith('/app/admin/workforce') ||
        cleanPath.startsWith('/app/admin/staff') ||
        cleanPath.startsWith('/app/admin/doctors') ||
        cleanPath.startsWith('/app/admin/invitations') ||
        cleanPath.startsWith('/app/admin/team')
    ) {
        return <WorkforceSkeleton />;
    }
    if (cleanPath.startsWith('/app/admin/reports')) {
        return <ReportsSkeleton />;
    }
    if (cleanPath.startsWith('/app/follow-ups')) {
        return <FollowUpSkeleton />;
    }

    return <DashboardSkeleton />;
};
