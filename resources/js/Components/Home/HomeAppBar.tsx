import React from 'react';

export interface HomeAppBarProps {
    clinicName: string;
    branchName: string;
    roleLabel: string;
    userGreeting: string;
    dateLabel: string;
    isAdmin?: boolean;
    adminMode?: 'all_in_one' | 'team_based';
    onModeChange?: (mode: 'all_in_one' | 'team_based') => void;
}

export const HomeAppBar: React.FC<HomeAppBarProps> = ({
    clinicName,
    branchName,
    roleLabel,
    userGreeting,
    dateLabel,
    isAdmin = false,
    adminMode = 'all_in_one',
    onModeChange,
}) => {
    return (
        <header
            data-testid="home-app-bar"
            className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 -mx-4 px-4 sm:-mx-6 sm:px-6 py-3 transition-all"
        >
            <div className="max-w-7xl mx-auto space-y-2">
                {/* Top Context Row */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-bold text-teal-700 uppercase tracking-wider truncate">
                            {clinicName}
                        </span>
                        <span className="text-slate-300 text-xs shrink-0">·</span>
                        <span className="text-[11px] text-slate-600 font-medium truncate">
                            {branchName}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <span
                            data-testid="home-role-badge"
                            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#122a50]/[0.07] text-[#122a50] border border-[#122a50]/15"
                        >
                            {roleLabel}
                        </span>
                    </div>
                </div>

                {/* Main Greeting & Page Title Row */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div className="min-w-0">
                        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#122a50] truncate leading-tight">
                            {userGreeting}
                        </h1>
                        <p className="text-[11px] sm:text-xs text-slate-500 font-medium mt-0.5">
                            {dateLabel}
                        </p>
                    </div>

                    {/* Admin Segmented Selector: All-in-One vs Team-Based (Desktop & Tablet) */}
                    {isAdmin && onModeChange && (
                        <div
                            data-testid="admin-mode-selector"
                            className="hidden sm:flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/80 shrink-0 self-start sm:self-auto"
                            role="tablist"
                            aria-label="Admin Operations View Mode"
                        >
                            <button
                                type="button"
                                role="tab"
                                aria-selected={adminMode === 'all_in_one'}
                                data-testid="mode-tab-all-in-one"
                                onClick={() => onModeChange('all_in_one')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[36px] flex items-center justify-center cursor-pointer ${adminMode === 'all_in_one'
                                    ? 'bg-white text-[#122a50] shadow-xs border border-slate-200/80 font-bold'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                    }`}
                            >
                                All-in-One
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={adminMode === 'team_based'}
                                data-testid="mode-tab-team-based"
                                onClick={() => onModeChange('team_based')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all min-h-[36px] flex items-center justify-center cursor-pointer ${adminMode === 'team_based'
                                    ? 'bg-white text-[#122a50] shadow-xs border border-slate-200/80 font-bold'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                                    }`}
                            >
                                Team-Based
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
};
