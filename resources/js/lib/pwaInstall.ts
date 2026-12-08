import { useEffect, useState } from 'react';

const DISMISS_COOKIE_NAME = 'dentra_pwa_install_dismissed';
const DISMISS_COOLDOWN_SECONDS = 14 * 24 * 60 * 60;

export interface BeforeInstallPromptEvent extends Event {
    readonly platforms: string[];
    readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    prompt: () => Promise<void>;
}

export type InstallBrowserPlatform =
    | 'chromium-android'
    | 'chromium-desktop'
    | 'ios-safari'
    | 'safari-macos'
    | 'firefox'
    | 'in-app-browser'
    | 'other';

declare global {
    interface Window {
        __dentraDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
    }
}

export interface PwaInstallState {
    isStandalone: boolean;
    isInstalled: boolean;
    canPromptInstall: boolean;
    isIosSafari: boolean;
    isDismissed: boolean;
    platform: InstallBrowserPlatform;
    status: 'installed' | 'available' | 'instructions';
}

let deferredPromptEvent: BeforeInstallPromptEvent | null = null;
let installedRelatedApp = false;
let relatedAppsChecked = false;
let listenersSetup = false;
const subscribers = new Set<() => void>();

function notifySubscribers(): void {
    subscribers.forEach((cb) => cb());
}

export function isStandaloneDisplayMode(): boolean {
    if (typeof window === 'undefined') {
        return false;
    }

    const navStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    const mediaStandalone =
        typeof window.matchMedia === 'function'
        && (window.matchMedia('(display-mode: standalone)').matches
            || window.matchMedia('(display-mode: minimal-ui)').matches);

    return navStandalone || mediaStandalone;
}

export function detectInstallBrowserPlatform(): InstallBrowserPlatform {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        return 'other';
    }

    const ua = navigator.userAgent || '';
    const isInAppWebView = /FBAN|FBAV|Instagram|Line\/|Viber|WhatsApp|Messenger|; wv\)/i.test(ua);
    if (isInAppWebView) {
        return 'in-app-browser';
    }
    const isIos = /iPhone|iPad|iPod/i.test(ua)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium|Edg/i.test(ua);

    if (isIos && isSafari) {
        return 'ios-safari';
    }
    if (!isIos && isSafari) {
        return 'safari-macos';
    }
    if (/Firefox|FxiOS/i.test(ua)) {
        return 'firefox';
    }
    if (/Android/i.test(ua) && /Chrome|Chromium|Edg/i.test(ua)) {
        return 'chromium-android';
    }
    if (/Chrome|Chromium|Edg/i.test(ua)) {
        return 'chromium-desktop';
    }

    return 'other';
}

export function isIosSafariBrowser(): boolean {
    return detectInstallBrowserPlatform() === 'ios-safari';
}

export function isPwaPromptDismissed(): boolean {
    if (typeof document === 'undefined') {
        return false;
    }

    return document.cookie
        .split('; ')
        .some((c) => c === `${DISMISS_COOKIE_NAME}=1`);
}

export function dismissPwaInstallPrompt(): void {
    if (typeof document !== 'undefined') {
        document.cookie = `${DISMISS_COOKIE_NAME}=1; path=/; max-age=${DISMISS_COOLDOWN_SECONDS}; SameSite=Lax`;
    }
    notifySubscribers();
}

export function initPwaInstallListeners(): void {
    if (typeof window === 'undefined' || listenersSetup) {
        return;
    }
    listenersSetup = true;

    if (window.__dentraDeferredInstallPrompt) {
        deferredPromptEvent = window.__dentraDeferredInstallPrompt;
        window.__dentraDeferredInstallPrompt = null;
    }

    if (!relatedAppsChecked) {
        relatedAppsChecked = true;
        const navWithRelated = navigator as Navigator & {
            getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string; id?: string }>>;
        };
        if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
            void navWithRelated
                .getInstalledRelatedApps()
                .then((apps) => {
                    const matched = Array.isArray(apps) && apps.length > 0;
                    if (matched !== installedRelatedApp) {
                        installedRelatedApp = matched;
                        notifySubscribers();
                    }
                })
                .catch(() => {});
        }
    }

    window.addEventListener('beforeinstallprompt', (event: Event) => {
        event.preventDefault();
        deferredPromptEvent = event as BeforeInstallPromptEvent;
        installedRelatedApp = false;
        window.__dentraDeferredInstallPrompt = null;
        notifySubscribers();
    });

    window.addEventListener('appinstalled', () => {
        deferredPromptEvent = null;
        installedRelatedApp = true;
        window.__dentraDeferredInstallPrompt = null;
        notifySubscribers();
    });
}

