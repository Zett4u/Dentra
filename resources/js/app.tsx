import '../css/app.css';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createInertiaApp } from '@inertiajs/react';
import { createRoot } from 'react-dom/client';

const appName = import.meta.env.VITE_APP_NAME || 'DENTRA V2 Clinical Platform';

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
                                href="/app/platform"
                                className="px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl no-underline"
                            >
                                Platform Control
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

createInertiaApp({
    title: (title) => (title ? `${title} — ${appName}` : appName),
    resolve: (name) => {
        const pages = import.meta.glob('./Pages/**/*.tsx', { eager: true });
        const page = pages[`./Pages/${name}.tsx`];
        if (!page) {
            throw new Error(`Inertia page component not found: ./Pages/${name}.tsx`);
        }
        return page;
    },
    setup({ el, App, props }) {
        createRoot(el).render(
            <AppErrorBoundary>
                <App {...props} />
            </AppErrorBoundary>
        );
    },
    progress: {
        color: '#0f766e',
        showSpinner: false,
    },
});

