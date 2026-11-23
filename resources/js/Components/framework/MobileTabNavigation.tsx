import React, { useRef, useEffect } from 'react';

export interface MobileTabItem {
    id: string;
    label: string;
    icon?: string;
    count?: number | string;
    badgeTone?: 'default' | 'success' | 'warning' | 'danger';
    testId?: string;
}

export interface MobileTabNavigationProps {
    tabs: MobileTabItem[];
    activeTab: string;
    onChange: (id: string) => void;
    /** 'scrollable' (default touch pill strip), 'segmented' (fitted pills), or 'dropdown' */
    mobilePresentation?: 'scrollable' | 'segmented' | 'dropdown';
    className?: string;
    testId?: string;
}

export const MobileTabNavigation: React.FC<MobileTabNavigationProps> = ({
    tabs,
    activeTab,
    onChange,
    mobilePresentation = 'scrollable',
    className = '',
    testId = 'mobile-tab-navigation',
}) => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const activeTabRef = useRef<HTMLButtonElement>(null);

    // Auto-scroll active tab into view smoothly on mobile
    useEffect(() => {
        if (activeTabRef.current && scrollContainerRef.current) {
            const container = scrollContainerRef.current;
            const tab = activeTabRef.current;
            const containerLeft = container.getBoundingClientRect().left;
            const tabLeft = tab.getBoundingClientRect().left;
            const tabWidth = tab.offsetWidth;
            const containerWidth = container.offsetWidth;

            const scrollOffset = tabLeft - containerLeft - containerWidth / 2 + tabWidth / 2;
            container.scrollBy({ left: scrollOffset, behavior: 'smooth' });
        }
    }, [activeTab]);

    if (tabs.length === 0) return null;

    return (
        <div data-testid={testId} className={`w-full ${className}`}>
            {/* Mobile Dropdown Presentation if requested */}
            {mobilePresentation === 'dropdown' ? (
                <div className="sm:hidden w-full">
                    <label htmlFor={`${testId}-select`} className="sr-only">
                        Select Category
                    </label>
                    <select
                        id={`${testId}-select`}
                        value={activeTab}
                        onChange={(e) => onChange(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-white border border-slate-200/90 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#122a50]"
                    >
                        {tabs.map((tab) => (
                            <option key={tab.id} value={tab.id}>
                                {tab.label} {tab.count !== undefined ? `(${tab.count})` : ''}
                            </option>
                        ))}
                    </select>
                </div>
            ) : null}

            {/* Scrollable / Segmented Bar for Mobile + Clean Tabs on Tablet/Desktop */}
            <div
                ref={scrollContainerRef}
                className={`w-full overflow-x-auto no-scrollbar scroll-smooth overscroll-x-contain py-1 ${
                    mobilePresentation === 'dropdown' ? 'hidden sm:flex' : 'flex'
                } items-center gap-1.5 sm:gap-2 ${
                    mobilePresentation === 'segmented' ? 'p-1 bg-slate-100/80 rounded-2xl' : ''
                }`}
            >
                {tabs.map((tab) => {
                    const isActive = tab.id === activeTab;
                    return (
                        <button
                            key={tab.id}
                            ref={isActive ? activeTabRef : null}
                            type="button"
                            onClick={() => onChange(tab.id)}
                            data-testid={tab.testId ?? `tab-${tab.id}`}
                            className={`shrink-0 inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[42px] sm:min-h-[38px] rounded-xl text-xs sm:text-sm font-bold transition-all select-none whitespace-nowrap cursor-pointer ${
                                isActive
                                    ? 'bg-[#122a50] text-white shadow-xs'
                                    : 'bg-white sm:bg-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100 active:bg-slate-200 border border-slate-200/80 sm:border-transparent'
                            }`}
                        >
                            {tab.icon && (
                                <i className={`bi ${tab.icon} text-xs`} aria-hidden="true" />
                            )}
                            <span>{tab.label}</span>
                            {tab.count !== undefined && (
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                                        isActive
                                            ? 'bg-white/20 text-white'
                                            : 'bg-slate-200 text-slate-700'
                                    }`}
                                >
                                    {tab.count}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
};
