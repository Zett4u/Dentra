import { Head } from '@inertiajs/react';
import { DentraLogo } from '@/Components/ui/DentraLogo';
import { ArrowLeft } from 'lucide-react';

interface ClinicNotFoundProps {
    requestedSlug?: string;
    corporateHomeUrl?: string;
    appLoginUrl?: string;
}

export default function ClinicNotFound({
    requestedSlug,
    corporateHomeUrl = '/',
    appLoginUrl = '/login',
}: ClinicNotFoundProps) {
    return (
        <div className="min-h-screen bg-[#F8F7F4] flex flex-col justify-between text-slate-800 antialiased font-sans selection:bg-[#0d9488]/20 selection:text-[#122a50]">
            <Head title="Clinic Organization Unavailable · DENTRA" />

            {/* Header */}
            <header className="px-6 py-6 border-b border-slate-200/60 bg-white/70 backdrop-blur-sm">
                <div className="max-w-5xl mx-auto flex items-center justify-between">
                    <a href={corporateHomeUrl} className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] rounded-lg">
                        <DentraLogo className="h-8 w-auto" />
                    </a>
                    <a
                        href={appLoginUrl}
                        className="text-xs font-semibold text-slate-600 hover:text-[#122a50] transition-colors py-1.5 px-3 rounded-lg hover:bg-slate-100"
                    >
                        Workforce Sign In &rarr;
                    </a>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 flex items-center justify-center p-6 sm:p-12">
                <div className="max-w-md w-full text-center space-y-6">
                    <div className="text-[11px] font-mono font-semibold uppercase tracking-widest text-slate-400">
                        404 &bull; Inactive Tenant
                    </div>

                    <div className="space-y-3">
                        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#122a50] tracking-tight">
                            Clinic Organization Unavailable
                        </h1>
                        <p className="text-sm text-slate-600 leading-relaxed">
                            The requested address{' '}
                            {requestedSlug ? (
                                <span className="font-semibold text-slate-900 font-mono text-xs bg-slate-200/60 px-1.5 py-0.5 rounded">
                                    {requestedSlug}
                                </span>
                            ) : (
                                'subdomain'
                            )}{' '}
                            does not resolve to an active dental clinic on the Dentra clinical network.
                        </p>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                        <a
                            href={corporateHomeUrl}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#122a50] text-white text-xs font-semibold shadow-xs hover:bg-[#1a3867] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#122a50]"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Return to Dentra Home</span>
                        </a>
                        <a
                            href={appLoginUrl}
                            className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold shadow-2xs hover:bg-slate-50 hover:text-slate-900 transition-all"
                        >
                            <span>Dental Platform Sign In</span>
                        </a>
                    </div>

                    <p className="text-[11px] text-slate-400 pt-4 leading-relaxed">
                        If you are a patient looking to book an appointment, please check the link provided by your clinic or contact the reception directly.
                    </p>
                </div>
            </main>

            {/* Minimal Footer */}
            <footer className="py-6 px-6 text-center text-xs text-slate-400 border-t border-slate-200/60">
                <div className="max-w-5xl mx-auto flex items-center justify-between">
                    <span>&copy; {new Date().getFullYear()} DENTRA Technologies</span>
                    <span className="text-[11px] text-slate-400 font-mono">Healthcare Domain Routing</span>
                </div>
            </footer>
        </div>
    );
}
