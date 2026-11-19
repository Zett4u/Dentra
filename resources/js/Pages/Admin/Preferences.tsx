import React, { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, ClinicSettings, FoundationProcedureTemplate } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';

interface AdminPreferencesProps extends AdminBaseProps {
    clinicSettings?: ClinicSettings;
    procedureTemplates?: FoundationProcedureTemplate[];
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
    procedureTemplates = [],
    seatGovernance = null,
}: AdminPreferencesProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );

    const [defaultChartMode, setDefaultChartMode] = useState<'digital_index_card' | 'odontogram' | 'split'>(
        clinicSettings?.default_clinical_chart ?? 'split'
    );
    const [operationsMode, setOperationsMode] = useState<'solo_practice' | 'team_based' | 'custom'>(
        clinicSettings?.operations_mode ?? 'team_based'
    );
    const [clinicReplyToEmail, setClinicReplyToEmail] = useState(clinicSettings?.reply_to_email ?? '');
    const [clinicDisplayName, setClinicDisplayName] = useState(clinicSettings?.name ?? tenant?.name ?? '');
    const [clinicTimezone, setClinicTimezone] = useState(clinicSettings?.timezone ?? tenant?.timezone ?? 'Asia/Manila');
    const [clinicCurrency, setClinicCurrency] = useState(clinicSettings?.currency ?? tenant?.currency ?? 'PHP');
    const [selectedLogoFile, setSelectedLogoFile] = useState<File | null>(null);
    const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
    const [isUploadingLogo, setIsUploadingLogo] = useState(false);
    const [isRemovingLogo, setIsRemovingLogo] = useState(false);
    const [showRemoveLogoConfirm, setShowRemoveLogoConfirm] = useState(false);
    const [tplKeyword, setTplKeyword] = useState('');
    const [tplFinding, setTplFinding] = useState('');
    const [tplFee, setTplFee] = useState('');
    const [tplSearch, setTplSearch] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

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
                router.reload();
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
                router.reload();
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
                default_clinical_chart: defaultChartMode,
                operations_mode: operationsMode,
                name: clinicDisplayName.trim() || undefined,
                timezone: clinicTimezone,
                currency: clinicCurrency,
                reply_to_email: clinicReplyToEmail ? clinicReplyToEmail.trim() : null,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Clinical preferences and operations mode updated.');
                router.reload({ only: ['clinicSettings', 'tenant'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to save clinical preferences.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveProcedureTemplate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/procedure-templates', {
                trigger_keyword: tplKeyword,
                finding_text: tplFinding,
                default_fee: parseFloat(tplFee || '0'),
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Procedure template saved.');
                setTplKeyword('');
                setTplFinding('');
                setTplFee('');
                router.reload({ only: ['procedureTemplates'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to save procedure template.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const filteredTemplates = useMemo(() => {
        const needle = tplSearch.trim().toLowerCase();
        if (!needle) return procedureTemplates;
        return procedureTemplates.filter(
            (pt) =>
                pt.trigger_keyword.toLowerCase().includes(needle) ||
                pt.finding_text.toLowerCase().includes(needle)
        );
    }, [procedureTemplates, tplSearch]);

    const procedureColumns = useMemo<DataTableColumn<FoundationProcedureTemplate>[]>(
        () => [
            {
                key: 'trigger_keyword',
                header: 'Keyword',
                kind: 'text',
                sortValue: (pt) => pt.trigger_keyword,
                render: (pt) => (
                    <code className="inline-flex rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                        {pt.trigger_keyword}
                    </code>
                ),
            },
            {
                key: 'finding_text',
                header: 'Procedure / Service Name',
                kind: 'text',
                sortValue: (pt) => pt.finding_text,
                render: (pt) => <span className="font-medium text-slate-900">{pt.finding_text}</span>,
            },
            {
                key: 'default_fee',
                header: 'Default Fee',
                kind: 'currency',
                sortValue: (pt) => Number(pt.default_fee),
                render: (pt) =>
                    `₱${Number(pt.default_fee).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
            },
        ],
        []
    );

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
            <Head title="Clinic Settings & Fee Catalog · Clinic Admin · DENTRA" />

            <div className="space-y-5 min-w-0 max-w-full">
                <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
                    <nav
                        aria-label="Clinic Administration Breadcrumb"
                        data-testid="admin-breadcrumb"
                        className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 text-xs"
                    >
                        <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                            <Link
                                href="/app/admin"
                                data-testid="breadcrumb-admin-home"
                                className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] hover:underline no-underline shrink-0"
                            >
                                <i className="bi bi-speedometer2" aria-hidden="true" />
                                <span>Admin Dashboard</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="font-bold text-slate-800 truncate">Clinic Settings</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {seatGovernance && (
                                <span
                                    data-testid="admin-nav-plan-summary"
                                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 tabular-nums"
                                >
                                    <span>Plan: {seatGovernance.plan_code.replace('dentra_', '').replace('clinic-', '').toUpperCase()}</span>
                                    <span>•</span>
                                    <span>Seats: {seatGovernance.reserved_seats}/{seatGovernance.max_users}</span>
                                    {seatGovernance.subscription_version ? (
                                        <>
                                            <span>•</span>
                                            <span>v{seatGovernance.subscription_version}</span>
                                        </>
                                    ) : null}
                                </span>
                            )}
                            <Link
                                href="/app/admin"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition no-underline"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Back to Overview</span>
                            </Link>
                        </div>
                    </nav>

                    <div className="min-w-0 flex-1">
                        <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                            Clinic Settings, Clinical Preferences &amp; Fee Catalog
                        </h1>
                        <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
                            Configure clinic branding, workflow mode, default charting layout, and standard service fees.
                        </p>
                    </div>
                </header>

                {(isReadOnly || actionMessage || actionError) && (
                    <AdminModuleNav
                        activeModule="dashboard"
                        seatGovernance={seatGovernance}
                        adminPermissions={adminPermissions}
                        actionMessage={actionMessage}
                        actionError={actionError}
                        isReadOnly={isReadOnly}
                    />
                )}

                <div className="space-y-6" data-testid="clinical-preferences-panel">
                    {/* Clinic Branding & Identity Card */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4" data-testid="clinic-branding-card">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                            <div>
                                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                    <i className="bi bi-image text-indigo-600" />
                                    <span>Clinic Branding &amp; Visual Identity</span>
                                </h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                    Upload official clinic logo used across patient printouts, prescription headers, invoices, and application navigation.
                                </p>
                            </div>
                            {tenant?.logo_url && (
                                <StatusBadge tone="success" icon="bi-check-circle-fill">
                                    Branding Active
                                </StatusBadge>
                            )}
                        </div>

                        <form onSubmit={handleUploadLogo} className="flex flex-col sm:flex-row items-start sm:items-center gap-6 pt-2">
                            <div className="flex-shrink-0">
                                {logoPreviewUrl ? (
                                    <div className="relative group">
                                        <img
                                            src={logoPreviewUrl}
                                            alt="Preview"
                                            className="h-20 w-20 rounded-2xl object-contain bg-slate-50 border-2 border-indigo-500 p-1 shadow-xs"
                                        />
                                        <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold">
                                            Preview
                                        </span>
                                    </div>
                                ) : tenant?.logo_url ? (
                                    <img
                                        src={tenant.logo_url}
                                        alt={tenant.name || 'Clinic Logo'}
                                        className="h-20 w-20 rounded-2xl object-contain bg-slate-50 border border-slate-200 p-1 shadow-2xs"
                                    />
                                ) : (
                                    <div className="h-20 w-20 rounded-2xl bg-slate-100 border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400">
                                        <i className="bi bi-building text-2xl" />
                                        <span className="text-[9px] font-semibold mt-1">No Logo</span>
                                    </div>
                                )}
                            </div>

                            <div className="flex-1 min-w-0 space-y-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Select Image File (PNG, JPG, WebP · Max 2MB · SVG disallowed)
                                    </label>
                                    <input
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp"
                                        onChange={handleLogoFileChange}
                                        disabled={isReadOnly || isUploadingLogo}
                                        className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer disabled:opacity-50"
                                        data-testid="clinic-logo-input"
                                    />
                                </div>
                                <div className="flex flex-wrap items-center gap-3">
                                    <button
                                        type="submit"
                                        disabled={!selectedLogoFile || isReadOnly || isUploadingLogo}
                                        className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 gap-1.5 px-4 py-2 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] text-white text-xs font-bold shadow-2xs disabled:opacity-50 transition-colors cursor-pointer w-full sm:w-auto"
                                        data-testid="btn-upload-logo"
                                    >
                                        {isUploadingLogo ? (
                                            <>
                                                <i className="bi bi-arrow-repeat animate-spin" />
                                                <span>Uploading...</span>
                                            </>
                                        ) : (
                                            <>
                                                <i className="bi bi-cloud-arrow-up" />
                                                <span>Upload Branding Logo</span>
                                            </>
                                        )}
                                    </button>
                                    {selectedLogoFile && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedLogoFile(null);
                                                setLogoPreviewUrl(null);
                                            }}
                                            className="min-h-[44px] md:min-h-9 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 transition-colors w-full sm:w-auto text-center"
                                        >
                                            Cancel
                                        </button>
                                    )}
                                    {tenant?.logo_url && !isReadOnly && (
                                        <button
                                            type="button"
                                            onClick={() => setShowRemoveLogoConfirm(true)}
                                            disabled={isRemovingLogo || isUploadingLogo}
                                            data-testid="btn-remove-logo"
                                            className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer w-full sm:w-auto"
                                        >
                                            <i className="bi bi-trash3" />
                                            <span>{isRemovingLogo ? 'Removing...' : 'Remove Logo'}</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        </form>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                        <form onSubmit={handleSaveClinicalPreferences} className="space-y-6">
                            <div className="space-y-3 pb-4 border-b border-slate-100" data-testid="clinic-profile-card">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-building-gear text-teal-600" />
                                        <span>Clinic Practice Profile (Name, Timezone &amp; Currency)</span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Configure official clinic display name, operational timezone for scheduling and queue timestamps, and currency.
                                    </p>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                                            Timezone
                                        </label>
                                        <select
                                            disabled={isReadOnly}
                                            value={clinicTimezone}
                                            onChange={(e) => setClinicTimezone(e.target.value)}
                                            data-testid="select-clinic-timezone"
                                            className="w-full px-3 py-2 min-h-[44px] md:min-h-9 border border-slate-200 rounded-xl text-base sm:text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                                        >
                                            <option value="Asia/Manila">Asia/Manila (GMT+8)</option>
                                            <option value="Asia/Singapore">Asia/Singapore (GMT+8)</option>
                                            <option value="Asia/Tokyo">Asia/Tokyo (GMT+9)</option>
                                            <option value="UTC">UTC</option>
                                            <option value="America/New_York">America/New_York</option>
                                            <option value="America/Los_Angeles">America/Los_Angeles</option>
                                            <option value="Europe/London">Europe/London</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                            Currency
                                        </label>
                                        <select
                                            disabled={isReadOnly}
                                            value={clinicCurrency}
                                            onChange={(e) => setClinicCurrency(e.target.value)}
                                            data-testid="select-clinic-currency"
                                            className="w-full px-3 py-2 min-h-[44px] md:min-h-9 border border-slate-200 rounded-xl text-base sm:text-xs text-slate-800 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                                        >
                                            <option value="PHP">PHP (₱)</option>
                                            <option value="USD">USD ($)</option>
                                            <option value="SGD">SGD (S$)</option>
                                            <option value="EUR">EUR (€)</option>
                                            <option value="GBP">GBP (£)</option>
                                            <option value="AUD">AUD (A$)</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-3" data-testid="operations-mode-card">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-gear-wide-connected text-teal-600" />
                                        <span>Clinic Operations Mode (Workflow Configuration)</span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Define the operational staffing arrangement for your clinic. In Solo Practice mode, doctors handle reception, queue, treatment, and routine billing through one account.
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {[
                                        {
                                            id: 'solo_practice' as const,
                                            title: 'Solo Practice / All-in-One',
                                            badge: '1-Doctor Clinics',
                                            desc: 'Designed for clinics where the dentist performs reception, queue check-in, appointments, treatment, and routine billing with zero account switching.',
                                        },
                                        {
                                            id: 'team_based' as const,
                                            title: 'Team-Based Practice',
                                            badge: 'Standard Staffed Clinic',
                                            desc: 'Designed for clinics with receptionists, dental assistants, and cashiers. Operational responsibilities are segregated by role.',
                                        },
                                        {
                                            id: 'custom' as const,
                                            title: 'Custom / Hybrid Mode',
                                            badge: 'Branch Flexibility',
                                            desc: 'Tailor operational presets per branch and per employee. A doctor can act as solo receptionist/cashier at one branch and strictly clinical at another.',
                                        },
                                    ].map((mode) => (
                                        <label
                                            key={mode.id}
                                            data-testid={`operations-mode-${mode.id}`}
                                            className={`cursor-pointer rounded-xl border-2 p-4 transition flex flex-col justify-between ${
                                                operationsMode === mode.id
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

                            <div className="space-y-3 pt-4 border-t border-slate-100">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-layout-split text-teal-600" />
                                        <span>Default Clinical Chart View</span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Configure which clinical charting interface opens by default when doctors launch a clinical encounter in Doctor Command Center.
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {[
                                        {
                                            id: 'digital_index_card' as const,
                                            title: 'Legacy Digital Index Card',
                                            desc: 'Opens the chronological Philippines dental index card ledger first (procedures, fees, discounts, payments, running balance).',
                                        },
                                        {
                                            id: 'odontogram' as const,
                                            title: 'Interactive 5-Surface Odontogram',
                                            desc: 'Opens the anatomical FDI 5-surface permanent (11–48) & primary (51–85) dental chart first.',
                                        },
                                        {
                                            id: 'split' as const,
                                            title: 'Split View (Odontogram + Index Card)',
                                            desc: 'Displays both the interactive 5-surface Odontogram and the Digital Index Card in one unified workspace.',
                                        },
                                    ].map((opt) => (
                                        <label
                                            key={opt.id}
                                            data-testid={`chart-pref-${opt.id}`}
                                            className={`cursor-pointer rounded-xl border-2 p-4 transition flex flex-col justify-between ${
                                                defaultChartMode === opt.id
                                                    ? 'border-emerald-600 bg-emerald-50/40'
                                                    : 'border-slate-200 hover:border-slate-300'
                                            }`}
                                        >
                                            <div>
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-slate-900">{opt.title}</span>
                                                    <input
                                                        type="radio"
                                                        name="default_clinical_chart"
                                                        disabled={isReadOnly}
                                                        value={opt.id}
                                                        checked={defaultChartMode === opt.id}
                                                        onChange={() => setDefaultChartMode(opt.id)}
                                                        className="text-emerald-600"
                                                    />
                                                </div>
                                                <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">{opt.desc}</p>
                                            </div>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-3 pt-4 border-t border-slate-100" data-testid="reply-to-email-section">
                                <div>
                                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <i className="bi bi-envelope-at text-teal-600" />
                                        <span>Transactional Email &amp; Reply-To Routing</span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Outbound emails deliver via authorized practice sender with dynamic clinic sender identity. Patient replies route to your verified clinic mailbox.
                                    </p>
                                </div>
                                <div className="max-w-md">
                                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                        Clinic Reply-To Mailbox (Optional)
                                    </label>
                                    <input
                                        type="email"
                                        disabled={isReadOnly}
                                        value={clinicReplyToEmail}
                                        onChange={(e) => setClinicReplyToEmail(e.target.value)}
                                        placeholder="e.g. reception@yourdentalclinic.com"
                                        data-testid="input-clinic-reply-to"
                                        className="w-full px-3 py-2 min-h-[44px] md:min-h-9 border border-slate-200 rounded-xl text-base sm:text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
                                <div className="text-xs text-slate-500">
                                    Active Default:{' '}
                                    <strong className="font-mono text-slate-900" data-testid="active-default-chart-mode">
                                        {defaultChartMode}
                                    </strong>
                                </div>
                                {!isReadOnly && (
                                    <button
                                        type="submit"
                                        data-testid="btn-save-clinical-preferences"
                                        disabled={isSubmitting}
                                        className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 w-full sm:w-auto cursor-pointer"
                                    >
                                        {isSubmitting ? 'Saving...' : 'Save Clinical Preferences'}
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>

                    <DataTable<FoundationProcedureTemplate>
                        caption="Clinic Service and Procedure Fee Catalog"
                        columns={procedureColumns}
                        data={filteredTemplates}
                        getRowKey={(pt) => String(pt.id)}
                        density="compact"
                        testId="procedure-templates-table"
                        className="rounded-2xl"
                        clientPagination={{
                            initialPageSize: 10,
                            pageSizeOptions: [10, 25, 50, 100],
                            itemLabel: 'procedures',
                        }}
                        toolbar={
                            <div>
                                <div className="px-4 py-4 sm:px-6 border-b border-slate-100">
                                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                        Clinic Service &amp; Procedure Fee Catalog ({procedureTemplates.length})
                                    </h3>
                                </div>

                                {!isReadOnly && (
                                    <form
                                        onSubmit={handleSaveProcedureTemplate}
                                        className="p-4 sm:px-6 bg-slate-50/80 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                                    >
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                                Trigger Keyword *
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                data-testid="input-tpl-keyword"
                                                value={tplKeyword}
                                                onChange={(e) => setTplKeyword(e.target.value)}
                                                placeholder="e.g. prophy"
                                                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-lg border border-slate-300 bg-white text-base sm:text-xs font-mono"
                                            />
                                        </div>
                                        <div className="sm:col-span-2">
                                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                                Procedure / Finding Name *
                                            </label>
                                            <input
                                                type="text"
                                                required
                                                data-testid="input-tpl-finding"
                                                value={tplFinding}
                                                onChange={(e) => setTplFinding(e.target.value)}
                                                placeholder="e.g. Oral Prophylaxis (Scaling & Polishing)"
                                                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-lg border border-slate-300 bg-white text-base sm:text-xs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                                                Default Fee (PHP) *
                                            </label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                required
                                                data-testid="input-tpl-fee"
                                                value={tplFee}
                                                onChange={(e) => setTplFee(e.target.value)}
                                                placeholder="1500.00"
                                                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-lg border border-slate-300 bg-white text-base sm:text-xs font-mono"
                                            />
                                        </div>
                                        <div>
                                            <button
                                                type="submit"
                                                data-testid="btn-save-procedure-template"
                                                disabled={isSubmitting}
                                                className="w-full inline-flex items-center justify-center min-h-[44px] md:min-h-9 px-3 py-2 rounded-lg bg-[#122a50] text-white text-xs font-bold hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                                            >
                                                + Save Service
                                            </button>
                                        </div>
                                    </form>
                                )}

                                <TableToolbar
                                    embedded
                                    testId="procedure-templates-toolbar"
                                    search={{
                                        value: tplSearch,
                                        onChange: setTplSearch,
                                        placeholder: 'Search procedures by trigger keyword or service name...',
                                        label: 'Search procedure templates',
                                    }}
                                    hasActiveFilters={Boolean(tplSearch.trim())}
                                    onResetFilters={() => setTplSearch('')}
                                />
                            </div>
                        }
                        emptyState={
                            tplSearch.trim()
                                ? {
                                      icon: 'bi-search',
                                      title: 'No matching procedure templates',
                                      description: 'Clear your search query to view all configured services.',
                                      secondaryActionLabel: 'Clear search',
                                      onSecondaryAction: () => setTplSearch(''),
                                  }
                                : {
                                      icon: 'bi-card-checklist',
                                      title: 'No custom procedure templates added yet',
                                      description:
                                          'Add a trigger keyword, service description, and default fee above to speed up charting and billing.',
                                  }
                        }
                    />
                </div>
            </div>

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
