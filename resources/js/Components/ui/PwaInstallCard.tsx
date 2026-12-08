import { useEffect, useState } from 'react';
import { Link } from '@inertiajs/react';
import { ArrowRight, Bell, CheckCircle2, Download, Laptop, Share, ShieldCheck, Smartphone, X, Zap } from 'lucide-react';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import {
    dismissPwaInstallPrompt,
    getPlatformInstallGuidance,
    getPwaInstallState,
    promptNativePwaInstall,
    subscribePwaInstallState,
    type PwaInstallState,
} from '@/lib/pwaInstall';

interface PwaInstallCardProps {
    appName?: string;
    logoUrl?: string | null;
    mode?: 'banner' | 'contextual' | 'settings';
}

export function PwaInstallCard({
    appName = 'DENTRA',
    logoUrl = null,
    mode = 'banner',
}: PwaInstallCardProps) {
    const [state, setState] = useState<PwaInstallState>(() => getPwaInstallState());
    const [installing, setInstalling] = useState(false);

    useEffect(() => {
        setState(getPwaInstallState());
        return subscribePwaInstallState(() => {
            setState(getPwaInstallState());
        });
    }, []);

    const handleInstallClick = async () => {
        if (!state.canPromptInstall || installing) return;
        setInstalling(true);
        try {
            await promptNativePwaInstall();
        } finally {
            setInstalling(false);
            setState(getPwaInstallState());
        }
    };

    const iconSrc = logoUrl || '/images/pwa/icon-192.png';
    const guidance = getPlatformInstallGuidance(state.platform, appName);

    // 1. Standalone Installed Mode
    if (state.isStandalone) {
        if (mode === 'banner') {
            return null;
        }

        if (mode === 'contextual') {
            return (
                <div
                    data-testid="pwa-installed-badge"
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900"
                >
                    <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span className="font-semibold">{appName} is installed</span>
                    </div>
                    <Link
                        href="/app/settings/app"
                        className="text-[11px] font-semibold text-emerald-800 underline"
                    >
                        Details
                    </Link>
                </div>
            );
        }
    }

    // 2. Dashboard Banner Mode
    if (mode === 'banner') {
        const supportsPromotion = state.canPromptInstall || state.isIosSafari;
        if (!supportsPromotion || state.isDismissed) {
            return null;
        }

        return (
            <div
                data-testid="pwa-install-banner"
                className="relative mx-4 mt-3 flex shrink-0 flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 pr-11 shadow-2xs sm:mx-6 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:pr-4"
            >
                <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                    <img
                        src={iconSrc}
                        alt={appName}
                        className="h-10 w-10 shrink-0 rounded-xl border border-slate-200/80 bg-slate-50 object-contain p-1"
                    />
                    <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-bold text-[#122a50] truncate">
                            Install {appName}
                        </p>
                        {state.canPromptInstall ? (
                            <p className="mt-0.5 text-xs leading-snug text-slate-600">
                                Open directly from your home screen or desktop without browser tabs.
                            </p>
                        ) : (
                            <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs leading-snug text-slate-600" data-testid="pwa-ios-instructions">
                                <span>Tap</span>
                                <Share className="inline h-3.5 w-3.5 text-[#0d9488]" aria-hidden="true" />
                                <strong className="text-slate-800">Share</strong>
                                <span>then</span>
                                <strong className="text-slate-800">Add to Home Screen</strong>.
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 pl-[52px] sm:pl-0">
                    {state.canPromptInstall ? (
                        <button
                            type="button"
                            disabled={installing}
                            onClick={() => void handleInstallClick()}
                            data-testid="btn-pwa-install"
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#0d9488] px-4 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-[#0f766e] disabled:opacity-50 cursor-pointer"
                        >
                            <Download className="h-3.5 w-3.5" />
                            <span>{installing ? 'Installing…' : 'Install now'}</span>
                        </button>
                    ) : (
                        <Link
                            href="/app/settings/app"
                            data-testid="link-pwa-install-guide"
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-[#122a50] hover:bg-slate-100 no-underline"
                        >
                            <span>Setup steps</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                    )}

                    <button
                        type="button"
                        onClick={() => dismissPwaInstallPrompt()}
                        aria-label="Dismiss install banner"
                        data-testid="btn-pwa-dismiss"
                        className="absolute right-2.5 top-2.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer sm:static"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>
        );
    }

    // 3. Profile / More Contextual Row Mode
    if (mode === 'contextual') {
        return (
            <div
                data-testid="pwa-install-contextual"
                className="flex flex-col gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/40 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
                <div className="flex min-w-0 items-center gap-3">
                    {logoUrl ? (
                        <img
                            src={logoUrl}
                            alt={appName}
                            className="h-9 w-9 shrink-0 rounded-xl border border-slate-200/80 bg-white object-contain p-1"
                        />
                    ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-teal-200/70 bg-teal-50 text-[#0d9488]">
                            <Download className="h-4 w-4" aria-hidden="true" />
                        </div>
                    )}
                    <div className="min-w-0">
                        <p className="text-xs font-bold text-[#122a50] truncate">Install {appName}</p>
                        <p className="text-[11px] leading-snug text-slate-500">
                            {state.canPromptInstall
                                ? 'Open outside your browser from desktop or home screen.'
                                : 'See setup steps and installation status for this device.'}
                        </p>
                    </div>
                </div>

                {state.canPromptInstall ? (
                    <button
                        type="button"
                        disabled={installing}
                        onClick={() => void handleInstallClick()}
                        data-testid="btn-pwa-install"
                        className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0d9488] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0f766e] disabled:opacity-50 cursor-pointer"
                    >
                        <Download className="h-3.5 w-3.5" />
                        <span>{installing ? 'Installing…' : 'Install now'}</span>
                    </button>
                ) : (
                    <Link
                        href="/app/settings/app"
                        data-testid="link-pwa-settings"
                        className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#122a50] hover:bg-slate-50 no-underline shadow-2xs"
                    >
                        <span>Setup guide</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                )}
            </div>
        );
    }

    // 4. Permanent Settings -> App & Installation Full Mode
    const statusBadge =
        state.status === 'installed'
            ? { tone: 'success' as const, label: 'Installed' }
            : state.status === 'available'
                ? { tone: 'info' as const, label: 'Available' }
                : { tone: 'neutral' as const, label: 'Instructions' };

    return (
        <div
            data-testid="pwa-install-settings-card"
            className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-2xs"
        >
            <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                    <img
                        src={iconSrc}
                        alt={appName}
                        className="h-14 w-14 shrink-0 rounded-2xl border border-slate-200 bg-slate-50 object-contain p-1.5 shadow-2xs"
                    />
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-bold text-[#122a50]" data-testid="pwa-settings-app-name">
                                {appName}
                            </h2>
                            <StatusBadge tone={statusBadge.tone} size="sm" data-testid="pwa-install-status-badge">
                                {statusBadge.label}
                            </StatusBadge>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                            {state.status === 'installed'
                                ? `${appName} is installed on this device.`
                                : state.status === 'available'
                                    ? `Ready to install on this device.`
                                    : `Follow the steps below to add ${appName} to this device.`}
                        </p>
                    </div>
                </div>

                {state.canPromptInstall && (
                    <button
                        type="button"
                        disabled={installing}
                        onClick={() => void handleInstallClick()}
                        data-testid="btn-pwa-install"
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0d9488] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#0f766e] disabled:opacity-50 cursor-pointer"
                    >
                        <Download className="h-4 w-4" />
                        <span>{installing ? 'Installing…' : 'Install now'}</span>
                    </button>
                )}
            </div>

            {/* Platform-Specific Guidance */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-2.5" data-testid="pwa-platform-guidance">
                <div className="flex items-center gap-2 text-xs font-bold text-[#122a50]">
                    {state.platform === 'ios-safari' || state.platform === 'chromium-android' || state.platform === 'in-app-browser' ? (
                        <Smartphone className="h-4 w-4 text-[#0d9488]" />
                    ) : (
                        <Laptop className="h-4 w-4 text-[#0d9488]" />
                    )}
                    <span>{guidance.heading}</span>
                </div>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-700">
                    {guidance.steps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                    ))}
                </ol>
            </div>

            {/* Clinical Benefits */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#122a50]">
                        <Zap className="h-4 w-4 text-[#0d9488]" />
                        <span>Focused window</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        Opens outside browser tabs for faster chairside and front-desk work.
                    </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#122a50]">
                        <Bell className="h-4 w-4 text-[#0d9488]" />
                        <span>Push alerts</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        Delivers background alerts even when the browser tab is closed.
                    </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#122a50]">
                        <ShieldCheck className="h-4 w-4 text-[#0d9488]" />
                        <span>Clinic security</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                        Keeps session login and clinic boundaries active without caching patient records.
                    </p>
                </div>
            </div>
        </div>
    );
}
