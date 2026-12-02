/**
 * DENTRA V2 Design System Tokens & Constants
 *
 * Centralized design tokens establishing cohesive colors, touch targets,
 * corner radii, and spacing standards across all application modules.
 */

export const TOKENS = {
    colors: {
        brandNavy: '#122a50',
        brandNavyHover: '#1a3a6c',
        brandTeal: '#0d9488',
        brandTealDark: '#0f766e',
        brandTealHover: '#0f766e',
        brandTealLight: '#f0fdfa',
        brandEmerald: '#059669',
        brandAmber: '#d97706',
        brandRose: '#e11d48',
        surfaceBorder: 'border-slate-200/80',
        surfaceMuted: 'bg-slate-50/80',
        textPrimary: 'text-slate-900',
        textSecondary: 'text-slate-600',
        textMuted: 'text-slate-500',
    },
    elevation: {
        level1: 'shadow-xs',
        level2: 'shadow-sm',
        level3: 'shadow-md',
        level4: 'shadow-xl',
    },
    touch: {
        minTarget: 'min-h-[44px]',
        minTargetCompact: 'min-h-[38px]',
        actionPadding: 'px-4 py-2.5',
    },
    radius: {
        card: 'rounded-2xl',
        control: 'rounded-xl',
        pill: 'rounded-full',
    },
    layout: {
        pagePadding: 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-6 pb-28 sm:pb-12',
        cardSurface: 'bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden',
        headerSurface: 'bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs',
    },
    typography: {
        pageTitle: 'text-xl sm:text-2xl font-black text-[#122a50] tracking-tight leading-tight',
        sectionTitle: 'text-base sm:text-lg font-bold text-[#122a50] tracking-tight',
        panelTitle: 'text-sm sm:text-base font-bold text-slate-900 tracking-tight',
        bodyText: 'text-xs sm:text-sm text-slate-600',
        subText: 'text-[11px] sm:text-xs text-slate-500 font-medium',
    },
} as const;
