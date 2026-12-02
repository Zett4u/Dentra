import React from 'react';

export interface DentraLogoProps {
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    showWordmark?: boolean;
    subtitle?: string;
    className?: string;
    glow?: boolean;
    tone?: 'on-light' | 'on-dark' | 'light' | 'dark';
}

const SIZE_MAP = {
    xs: { icon: 'h-6 w-auto', text: 'text-sm tracking-[0.18em]', sub: 'text-[9px]' },
    sm: { icon: 'h-8 w-auto', text: 'text-base tracking-[0.2em]', sub: 'text-[10px]' },
    md: { icon: 'h-10 w-auto', text: 'text-lg tracking-[0.22em]', sub: 'text-[11px]' },
    lg: { icon: 'h-14 w-auto', text: 'text-2xl tracking-[0.25em]', sub: 'text-xs' },
    xl: { icon: 'h-20 w-auto', text: 'text-3xl tracking-[0.28em]', sub: 'text-sm' },
};

export const DentraLogo: React.FC<DentraLogoProps> = ({
    size = 'md',
    showWordmark = true,
    subtitle,
    className = '',
    glow,
    tone = 'on-light',
}) => {
    const s = SIZE_MAP[size];
    const isDarkSurface = tone === 'on-dark' || tone === 'dark';
    const showGlow = glow ?? isDarkSurface;

    return (
        <div className={`inline-flex items-center gap-3 ${className}`}>
            <div className="relative shrink-0 flex items-center justify-center">
                {showGlow && (
                    <div
                        className="absolute inset-0 -m-1 rounded-full bg-cyan-400/20 blur-md pointer-events-none"
                        aria-hidden="true"
                    />
                )}
                <img
                    src="/images/dentra-logo.png"
                    alt="DENTRA Clinical Operating System"
                    className={`${s.icon} relative z-10 object-contain ${
                        isDarkSurface ? 'drop-shadow-[0_2px_12px_rgba(0,192,240,0.35)]' : ''
                    }`}
                />
            </div>

            {showWordmark && (
                <div className="flex flex-col">
                    <span
                        className={`font-black font-sans uppercase ${
                            isDarkSurface ? 'text-[#FAF9F5]' : 'text-[#0E1726]'
                        } ${s.text} leading-none`}
                    >
                        DENTRA
                    </span>
                    {subtitle ? (
                        <span
                            className={`mt-0.5 font-semibold uppercase tracking-wider ${
                                isDarkSurface ? 'text-cyan-400/90' : 'text-[#0F766E]'
                            } ${s.sub}`}
                        >
                            {subtitle}
                        </span>
                    ) : (
                        <span
                            className={`mt-0.5 font-semibold uppercase tracking-[0.15em] ${
                                isDarkSurface ? 'text-zinc-400' : 'text-slate-600'
                            } ${s.sub}`}
                        >
                            Clinical OS
                        </span>
                    )}
                </div>
            )}
        </div>
    );
};

export default DentraLogo;
