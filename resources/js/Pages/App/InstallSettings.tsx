import { Head, Link, usePage } from '@inertiajs/react';
import { Bell, Download, Shield } from 'lucide-react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer } from '@/Components/framework';
import { PwaInstallCard } from '@/Components/ui/PwaInstallCard';
import type { SharedInertiaProps } from '@/types/inertia';

interface InstallSettingsProps {
    originBranding?: {
        name: string;
        short_name: string;
        theme_color: string;
        apple_touch_icon: string;
        origin_branded: boolean;
    };
}

export default function AppInstallSettings({ originBranding }: InstallSettingsProps) {
    const page = usePage<SharedInertiaProps>();
    const tenant = page.props.tenant;
    const isOriginBranded = Boolean(originBranding?.origin_branded);
    const displayAppName = isOriginBranded ? originBranding?.name || 'DENTRA' : 'DENTRA Clinical Platform';
    const displayLogoUrl = isOriginBranded ? originBranding?.apple_touch_icon ?? null : null;

    return (
        <AppShellLayout activeSection="admin-settings" title="App & Installation">
            <Head title="App & Installation · Settings · DENTRA" />

            <PageContainer testId="app-install-settings-page" className="mx-auto max-w-4xl space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-2xs">
                    <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-white">
                            <Download className="h-5 w-5" />
                        </span>
                        <div>
                            <h1 className="text-lg font-bold text-[#122a50]">App &amp; Installation</h1>
                            <p className="text-xs text-slate-500">
                                Add DENTRA to your workstation, tablet, or phone.
                            </p>
                        </div>
                    </div>

                    <Link
                        href="/app/notifications"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-[#122a50] hover:bg-slate-50 no-underline"
                    >
                        <Bell className="h-4 w-4 text-[#0d9488]" />
                        <span>Notification settings</span>
                    </Link>
                </div>

                <PwaInstallCard appName={displayAppName} logoUrl={displayLogoUrl} mode="settings" />

                {tenant && !isOriginBranded && (
                    <div
                        data-testid="shared-origin-branding-note"
                        className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-xs text-slate-600"
                    >
                        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#0d9488]" />
                        <p>
                            On this shared domain, the installed app uses the <strong className="text-slate-800">DENTRA</strong> name and icon so clinics stay separate. Your{' '}
                            <strong className="text-slate-800">{tenant.name}</strong> branding appears once you sign in.
                        </p>
                    </div>
                )}
            </PageContainer>
        </AppShellLayout>
    );
}
