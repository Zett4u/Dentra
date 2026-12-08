import './bootstrap';
import '../css/app.css';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { config, createInertiaApp, router } from '@inertiajs/react';
import { createRoot } from 'react-dom/client';
import { PersistentAppShell } from './Components/ui/AppShellLayout';
import { inertiaPages, preloadPageComponent } from './lib/routePreload';

const appName = import.meta.env.VITE_APP_NAME || 'DENTRA Clinical Platform';

interface ErrorBoundaryProps {
    children: ReactNode;
}

interface ErrorBoundaryState {
    hasError: boolean;
    error: Error | null;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
    constructor(props: ErrorBoundaryProps) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error('Uncaught Inertia Application Error:', error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
                    <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
                        <div className="flex items-center gap-3 text-amber-600">
                            <i className="bi bi-exclamation-triangle-fill text-2xl" />
                            <h2 className="text-base font-bold text-slate-900">Application Recovered from Error</h2>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                            An unexpected client-side rendering exception was caught safely rather than unmounting the workspace.
                        </p>
                        {this.state.error?.message && (
                            <div className="bg-slate-100 p-3 rounded-xl font-mono text-[11px] text-slate-800 break-words">
                                {this.state.error.message}
                            </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-2">
                            <a
                                href="/app/foundation"
                                className="px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl no-underline"
                            >
                                Return to Workspace
                            </a>
                            <button
                                type="button"
                                onClick={() => window.location.reload()}
                                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs rounded-xl"
                            >
                                Reload View
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

const pages = inertiaPages;

// Authenticated workspace pages keep AppShellLayout persistently mounted across Inertia navigation
// so sidebar, notifications, and realtime SSE connections never tear down on route changes.
const APP_SHELL_PAGE_PATTERN =
    /^(Admin\/|Appointments\/Calendar$|Billing\/|Clinical\/|DCC\/|Errors\/RestrictedAccess$|FollowUp\/|Foundation\/|Home\/|More\/|Notifications\/|Patients\/(RegistryShell|Workspace)$|Platform\/|Profile\/|Staff\/)/;

const applyPersistentAppShell = (page: ReactNode) => <PersistentAppShell>{page}</PersistentAppShell>;

createInertiaApp({
    title: (title) => (title ? `${title} — ${appName}` : appName),
    resolve: async (name) => {
        const loader = pages[`../Pages/${name}.tsx`];
        if (!loader) {
            throw new Error(`Inertia page component not found: ./Pages/${name}.tsx`);
        }
        const mod = (await loader()) as {
            default: React.ComponentType & { layout?: (page: ReactNode) => ReactNode };
        };
        if (mod?.default && !mod.default.layout && APP_SHELL_PAGE_PATTERN.test(name)) {
            mod.default.layout = applyPersistentAppShell;
        }
        return mod;
    },
    setup({ el, App, props }) {
        if (typeof window !== 'undefined') {
            const initialToken = (props.initialPage.props as any)?.csrf_token;
            if (initialToken) {
                (window as any).__dentra_csrf_token = initialToken;
                const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
                if (meta) {
                    meta.content = initialToken;
                }
            }
        }

        createRoot(el).render(
            <AppErrorBoundary>
                <App {...props} />
            </AppErrorBoundary>
        );

        if (typeof document !== 'undefined') {
            const splash = document.getElementById('dentra-boot-splash');
            if (splash) {
                splash.setAttribute('data-ready', 'true');
                window.setTimeout(() => splash.remove(), 160);
            }
        }
    },
    progress: {
        color: '#0f766e',
        showSpinner: false,
    },
});

if (typeof window !== 'undefined') {
    config.set('prefetch.hoverDelay', 15);

    router.on('prefetched', (event) => {
        const comp = (event.detail as { page?: { component?: string } })?.page?.component;
        preloadPageComponent(comp);
    });

    router.on('navigate', (event) => {
        const token = (event.detail.page.props as any)?.csrf_token;
        if (token && typeof document !== 'undefined') {
            (window as any).__dentra_csrf_token = token;
            let meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
            if (!meta) {
                meta = document.createElement('meta');
                meta.name = 'csrf-token';
                document.head.appendChild(meta);
            }
            meta.content = token;
        }
    });
}

