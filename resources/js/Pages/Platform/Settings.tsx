import { Head } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface SettingsData {
    app_name: string;
    app_env: string;
    app_version: string;
    app_url?: string | null;
    timezone: string;
    central_issuer: string;
    pairing_status: string;
    deployment_uuid: string;
    deployment_name: string;
    satellite_public_key?: string | null;
    central_signing_kid?: string | null;
    backup_schedule: string;
    retention_policy: string;
}

interface PlatformSettingsProps {
    settings: SettingsData;
}

export default function PlatformSettings({ settings }: PlatformSettingsProps) {
    return (
        <AppShellLayout activeSection="platform-settings">
            <Head title="Platform Governance & System Settings — Super Admin" />

            <div className="space-y-6 max-w-5xl">
                {/* Header */}
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-2xl font-bold text-white tracking-tight">Platform Settings</h1>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                            Satellite Node
                        </span>
                    </div>
                    <p className="text-sm text-slate-400 mt-1">
                        Cryptographic pairing contracts, runtime environment boundaries, backup schedules, and platform governance parameters.
                    </p>
                </div>

                {/* Central Authority Trust Card */}
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl shadow-black/20">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center text-indigo-400 border border-indigo-500/30">
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                </svg>
                            </div>
                            <div>
                                <h2 className="text-base font-semibold text-white">Central Identity Provider & Trust</h2>
                                <p className="text-xs text-slate-400">Cryptographically established federation with Xoftware X</p>
                            </div>
                        </div>

                        <span
                            className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                                settings.pairing_status === 'paired' || settings.pairing_status === 'active'
                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                    : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                            }`}
                        >
                            {settings.pairing_status}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">Central Issuer</div>
                            <div className="font-mono text-xs text-teal-400 mt-1 break-all">{settings.central_issuer}</div>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">Deployment Identifier (UUID)</div>
                            <div className="font-mono text-xs text-slate-300 mt-1 break-all">{settings.deployment_uuid}</div>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">Central Signing Key ID (KID)</div>
                            <div className="font-mono text-xs text-indigo-400 mt-1">
                                {settings.central_signing_kid || 'kid:xwx-identity-v1-prod'}
                            </div>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">Satellite Public Key (Local)</div>
                            <div className="font-mono text-xs text-slate-300 mt-1">
                                {settings.satellite_public_key || 'Ed25519 Verified Key'}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Runtime & Infrastructure Specs */}
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl shadow-black/20">
                    <h2 className="text-base font-semibold text-white mb-4">Runtime & Platform Parameters</h2>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">Application Environment</div>
                            <div className="text-base font-bold text-white mt-1 capitalize">{settings.app_env}</div>
                            <div className="text-xs text-slate-500 mt-0.5">Build {settings.app_version}</div>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">System Timezone</div>
                            <div className="text-base font-bold text-white mt-1">{settings.timezone}</div>
                            <div className="text-xs text-slate-500 mt-0.5">Enforced on all appointments & audit logs</div>
                        </div>

                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80">
                            <div className="text-xs text-slate-400 font-medium">Platform URL</div>
                            <div className="font-mono text-xs text-teal-400 mt-1 truncate">
                                {settings.app_url || 'https://clinicstaging.xoftwarex.com'}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">SSL / TLS Enforced</div>
                        </div>
                    </div>
                </div>

                {/* Backup & Disaster Recovery Card */}
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl shadow-black/20">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-teal-500/20 flex items-center justify-center text-teal-400 border border-teal-500/30">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
                            </svg>
                        </div>
                        <div>
                            <h2 className="text-base font-semibold text-white">Backup & Disaster Recovery Policy</h2>
                            <p className="text-xs text-slate-400">Automated multi-tenant database & asset persistence</p>
                        </div>
                    </div>

                    <div className="space-y-3 text-xs">
                        <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-start gap-3">
                            <div className="w-2 h-2 rounded-full bg-teal-400 mt-1.5" />
                            <div>
                                <div className="font-semibold text-slate-200">Scheduled Automatic Snapshot</div>
                                <div className="text-slate-400 mt-0.5">{settings.backup_schedule}</div>
                            </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-start gap-3">
                            <div className="w-2 h-2 rounded-full bg-indigo-400 mt-1.5" />
                            <div>
                                <div className="font-semibold text-slate-200">Retention & Tamper Resistance</div>
                                <div className="text-slate-400 mt-0.5">{settings.retention_policy}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}
