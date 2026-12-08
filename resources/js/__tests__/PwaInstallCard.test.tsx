import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PwaInstallCard } from '@/Components/ui/PwaInstallCard';
import { __resetPwaInstallForTests } from '@/lib/pwaInstall';

describe('PwaInstallCard & multi-platform installability UX', () => {
    beforeEach(() => {
        __resetPwaInstallForTests();
        document.cookie = 'dentra_pwa_install_dismissed=; path=/; max-age=0; SameSite=Lax';
        Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            })),
        });
        Object.defineProperty(window.navigator, 'userAgent', {
            configurable: true,
            value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
        });
        Object.defineProperty(window.navigator, 'platform', {
            configurable: true,
            value: 'Win32',
        });
    });

    it('renders nothing in banner mode beforeinstallprompt has not fired and is not iOS Safari', () => {
        render(<PwaInstallCard appName="DENTRA" mode="banner" />);
        expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
    });

    it('captures beforeinstallprompt without auto-prompting, installs on click, and hides on dismiss', async () => {
        render(<PwaInstallCard appName="ZenDental" mode="banner" />);

        const promptSpy = vi.fn().mockResolvedValue(undefined);
        const installEvent = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
            platforms: string[];
            prompt: () => Promise<void>;
            userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
        };
        installEvent.platforms = ['web'];
        installEvent.prompt = promptSpy;
        installEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

        act(() => {
            window.dispatchEvent(installEvent);
        });

        expect(installEvent.defaultPrevented).toBe(true);
        expect(promptSpy).not.toHaveBeenCalled();

        await waitFor(() => {
            expect(screen.getByTestId('pwa-install-banner')).toBeInTheDocument();
        });
        expect(screen.getByText('Install ZenDental')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('btn-pwa-install'));
        await waitFor(() => {
            expect(promptSpy).toHaveBeenCalledTimes(1);
        });

        // Re-render new prompt event and test dismissal cooldown
        const secondEvent = new Event('beforeinstallprompt', { cancelable: true }) as typeof installEvent;
        secondEvent.platforms = ['web'];
        secondEvent.prompt = vi.fn().mockResolvedValue(undefined);
        secondEvent.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });

        act(() => {
            window.dispatchEvent(secondEvent);
        });

        await waitFor(() => {
            expect(screen.getByTestId('btn-pwa-dismiss')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId('btn-pwa-dismiss'));
        expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
        expect(document.cookie).toContain('dentra_pwa_install_dismissed=1');
    });

    it('displays iOS Safari Share -> Add to Home Screen instructions cleanly and respects standalone mode', () => {
        Object.defineProperty(window.navigator, 'userAgent', {
            configurable: true,
            value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
        });

        const { unmount } = render(<PwaInstallCard appName="DENTRA" mode="banner" />);
        expect(screen.getByTestId('pwa-ios-instructions')).toBeInTheDocument();
        unmount();

        // Simulate launched standalone app
        Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: query === '(display-mode: standalone)',
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            })),
        });

        const { container } = render(<PwaInstallCard appName="DENTRA" mode="contextual" />);
        expect(screen.queryByTestId('pwa-installed-badge')).not.toBeInTheDocument();
        expect(screen.queryByTestId('btn-pwa-install')).not.toBeInTheDocument();
        expect(screen.queryByTestId('pwa-install-contextual')).not.toBeInTheDocument();
        expect(container.firstChild).toBeNull();
    });

    it('renders Settings -> App & Installation statuses honestly across desktop, iOS, available prompt, and installed modes', async () => {
        // Registered SW alone must NOT claim "Installed"
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {
                getRegistration: vi.fn().mockResolvedValue({ scope: '/' }),
            },
        });

        const { unmount } = render(<PwaInstallCard appName="DENTRA Clinical Platform" mode="settings" />);
        expect(screen.getByTestId('pwa-install-status-badge')).toHaveTextContent('Instructions');
        expect(screen.getByTestId('pwa-platform-guidance')).toHaveTextContent('Desktop (Chrome or Edge)');
        expect(screen.queryByTestId('btn-pwa-install')).not.toBeInTheDocument();

        // Native prompt available updates status to Available and renders functional Install button
        const promptSpy = vi.fn().mockResolvedValue(undefined);
        const installEvent = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
            platforms: string[];
            prompt: () => Promise<void>;
            userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
        };
        installEvent.platforms = ['web'];
        installEvent.prompt = promptSpy;
        installEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

        act(() => {
            window.dispatchEvent(installEvent);
        });

        await waitFor(() => {
            expect(screen.getByTestId('pwa-install-status-badge')).toHaveTextContent('Available');
        });
        expect(screen.getByTestId('btn-pwa-install')).toHaveTextContent('Install now');
        fireEvent.click(screen.getByTestId('btn-pwa-install'));
        await waitFor(() => {
            expect(promptSpy).toHaveBeenCalledTimes(1);
        });
        unmount();

        // Installed standalone mode renders Installed badge
        Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: query === '(display-mode: standalone)',
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            })),
        });
        render(<PwaInstallCard appName="DENTRA Clinical Platform" mode="settings" />);
        expect(screen.getByTestId('pwa-install-status-badge')).toHaveTextContent('Installed');
        expect(screen.queryByTestId('btn-pwa-install')).not.toBeInTheDocument();
    });

    it('adopts early pre-captured install prompt and detects in-app browsers cleanly', async () => {
        const promptSpy = vi.fn().mockResolvedValue(undefined);
        window.__dentraDeferredInstallPrompt = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
            platforms: ['web'],
            prompt: promptSpy,
            userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
        });

        const { unmount } = render(<PwaInstallCard appName="Dominguez" mode="settings" />);
        expect(screen.getByTestId('pwa-install-status-badge')).toHaveTextContent('Available');
        fireEvent.click(screen.getByTestId('btn-pwa-install'));
        await waitFor(() => expect(promptSpy).toHaveBeenCalledTimes(1));
        unmount();

        __resetPwaInstallForTests();
        Object.defineProperty(window.navigator, 'userAgent', {
            configurable: true,
            value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 [FBAN/MessengerForAndroid;FBAV/440.0]',
        });
        render(<PwaInstallCard appName="Dominguez" mode="settings" />);
        expect(screen.getByTestId('pwa-platform-guidance')).toHaveTextContent('In-App Browser Detected');
    });

    it('hides contextual install card cleanly when navigator.getInstalledRelatedApps detects installed webapp', async () => {
        Object.defineProperty(navigator, 'getInstalledRelatedApps', {
            configurable: true,
            value: vi.fn().mockResolvedValue([{ platform: 'webapp', url: 'https://clinic.test/manifest.webmanifest', id: '/' }]),
        });

        render(<PwaInstallCard appName="DENTRA" mode="contextual" />);
        await waitFor(() => {
            expect(screen.queryByTestId('pwa-install-contextual')).not.toBeInTheDocument();
        });
    });
});
