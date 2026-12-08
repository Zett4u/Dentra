import React, { useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer } from '@/Components/framework';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, ClinicSettings } from '@/Components/Admin/types';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { CustomSelect } from '@/Components/ui/CustomSelect';
import { PwaInstallCard } from '@/Components/ui/PwaInstallCard';
import { extractAxiosError } from '@/lib/httpErrors';

interface AdminPreferencesProps extends AdminBaseProps {
    clinicSettings?: ClinicSettings;
    exports?: Array<{
        id: number;
        scope?: 'business' | 'branch';
        branch_name?: string | null;
        status: string;
        created_at: string;
        expires_at: string;
        archive_size_bytes?: number;
    }>;
}

export default function AdminPreferences({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    clinicSettings,
    branches = [],
    exports = [],
    seatGovernance = null,
}: AdminPreferencesProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canExportData = Boolean(
        effectiveAccess?.modules?.exports ??
            navigation?.effective_access?.modules?.exports ??
            adminPermissions?.can_export_data ??
            true
    );

    const [operationsMode, setOperationsMode] = useState<'solo_practice' | 'team_based'>(
        clinicSettings?.operations_mode === 'solo_practice' ? 'solo_practice' : 'team_based'
    );
    const [clinicDisplayName, setClinicDisplayName] = useState(clinicSettings?.name ?? tenant?.name ?? '');
    const [clinicShortName, setClinicShortName] = useState(tenant?.short_name ?? '');
    const [brandPrimaryColor, setBrandPrimaryColor] = useState(tenant?.brand_primary_color ?? '#122a50');
    const [clinicCurrency, setClinicCurrency] = useState(clinicSettings?.currency ?? tenant?.currency ?? 'PHP');
    const [selectedLogoFile, setSelectedLogoFile] = useState<File | null>(null);
    const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
    const [isUploadingLogo, setIsUploadingLogo] = useState(false);
    const [isRemovingLogo, setIsRemovingLogo] = useState(false);
    const [showRemoveLogoConfirm, setShowRemoveLogoConfirm] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    // Data Portability & Exports State
    const [selectedBranchId, setSelectedBranchId] = useState<number>(
        branch?.id ?? (branches && branches.length > 0 ? (branches[0]?.id ?? 0) : 0)
    );
    const [isExporting, setIsExporting] = useState(false);
    const [exportNotice, setExportNotice] = useState<string | null>(null);
    const [exportError, setExportError] = useState<string | null>(null);

    const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setSelectedLogoFile(file);
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result === 'string') {
                    setLogoPreviewUrl(reader.result);
                }
            };
            reader.readAsDataURL(file);
        }
    };

    const handleUploadLogo = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedLogoFile || isReadOnly) return;
        setIsUploadingLogo(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const formData = new FormData();
            formData.append('logo', selectedLogoFile);
            const res = await axios.post('/app/foundation/clinic-branding', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Clinic branding logo uploaded and activated successfully.');
                setSelectedLogoFile(null);
                setLogoPreviewUrl(null);
                window.location.reload();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to upload clinic branding logo.'));
        } finally {
            setIsUploadingLogo(false);
        }
    };

    const handleRemoveLogo = async () => {
        if (isReadOnly) return;
        setIsRemovingLogo(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.delete('/app/foundation/clinic-branding');
            if (res.data?.success) {
                setSelectedLogoFile(null);
                setLogoPreviewUrl(null);
                setShowRemoveLogoConfirm(false);
                setActionMessage(res.data.message || 'Clinic branding logo removed.');
                window.location.reload();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to remove clinic branding logo.'));
            setShowRemoveLogoConfirm(false);
        } finally {
            setIsRemovingLogo(false);
        }
    };

    const handleSaveClinicalPreferences = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/preferences', {
                operations_mode: operationsMode,
                name: clinicDisplayName.trim() || undefined,
                short_name: clinicShortName.trim() || undefined,
                brand_primary_color: /^#[0-9a-fA-F]{6}$/.test(brandPrimaryColor.trim())
                    ? brandPrimaryColor.trim()
                    : undefined,
                currency: clinicCurrency,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Clinic settings and operations mode updated.');
                // Refresh window cleanly so all layout, navigation, and effective access states recalculate
                window.location.reload();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to save clinic settings.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleTriggerExport = async (scope: 'business' | 'branch') => {
        setIsExporting(true);
        setExportNotice(null);
        setExportError(null);
        try {
            const payload: { scope: 'business' | 'branch'; branch_id?: number } = { scope };
            if (scope === 'branch' && selectedBranchId) {
                payload.branch_id = selectedBranchId;
            }
            const res = await axios.post('/app/foundation/exports', payload);
            if (res.data?.success && res.data?.export?.id) {
                setExportNotice(res.data.message || 'Export generated successfully. Starting download...');
                window.location.href = `/app/foundation/exports/${res.data.export.id}/download`;
            } else {
                setExportNotice(res.data?.message || 'Export request processed.');
            }
        } catch (err: unknown) {
            setExportError(extractAxiosError(err, 'Failed to request clinic data export.'));
        } finally {
            setIsExporting(false);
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
            activeSection="admin-settings"
            title="Clinic Settings"
        >
            <Head title="Clinic Settings · Clinic Admin · DENTRA" />

            <PageContainer testId="preferences-root" className="space-y-5 min-w-0 max-w-full">
                <AdminModuleNav activeModule="settings" adminPermissions={adminPermissions} seatGovernance={seatGovernance} />

                {actionMessage && (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
                        <span>{actionMessage}</span>
                        <button type="button" onClick={() => setActionMessage(null)} className="text-emerald-600 hover:text-emerald-800">
                            ✕
                        </button>
                    </div>
                )}
                {actionError && (
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between">
                        <span>{actionError}</span>
                        <button type="button" onClick={() => setActionError(null)} className="text-rose-600 hover:text-rose-800">
                            ✕
                        </button>
                    </div>
                )}

                <div className="space-y-6">
                    {/* CLINIC LOGO */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-2xs space-y-4">
                        <div>
                            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                <i className="bi bi-image text-teal-600" />
                                <span>Clinic Logo</span>
                            </h3>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                                Upload a PNG, JPG, or WebP logo (max 2MB) for charts, printouts, and prescriptions.
                            </p>
                        </div>

                        <div className="flex flex-col sm:flex-row items-center gap-6 pt-2">
                            <div className="h-24 w-24 rounded-2xl border-2 border-dashed border-slate-300 flex items-center justify-center bg-slate-50 overflow-hidden shrink-0">
                                {logoPreviewUrl || tenant?.logo_url ? (
                                    <img
                                        src={logoPreviewUrl || (tenant?.logo_url ?? '')}
                                        alt="Clinic Practice Logo"
                                        className="h-full w-full object-contain p-1"
                                    />
                                ) : (
                                    <div className="text-center p-2">
                                        <i className="bi bi-image text-2xl text-slate-400" />
                                        <span className="block text-[10px] text-slate-500 font-semibold mt-1">No Logo</span>
                                    </div>
                                )}
                            </div>

                            <div className="flex-1 space-y-3 w-full">
                                <form onSubmit={handleUploadLogo} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                    <input
                                        type="file"
                                        id="logo-upload"
                                        accept="image/png, image/jpeg, image/webp"
                                        disabled={isReadOnly || isUploadingLogo}
                                        onChange={handleLogoFileChange}
                                        className="text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100 cursor-pointer disabled:opacity-50"
                                    />
                                    {selectedLogoFile && !isReadOnly && (
                                        <button
                                            type="submit"
                                            disabled={isUploadingLogo}
                                            className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
                                        >
                                            {isUploadingLogo ? 'Uploading...' : 'Save Logo'}
                                        </button>
                                    )}
                                </form>

                                {tenant?.logo_url && !selectedLogoFile && !isReadOnly && (
                                    <div>
                                        <button
                                            type="button"
                                            onClick={() => setShowRemoveLogoConfirm(true)}
                                            disabled={isRemovingLogo}
                                            data-testid="btn-remove-logo"
                                            className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer disabled:opacity-50"
                                        >
                                            {isRemovingLogo ? 'Removing...' : 'Remove Current Logo'}
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* PRACTICE PROFILE & OPERATIONS MODE */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-2xs space-y-4">
                        <form onSubmit={handleSaveClinicalPreferences} className="space-y-6">
                            <div className="space-y-3 pb-4 border-b border-slate-100" data-testid="clinic-profile-card">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-building-gear text-teal-600" />
                                        <span>Clinic Profile</span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Set your clinic name and default currency. Timezones are set per branch under <span className="font-semibold text-slate-700">Branches</span>.
                                    </p>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                            Clinic Display Name
                                        </label>
                                        <input
                                            type="text"
                                            disabled={isReadOnly}
                                            value={clinicDisplayName}
                                            onChange={(e) => setClinicDisplayName(e.target.value)}
                                            placeholder="e.g. Zen Dental Clinic"
                                            data-testid="input-clinic-name"
                                            className="w-full px-3 py-2 min-h-[44px] md:min-h-9 border border-slate-200 rounded-xl text-base sm:text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                            Currency
                                        </label>
                                        <CustomSelect
                                            disabled={isReadOnly}
                                            value={clinicCurrency}
                                            onChange={setClinicCurrency}
                                            dataTestId="select-clinic-currency"
                                            ariaLabel="Currency"
                                            sheetTitle="Clinic Currency"
                                            triggerClassName="font-mono"
                                            options={[
                                                { value: 'PHP', label: 'PHP (₱)' },
                                                { value: 'USD', label: 'USD ($)' },
                                                { value: 'SGD', label: 'SGD (S$)' },
                                                { value: 'EUR', label: 'EUR (€)' },
                                                { value: 'GBP', label: 'GBP (£)' },
                                                { value: 'AUD', label: 'AUD (A$)' },
                                            ]}
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="clinic-short-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                            Short App Name (Optional)
                                        </label>
                                        <input
                                            id="clinic-short-name"
                                            type="text"
                                            maxLength={16}
                                            disabled={isReadOnly}
                                            value={clinicShortName}
                                            onChange={(e) => setClinicShortName(e.target.value)}
                                            placeholder="e.g. ZenDental (max 16 chars)"
                                            data-testid="input-clinic-short-name"
                                            className="w-full px-3 py-2 min-h-[44px] md:min-h-9 border border-slate-200 rounded-xl text-base sm:text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="clinic-theme-color" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                            App Theme Color
                                        </label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                id="clinic-theme-color"
                                                type="color"
                                                disabled={isReadOnly}
                                                value={/^#[0-9a-fA-F]{6}$/.test(brandPrimaryColor) ? brandPrimaryColor : '#122a50'}
                                                onChange={(e) => setBrandPrimaryColor(e.target.value)}
                                                aria-label="Clinic Brand Theme Color"
                                                data-testid="input-clinic-theme-color"
                                                className="h-9 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5 disabled:opacity-50"
                                            />
                                            <input
                                                type="text"
                                                maxLength={7}
                                                disabled={isReadOnly}
                                                value={brandPrimaryColor}
                                                onChange={(e) => setBrandPrimaryColor(e.target.value)}
                                                aria-label="Clinic Brand Theme Color Hex"
                                                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 border border-slate-200 rounded-xl font-mono text-xs text-slate-800"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-3" data-testid="operations-mode-card">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-gear-wide-connected text-teal-600" />
                                        <span>Operation Mode</span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Choose how your clinic team works.
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {[
                                        {
                                            id: 'solo_practice' as const,
                                            title: 'All-in-One',
                                            badge: 'Solo / Owner',
                                            desc: 'Handle appointments, queue, charting, and billing from one account.',
                                        },
                                        {
                                            id: 'team_based' as const,
                                            title: 'Team Practice',
                                            badge: 'Multi-Staff',
                                            desc: 'Separate front desk, clinical, and admin views for larger clinic teams.',
                                        },
                                    ].map((mode) => (
                                        <label
                                            key={mode.id}
                                            data-testid={`operations-mode-${mode.id}`}
                                            className={`cursor-pointer rounded-xl border-2 p-4 transition flex flex-col justify-between ${operationsMode === mode.id
                                                ? 'border-teal-600 bg-teal-50/40 ring-2 ring-teal-500/20'
                                                : 'border-slate-200 hover:border-slate-300'
                                                }`}
                                        >
                                            <div>
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-slate-900">{mode.title}</span>
                                                    <input
                                                        type="radio"
                                                        name="operations_mode"
                                                        disabled={isReadOnly}
                                                        value={mode.id}
                                                        checked={operationsMode === mode.id}
                                                        onChange={() => setOperationsMode(mode.id)}
                                                        className="text-teal-600"
                                                    />
                                                </div>
                                                <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-600 mt-1.5">
                                                    {mode.badge}
                                                </span>
                                                <p className="text-[11px] text-slate-600 mt-2 leading-relaxed">{mode.desc}</p>
                                            </div>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <div className="flex justify-end pt-3 border-t border-slate-100">
                                {!isReadOnly && (
                                    <button
                                        type="submit"
                                        data-testid="btn-save-clinical-preferences"
                                        disabled={isSubmitting}
                                        className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 w-full sm:w-auto cursor-pointer"
                                    >
                                        {isSubmitting ? 'Saving...' : 'Save Clinic Settings'}
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>

                    {/* CLINIC DATA */}
                    {canExportData && (
                    <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 shadow-2xs space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="h-9 w-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                                    <i className="bi bi-database-down text-base" />
                                </div>
                                <div>
                                    <h2 className="text-sm font-bold text-slate-900 tracking-tight">Clinic Data</h2>
                                    <p className="text-xs text-slate-500">
                                        Download a backup of your clinic records anytime, even if your plan expires.
                                    </p>
                                </div>
                            </div>
                            <Link
                                href="/app/admin/exports"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline shrink-0"
                            >
                                <span>Export History {exports.length > 0 ? `(${exports.length})` : ''}</span>
                                <i className="bi bi-arrow-right text-[11px]" />
                            </Link>
                        </div>

                        {exportNotice && (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
                                <i className="bi bi-check-circle-fill text-emerald-600 shrink-0" />
                                <span>{exportNotice}</span>
                            </div>
                        )}
                        {exportError && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-center gap-2">
                                <i className="bi bi-exclamation-triangle-fill text-rose-600 shrink-0" />
                                <span>{exportError}</span>
                            </div>
                        )}

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {/* Full Clinic Data */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col justify-between space-y-3">
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-xs font-bold text-slate-900">Full Clinic Data</span>
                                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                            Owner
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 leading-relaxed">
                                        Includes all branches, patients, charts, visits, billing, packages, and audit logs.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleTriggerExport('business')}
                                    disabled={isExporting}
                                    data-testid="btn-export-business-settings"
                                    className="inline-flex items-center justify-center gap-2 w-full min-h-[44px] md:min-h-[40px] px-4 py-2 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                                >
                                    <i className={`bi ${isExporting ? 'bi-arrow-repeat animate-spin' : 'bi-download'}`} />
                                    <span>{isExporting ? 'Preparing...' : 'Download Clinic Data'}</span>
                                </button>
                            </div>

                            {/* Branch Data */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col justify-between space-y-3">
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-xs font-bold text-slate-900">Branch Data</span>
                                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                                            Single Branch
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 leading-relaxed mb-2">
                                        Includes records and activity for one selected branch only.
                                    </p>
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0">
                                        <label htmlFor="settings-branch-select" className="text-[11px] font-medium text-slate-600 shrink-0">
                                            Branch:
                                        </label>
                                        <CustomSelect
                                            id="settings-branch-select"
                                            value={String(selectedBranchId)}
                                            onChange={(val) => setSelectedBranchId(Number(val))}
                                            disabled={isExporting}
                                            ariaLabel="Target Branch"
                                            sheetTitle="Target Export Branch"
                                            className="w-full min-w-0 flex-1"
                                            options={
                                                branches && branches.length > 0
                                                    ? branches.map((b) => ({
                                                        value: String(b.id),
                                                        label: `${b.name} (${b.status})`,
                                                    }))
                                                    : [
                                                        {
                                                            value: String(branch?.id ?? 0),
                                                            label: branch?.name ?? 'Active Branch',
                                                        },
                                                    ]
                                            }
                                        />
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleTriggerExport('branch')}
                                    disabled={isExporting || !selectedBranchId}
                                    data-testid="btn-export-branch-settings"
                                    className="inline-flex items-center justify-center gap-2 w-full min-h-[44px] md:min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                                >
                                    <i className={`bi ${isExporting ? 'bi-arrow-repeat animate-spin' : 'bi-building-down'}`} />
                                    <span>{isExporting ? 'Preparing...' : 'Download Branch Data'}</span>
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1">
                                <i className="bi bi-shield-lock-fill text-teal-600" /> Encrypted ZIP
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="inline-flex items-center gap-1">
                                <i className="bi bi-check2-circle text-emerald-600" /> Checksum verified
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="inline-flex items-center gap-1">
                                <i className="bi bi-lock text-slate-500" /> No passwords included
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="inline-flex items-center gap-1">
                                <i className="bi bi-arrow-repeat text-indigo-600" /> Available anytime
                            </span>
                        </div>
                    </div>
                    )}

                    {/* APP & INSTALLATION */}
                    <div
                        className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-2xs space-y-4"
                        data-testid="admin-app-installation-section"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-[#122a50]">App &amp; Installation</h2>
                                <p className="text-xs text-slate-500">
                                    Add DENTRA to your computer, tablet, or phone.
                                </p>
                            </div>
                            <Link
                                href="/app/settings/app"
                                data-testid="admin-settings-open-install"
                                className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline no-underline shrink-0"
                            >
                                Full setup page &rarr;
                            </Link>
                        </div>
                        <PwaInstallCard
                            appName={tenant?.short_name || 'DENTRA'}
                            logoUrl={tenant?.logo_url ?? null}
                            mode="contextual"
                        />
                    </div>
                </div>
            </PageContainer>

            <ConfirmDialog
                open={showRemoveLogoConfirm}
                onOpenChange={setShowRemoveLogoConfirm}
                destructive
                busy={isRemovingLogo}
                busyLabel="Removing…"
                title="Remove clinic branding logo?"
                description="Your clinic logo will be removed from patient printouts, prescription headers, invoices, and navigation until a new logo is uploaded."
                confirmLabel="Remove Logo"
                onConfirm={handleRemoveLogo}
                testId="confirm-remove-logo"
            />
        </AppShellLayout>
    );
}