if (typeof window !== 'undefined') {
    initPwaInstallListeners();
}

export function getPwaInstallState(): PwaInstallState {
    initPwaInstallListeners();
    const isStandalone = isStandaloneDisplayMode();
    const isInstalled = isStandalone || installedRelatedApp;
    const canPromptInstall = Boolean(deferredPromptEvent) && !isInstalled;
    const platform = detectInstallBrowserPlatform();
    const isIosSafari = platform === 'ios-safari' && !isInstalled;

    const status: PwaInstallState['status'] = isInstalled
        ? 'installed'
        : canPromptInstall
            ? 'available'
            : 'instructions';

    return {
        isStandalone,
        isInstalled,
        canPromptInstall,
        isIosSafari,
        isDismissed: isPwaPromptDismissed(),
        platform,
        status,
    };
}

export function getPlatformInstallGuidance(platform: InstallBrowserPlatform, appName: string): {
    heading: string;
    steps: string[];
} {
    switch (platform) {
        case 'ios-safari':
            return {
                heading: 'Install on iPhone / iPad (Safari)',
                steps: [
                    'Open this clinic workspace in Safari on iOS or iPadOS.',
                    'Tap the Share icon in the Safari toolbar.',
                    `Select "Add to Home Screen", confirm the "${appName}" name, and tap Add.`,
                ],
            };
        case 'safari-macos':
            return {
                heading: 'Install on Mac (Safari)',
                steps: [
                    'In the top Safari menu bar, choose File → Add to Dock.',
                    `Confirm the "${appName}" name and click Add.`,
                ],
            };
        case 'in-app-browser':
            return {
                heading: 'In-App Browser Detected',
                steps: [
                    'Embedded browsers inside Messenger, WhatsApp, Viber, Facebook, or Instagram block app installation and push notifications.',
                    `Tap ⋮ or Share and choose "Open in Chrome" (Android) or "Open in Safari" (iPhone/iPad) to install ${appName}.`,
                ],
            };
        case 'chromium-android':
            return {
                heading: 'Android (Chrome or Edge)',
                steps: [
                    'Tap "Install now" above when your browser offers the 1-tap prompt.',
                    'Browsers do not allow silent auto-install; if "Install now" does not appear (for example, if previously dismissed or already installed), open the browser menu (⋮) and choose "Install app" or "Add to Home screen".',
                ],
            };
        case 'firefox':
            return {
                heading: 'Firefox (Desktop)',
                steps: [
                    'Firefox on desktop does not support installing web apps.',
                    `Open ${appName} in Chrome, Edge, or Safari to run it in its own window.`,
                ],
            };
        case 'chromium-desktop':
        default:
            return {
                heading: 'Desktop (Chrome or Edge)',
                steps: [
                    'Click the Install icon on the right side of the address bar.',
                    `Or open the browser menu (⋮) → Cast, save, and share (or Apps) → Install ${appName}.`,
                ],
            };
    }
}

export function subscribePwaInstallState(listener: () => void): () => void {
    initPwaInstallListeners();
    subscribers.add(listener);
    return () => {
        subscribers.delete(listener);
    };
}

export async function promptNativePwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!deferredPromptEvent) {
        return 'unavailable';
    }

    const promptEvent = deferredPromptEvent;
    deferredPromptEvent = null;
    notifySubscribers();

    try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'dismissed') {
            dismissPwaInstallPrompt();
        }
        return choice.outcome;
    } catch {
        return 'unavailable';
    }
}

export function usePwaInstallState(): PwaInstallState {
    const [state, setState] = useState<PwaInstallState>(() => getPwaInstallState());

    useEffect(() => {
        setState(getPwaInstallState());
        return subscribePwaInstallState(() => {
            setState(getPwaInstallState());
        });
    }, []);

    return state;
}

/** Test-only helper to reset singleton listeners across unit test suites. */
export function __resetPwaInstallForTests(): void {
    deferredPromptEvent = null;
    installedRelatedApp = false;
    relatedAppsChecked = false;
    if (typeof window !== 'undefined') {
        window.__dentraDeferredInstallPrompt = null;
    }
    subscribers.clear();
    listenersSetup = false;
}
