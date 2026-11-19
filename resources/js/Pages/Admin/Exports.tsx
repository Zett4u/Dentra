import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, FoundationExport } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { extractAxiosError } from '@/lib/httpErrors';

interface AdminExportsProps extends AdminBaseProps {
    exports?: FoundationExport[];
}

export default function AdminExports({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    exports = [],
    seatGovernance = null,
}: AdminExportsProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const [isGeneratingExport, setIsGeneratingExport] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const handleGenerateExport = async () => {
        setIsGeneratingExport(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/exports');
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Export generated successfully.');
                router.reload({ only: ['exports'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to generate clinic data export.'));
        } finally {
            setIsGeneratingExport(false);
        }
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-exports"
            title="Cryptographic Data Exports"
        >
            <Head title="Cryptographic Data Exports · Clinic Administration" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Authoritative Cryptographic Data Exports"
                subtitle="Generate and download SHA-256 verified tenant data archives. Exports remain enabled in expired read-only mode under zero-data-hostage guarantees."
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="exports"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                <div className="bg-gradient-to-r from-[#122a50] to-indigo-950 p-6 rounded-2xl text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-500/20 text-blue-200 border border-blue-400/30 mb-2">
                            Zero Data Hostage Guarantee
                        </span>
                        <h3 className="text-lg font-bold text-white">Tenant Portability &amp; Backup Archive</h3>
                        <p className="text-xs text-blue-200 mt-1 max-w-2xl leading-relaxed">
                            Export practice master data, branch layouts, and operational ledgers into a portable, cryptographically verified JSON archive protected by SHA-256.
                        </p>
                    </div>
                    <button
                        type="button"
                        data-testid="btn-hero-generate-export"
                        disabled={isGeneratingExport}
                        onClick={handleGenerateExport}
                        className="px-5 py-2.5 min-h-[44px] md:min-h-9 bg-white hover:bg-blue-50 text-blue-950 font-bold text-xs rounded-xl shadow-sm transition shrink-0 disabled:opacity-50 flex items-center justify-center gap-2 w-full sm:w-auto"
                    >
                        <i className={`bi ${isGeneratingExport ? 'bi-arrow-repeat animate-spin' : 'bi-download'}`} />
                        <span>{isGeneratingExport ? 'Generating Export...' : 'Request Export Now'}</span>
                    </button>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                        <table className="w-full text-left text-xs border-collapse min-w-[600px]" data-testid="exports-table">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Export ID</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4 font-mono">SHA-256 Checksum</th>
                                    <th className="py-3 px-4 text-right">File Size</th>
                                    <th className="py-3 px-4">Generated At</th>
                                    <th className="py-3 px-4 text-right">Download</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {exports.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                                            No export archives generated yet.
                                        </td>
                                    </tr>
                                ) : (
                                    exports.map((exp) => (
                                        <tr key={exp.id}>
                                            <td className="py-3.5 px-4 font-mono font-bold text-slate-800">#{exp.id}</td>
                                            <td className="py-3.5 px-4">
                                                <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-emerald-100 text-emerald-800">
                                                    {exp.status}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                {exp.checksum ? `${exp.checksum.substring(0, 16)}...` : '—'}
                                            </td>
                                            <td className="py-3.5 px-4 text-right font-mono text-slate-700">
                                                {exp.file_size_bytes ? `${(exp.file_size_bytes / 1024).toFixed(1)} KB` : '—'}
                                            </td>
                                            <td className="py-3.5 px-4 text-slate-600">
                                                {exp.completed_at ? new Date(exp.completed_at).toLocaleString() : 'Processing'}
                                            </td>
                                            <td className="py-3.5 px-4 text-right">
                                                <a
                                                    href={exp.download_url}
                                                    data-testid={`btn-download-export-${exp.id}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center justify-center min-h-[44px] md:min-h-8 gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg transition"
                                                >
                                                    <i className="bi bi-download" />
                                                    <span>Download JSON</span>
                                                </a>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}

