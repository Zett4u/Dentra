/**
 * DENTRA Corporate Design System Tokens
 * Approved Direction: Architectural Clinical Editorial with Humanist Refinement
 */

export const tokens = {
    colors: {
        canvas: '#FAF9F6',
        canvasWarm: '#F3F1EC',
        surfaceCard: '#FFFFFF',
        surfaceSubtle: '#F8FAFC',
        surfaceBorder: '#E2E8F0',
        surfaceBorderStrong: '#CBD5E1',

        inkDisplay: '#0E1726',
        inkNavy: '#122A50',
        inkBody: '#334155',
        inkMuted: '#475569',
        inkSubtle: '#64748B',

        teal: {
            primary: '#0D9488',
            dark: '#0F766E',
            light: '#F0FDFA',
            border: '#CCFBF1',
        },

        gold: {
            hairline: '#C5A059',
            soft: '#FBF7EE',
        },
    },

    typography: {
        fonts: {
            display: '"Manrope", "Inter", system-ui, -apple-system, sans-serif',
            sans: '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            mono: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        },
        scale: {
            heroDisplay: 'clamp(2.25rem, 4.2vw, 3.5rem)',
            sectionHeading: 'clamp(1.625rem, 2.8vw, 2.375rem)',
            subsectionHeading: '1.25rem',
            bodyLead: '1.125rem',
            body: '0.9375rem',
            meta: '0.8125rem',
        },
        tracking: {
            display: '-0.03em',
            heading: '-0.025em',
            normal: '0',
        },
    },

    spacing: {
        sectionY: 'py-16 sm:py-24',
        container: 'max-w-7xl mx-auto px-5 sm:px-6 lg:px-8',
    },

    radii: {
        sm: '6px',
        md: '10px',
        lg: '14px',
        xl: '18px',
        full: '9999px',
    },

    transitions: {
        easeOutExpo: [0.16, 1, 0.3, 1] as const,
        springTab: { type: 'spring' as const, stiffness: 360, damping: 32 },
    },
} as const;
