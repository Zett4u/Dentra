import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { Button } from '@/Components/ui/Button';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { SearchInput } from '@/Components/ui/SearchInput';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Drawer } from '@/Components/ui/Drawer';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import axios from 'axios';

export interface FoundationBranch {
    id: number;
    name: string;
    slug: string;
    status: string;
    address: string | null;
    phone: string | null;
    memberships_count: number;
    created_at: string | null;
}

export interface FoundationDentist {
    user_id: number;
    name: string;
    email: string | null;
    dentist_profile_id: number | null;
    license_number: string;
    specialization: string;
    can_prescribe: boolean;
    can_supervise: boolean;
    verification_status: string;
    is_verified: boolean;
    verified_at: string | null;
    verified_by_name: string | null;
    expires_at: string | null;
}

export interface FoundationStaff {
    user_id: number;
    name: string;
    email: string | null;
    tenant_role: string;
    status: string;
    assigned_branch_ids: number[];
}

export interface FoundationExport {
    id: number;
    status: string;
    checksum: string | null;
    file_size_bytes: number | null;
    created_at: string | null;
    completed_at: string | null;
    download_url: string;
}

export interface FoundationProcedureTemplate {
    id: number;
    trigger_keyword: string;
    finding_text: string;
    default_fee: number;
    clinical_summary: string | null;
    tooth_number_hint: string | null;
    is_active: boolean;
}

export interface FoundationPageProps extends SharedInertiaProps {
    branches?: FoundationBranch[];
    dentists?: FoundationDentist[];
    staff?: FoundationStaff[];
    exports?: FoundationExport[];
    clinicSettings?: {
        name: string;
        timezone: string;
        currency: string;
        default_clinical_chart: 'digital_index_card' | 'odontogram' | 'split';
    };
    procedureTemplates?: FoundationProcedureTemplate[];
    architecture: {
        adr: string;
        stack: {
            backend: string;
            bridge: string;
            ui: string;
            styling: string;
        };
        tokenStoragePolicy: string;
        sharedPropsPolicy: string;
    };
}

interface DesignComponentSpec {
    id: string;
    component: string;
    purpose: string;
    s106ReuseTarget: string;
    accessibilityContract: string;
}

const COMPONENT_CATALOG: DesignComponentSpec[] = [
    {
        id: 'app-shell',
        component: 'AppShellLayout',
        purpose: 'Enterprise clinic shell with tenant/branch header & capability sidebar',
        s106ReuseTarget: 'Wraps all S1-06 Patient Registry & Profile views',
        accessibilityContract: 'Skip-to-content link, landmark regions, mobile menu aria-expanded',
    },
    {
        id: 'page-header',
        component: 'PageHeader',
        purpose: 'Consistent page heading, eyebrow badge, and primary action bar',
        s106ReuseTarget: 'Patient Registry header & Register New Patient trigger',
        accessibilityContract: 'Single h1 hierarchy with semantic header landmark',
    },
    {
        id: 'search-input',
        component: 'SearchInput',
        purpose: 'Debounced-ready search field with clear button & accessible search role',
        s106ReuseTarget: 'Blind-index patient lookup (chart_number, last_name, mobile)',
        accessibilityContract: 'role="search", explicit label, keyboard-accessible clear control',
    },
    {
        id: 'data-table',
        component: 'DataTable',
        purpose: 'Typed tabular grid with integrated loading, empty, and error states',
        s106ReuseTarget: 'Paginated Patient Registry table & branch assignment list',
        accessibilityContract: 'Table caption, scope="col", keyboard Enter/Space row activation',
    },
    {
        id: 'drawer',
        component: 'Drawer',
        purpose: 'Slide-over dialog for registration forms and quick patient summaries',
        s106ReuseTarget: 'New Patient Registration form & Patient Profile quick-view drawer',
        accessibilityContract: 'role="dialog", aria-modal="true", Escape key handler',
    },
    {
        id: 'input-field',
        component: 'InputField / SelectField',
        purpose: 'Form controls with linked hint and validation alert messages',
        s106ReuseTarget: 'Demographics, guardian link, and emergency contact inputs',
        accessibilityContract: 'htmlFor label binding, aria-invalid, aria-describedby error alert',
    },
];

export default function FoundationIndex({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    architecture,
    branches = [],
    dentists = [],
    staff = [],
    exports = [],
    clinicSettings,
    procedureTemplates = [],
}: FoundationPageProps) {
    const [activeTab, setActiveTab] = useState<'branches' | 'dentists' | 'staff' | 'preferences' | 'exports' | 'design'>('branches');
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Clinical Preferences & Procedure Template state
    const [defaultChartMode, setDefaultChartMode] = useState<'digital_index_card' | 'odontogram' | 'split'>(
        clinicSettings?.default_clinical_chart ?? 'split'
    );
    const [clinicDisplayName, setClinicDisplayName] = useState(clinicSettings?.name ?? tenant?.name ?? '');
    const [tplKeyword, setTplKeyword] = useState('');
    const [tplFinding, setTplFinding] = useState('');
    const [tplFee, setTplFee] = useState('');
    const [tplSummary, setTplSummary] = useState('');

    // Branch Modal State
    const [showAddBranchModal, setShowAddBranchModal] = useState(false);
    const [branchName, setBranchName] = useState('');
    const [branchSlug, setBranchSlug] = useState('');
    const [branchAddress, setBranchAddress] = useState('');
    const [branchPhone, setBranchPhone] = useState('');

    // Dentist Credentials Modal State
    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [licenseNumber, setLicenseNumber] = useState('');
    const [specialization, setSpecialization] = useState('General Dentistry');
    const [canPrescribe, setCanPrescribe] = useState(true);
    const [canSupervise, setCanSupervise] = useState(false);

    // Export Generation State
    const [isGeneratingExport, setIsGeneratingExport] = useState(false);

    // Design System tab states
    const [searchFilter, setSearchFilter] = useState('');
    const [drawerOpen, setDrawerOpen] = useState(false);

    // Handlers
    const handleCreateBranch = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/branches', {
                name: branchName,
                slug: branchSlug || undefined,
                address: branchAddress || undefined,
                phone: branchPhone || undefined,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch created successfully.');
                setShowAddBranchModal(false);
                setBranchName('');
                setBranchSlug('');
                setBranchAddress('');
                setBranchPhone('');
                router.reload({ only: ['branches'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to create branch.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveDentistCredentials = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingDentist) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/foundation/dentists/${editingDentist.user_id}/credentials`, {
                license_number: licenseNumber,
                specialization,
                can_prescribe: canPrescribe,
                can_supervise: canSupervise,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Dentist credentials updated.');
                setEditingDentist(null);
                router.reload({ only: ['dentists'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to update dentist credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleVerifyDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/verify`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} verified successfully.`);
                router.reload({ only: ['dentists'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to verify doctor credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} credentials revoked.`);
                router.reload({ only: ['dentists'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to revoke doctor credentials.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleToggleStaffBranch = async (userId: number, branchId: number, currentlyAssigned: boolean) => {
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/staff/assign-branch', {
                user_id: userId,
                branch_id: branchId,
                assigned: !currentlyAssigned,
            });

            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch assignment updated.');
                router.reload({ only: ['staff'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to update branch assignment.');
        }
    };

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
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to generate clinic data export.');
        } finally {
            setIsGeneratingExport(false);
        }
    };

    const handleSaveClinicalPreferences = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/clinical-preferences', {
                default_clinical_chart: defaultChartMode,
                name: clinicDisplayName || undefined,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Clinical preferences updated.');
                router.reload({ only: ['clinicSettings', 'tenant'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to save clinical preferences.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSaveProcedureTemplate = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);

        try {
            const res = await axios.post('/app/foundation/procedure-templates', {
                trigger_keyword: tplKeyword,
                finding_text: tplFinding,
                default_fee: parseFloat(tplFee || '0'),
                clinical_summary: tplSummary || undefined,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Procedure template saved.');
                setTplKeyword('');
                setTplFinding('');
                setTplFee('');
                setTplSummary('');
                router.reload({ only: ['procedureTemplates'] });
            }
        } catch (err: any) {
            setActionError(err.response?.data?.message || 'Failed to save procedure template.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const filteredComponents = COMPONENT_CATALOG.filter(
        (item) =>
            item.component.toLowerCase().includes(searchFilter.toLowerCase()) ||
            item.s106ReuseTarget.toLowerCase().includes(searchFilter.toLowerCase())
    );

    const designColumns: DataTableColumn<DesignComponentSpec>[] = [
        {
            key: 'component',
            header: 'Component',
            className: 'font-mono text-xs font-semibold text-slate-800',
        },
        {
            key: 'purpose',
            header: 'Operational Purpose',
            className: 'text-xs text-slate-600',
        },
        {
            key: 's106ReuseTarget',
            header: 'S1-06 Reuse Target',
            className: 'text-xs text-emerald-800 font-medium',
        },
        {
            key: 'accessibilityContract',
            header: 'Accessibility Contract',
            className: 'text-xs font-mono text-slate-500',
        },
    ];

    return (
        <AppShellLayout
            user={auth.user}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            activeSection="dashboard"
        >
            <Head title="Clinic Administration & Foundation · DENTRA V2" />

            <div data-testid="permitted-capabilities-list" className="sr-only">
                {Object.entries(capabilities ?? {})
                    .filter(([, allowed]) => Boolean(allowed))
                    .map(([cap]) => cap)
                    .join(', ')}
            </div>

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'DENTRA Practice'}`}
                title="Practice Operations & Governance"
                subtitle="Manage operational branches, doctor PRC credentialing, staff authorizations, and cryptographic data portability."
                badge={
                    <span
                        data-testid="foundation-badge"
                        className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300"
                    >
                        Active Clinic
                    </span>
                }
                actions={
                    <div className="flex items-center gap-2">
                        {activeTab === 'branches' && (
                            <button
                                type="button"
                                data-testid="btn-add-branch"
                                onClick={() => setShowAddBranchModal(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition"
                            >
                                <i className="bi bi-plus-lg" />
                                <span>Add Operational Branch</span>
                            </button>
                        )}
                        {activeTab === 'exports' && (
                            <button
                                type="button"
                                data-testid="btn-generate-export"
                                disabled={isGeneratingExport}
                                onClick={handleGenerateExport}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50"
                            >
                                <i className={`bi ${isGeneratingExport ? 'bi-arrow-repeat animate-spin' : 'bi-shield-check'}`} />
                                <span>{isGeneratingExport ? 'Compiling Archive...' : 'Generate SHA-256 Export'}</span>
                            </button>
                        )}
                    </div>
                }
            />

            <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
                {/* Feedback Alerts */}
                {actionMessage && (
                    <AlertBanner tone="success" title="Administrative Notice">
                        {actionMessage}
                    </AlertBanner>
                )}
                {actionError && (
                    <AlertBanner tone="danger" title="Error Notice">
                        {actionError}
                    </AlertBanner>
                )}

                {/* Tab Navigation */}
                <div className="flex border-b border-slate-200 gap-1 overflow-x-auto pb-px">
                    <button
                        type="button"
                        data-testid="tab-branches"
                        onClick={() => setActiveTab('branches')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'branches'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-buildings mr-2" />
                        Operational Branches ({branches.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-dentists"
                        onClick={() => setActiveTab('dentists')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'dentists'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-award mr-2" />
                        Doctor Credentialing &amp; PRC ({dentists.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-staff"
                        onClick={() => setActiveTab('staff')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'staff'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-people mr-2" />
                        Staff &amp; Branch Assignments ({staff.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-preferences"
                        onClick={() => setActiveTab('preferences')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'preferences'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-sliders mr-2" />
                        Clinical Preferences &amp; Fee Catalog ({procedureTemplates.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-exports"
                        onClick={() => setActiveTab('exports')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'exports'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-cloud-arrow-down mr-2" />
                        Data Portability &amp; Exports ({exports.length})
                    </button>
                    <button
                        type="button"
                        data-testid="tab-design"
                        onClick={() => setActiveTab('design')}
                        className={`px-4 py-2.5 text-xs font-bold border-b-2 transition whitespace-nowrap ${
                            activeTab === 'design'
                                ? 'border-emerald-600 text-emerald-700'
                                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                        }`}
                    >
                        <i className="bi bi-layers mr-2" />
                        Architecture &amp; UI System
                    </button>
                </div>

                {/* Tab 1: Operational Branches */}
                {activeTab === 'branches' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Operational Branch Locations
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Clinical branches managed under this tenant. Reception and doctors are isolated by branch context.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Branch Name</th>
                                        <th className="py-3 px-4">Slug / Identifier</th>
                                        <th className="py-3 px-4">Address</th>
                                        <th className="py-3 px-4">Contact Phone</th>
                                        <th className="py-3 px-4 text-center">Active Personnel</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {branches.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                                                No operational branches configured. Click &quot;Add Operational Branch&quot; to create one.
                                            </td>
                                        </tr>
                                    ) : (
                                        branches.map((b) => (
                                            <tr key={b.id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900 flex items-center gap-2">
                                                    <i className="bi bi-building text-slate-400" />
                                                    <span>{b.name}</span>
                                                </td>
                                                <td className="py-3.5 px-4 font-mono text-slate-600">
                                                    {b.slug}
                                                </td>
                                                <td className="py-3.5 px-4 text-slate-600">
                                                    {b.address || '—'}
                                                </td>
                                                <td className="py-3.5 px-4 font-mono text-slate-600">
                                                    {b.phone || '—'}
                                                </td>
                                                <td className="py-3.5 px-4 text-center font-mono font-semibold text-slate-700">
                                                    {b.memberships_count}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-emerald-100 text-emerald-800">
                                                        {b.status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Tab 2: Doctor Credentialing */}
                {activeTab === 'dentists' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Professional Doctor Credentialing &amp; Licensing (PRC)
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Authoritative clinical standing governance. Only verified doctors with valid PRC license numbers can conduct clinical encounters.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Doctor Name</th>
                                        <th className="py-3 px-4">PRC License #</th>
                                        <th className="py-3 px-4">Specialization</th>
                                        <th className="py-3 px-4 text-center">Prescribing Authority</th>
                                        <th className="py-3 px-4 text-center">Supervising Authority</th>
                                        <th className="py-3 px-4 text-center">Verification Standing</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {dentists.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                                No doctor accounts found in this tenant. Invite doctor accounts from Xoftware X Central.
                                            </td>
                                        </tr>
                                    ) : (
                                        dentists.map((d) => (
                                            <tr key={d.user_id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{d.name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{d.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4 font-mono font-bold text-blue-700">
                                                    {d.license_number || (
                                                        <span className="text-slate-400 italic font-normal">Pending Registration</span>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-slate-700 font-medium">
                                                    {d.specialization}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        d.can_prescribe ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                                                    }`}>
                                                        {d.can_prescribe ? 'Authorized' : 'Restricted'}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        d.can_supervise ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-500'
                                                    }`}>
                                                        {d.can_supervise ? 'Authorized' : 'Restricted'}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        data-testid={`dentist-standing-${d.user_id}`}
                                                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                                                            d.is_verified
                                                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                                                        }`}
                                                    >
                                                        {d.is_verified ? 'Verified Active' : d.verification_status}
                                                    </span>
                                                    {d.verified_by_name && (
                                                        <div className="text-[10px] text-slate-400 mt-0.5">
                                                            by {d.verified_by_name}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-edit-dentist-${d.user_id}`}
                                                            onClick={() => {
                                                                setEditingDentist(d);
                                                                setLicenseNumber(d.license_number);
                                                                setSpecialization(d.specialization);
                                                                setCanPrescribe(d.can_prescribe);
                                                                setCanSupervise(d.can_supervise);
                                                            }}
                                                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
                                                        >
                                                            Edit Credentials
                                                        </button>
                                                        {!d.is_verified ? (
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-verify-dentist-${d.user_id}`}
                                                                disabled={isSubmitting || !d.license_number}
                                                                onClick={() => handleVerifyDentist(d)}
                                                                className="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition disabled:opacity-50"
                                                            >
                                                                Verify PRC
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-revoke-dentist-${d.user_id}`}
                                                                disabled={isSubmitting}
                                                                onClick={() => handleRevokeDentist(d)}
                                                                className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition disabled:opacity-50"
                                                            >
                                                                Revoke
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Tab 3: Staff & Branch Assignments */}
                {activeTab === 'staff' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Clinical Staff &amp; Operational Branch Assignment
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Toggle operational branch access for receptionists, nurses, and attending dentists.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Staff Member</th>
                                        <th className="py-3 px-4">Role Standing</th>
                                        <th className="py-3 px-4">Assigned Operational Branches</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {staff.length === 0 ? (
                                        <tr>
                                            <td colSpan={3} className="py-8 text-center text-slate-400 italic">
                                                No personnel registered in this tenant.
                                            </td>
                                        </tr>
                                    ) : (
                                        staff.map((s) => (
                                            <tr key={s.user_id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{s.name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{s.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-slate-100 text-slate-700">
                                                        {s.tenant_role}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {branches.map((b) => {
                                                            const isAssigned = s.assigned_branch_ids.includes(b.id);
                                                            return (
                                                                <button
                                                                    key={b.id}
                                                                    type="button"
                                                                    data-testid={`branch-assign-${s.user_id}-${b.id}`}
                                                                    onClick={() => handleToggleStaffBranch(s.user_id, b.id, isAssigned)}
                                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                                                                        isAssigned
                                                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                                                                            : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'
                                                                    }`}
                                                                >
                                                                    <i className={`bi ${isAssigned ? 'bi-check-circle-fill text-emerald-600' : 'bi-circle text-slate-300'}`} />
                                                                    <span>{b.name}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Tab 4: Clinical Preferences & Service Fee Catalog */}
                {activeTab === 'preferences' && (
                    <div className="space-y-6" data-testid="clinical-preferences-panel">
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Clinic Settings → Clinical Preferences → Default Clinical Chart
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Configure which clinical charting interface opens by default when doctors launch a clinical encounter in the Doctor Command Center. Doctors can still switch views mid-visit.
                                </p>
                            </div>

                            <form onSubmit={handleSaveClinicalPreferences} className="space-y-4">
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
                                                        value={opt.id}
                                                        checked={defaultChartMode === opt.id}
                                                        onChange={() => setDefaultChartMode(opt.id)}
                                                        className="text-emerald-600"
                                                    />
                                                </div>
                                                <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">
                                                    {opt.desc}
                                                </p>
                                            </div>
                                        </label>
                                    ))}
                                </div>

                                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                                    <div className="text-xs text-slate-500">
                                        Active Default:{' '}
                                        <strong className="font-mono text-slate-900" data-testid="active-default-chart-mode">
                                            {defaultChartMode}
                                        </strong>
                                    </div>
                                    <button
                                        type="submit"
                                        data-testid="btn-save-clinical-preferences"
                                        disabled={isSubmitting}
                                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50"
                                    >
                                        {isSubmitting ? 'Saving...' : 'Save Clinical Preferences'}
                                    </button>
                                </div>
                            </form>
                        </div>

                        {/* Service & Procedure Template Fee Catalog */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="px-5 py-4 border-b border-slate-100">
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Clinic Service &amp; Procedure Fee Catalog ({procedureTemplates.length})
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Standardized procedures, trigger keywords, and default PHP fees used for rapid Digital Index Card entry.
                                </p>
                            </div>

                            <form onSubmit={handleSaveProcedureTemplate} className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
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
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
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
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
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
                                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                                    />
                                </div>
                                <div>
                                    <button
                                        type="submit"
                                        data-testid="btn-save-procedure-template"
                                        disabled={isSubmitting}
                                        className="w-full px-3 py-1.5 rounded-lg bg-[#122a50] text-white text-xs font-bold hover:bg-slate-800"
                                    >
                                        + Save Service
                                    </button>
                                </div>
                            </form>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                            <th className="py-2.5 px-4">Keyword</th>
                                            <th className="py-2.5 px-4">Procedure / Service Name</th>
                                            <th className="py-2.5 px-4 text-right">Default Fee</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {procedureTemplates.length === 0 ? (
                                            <tr>
                                                <td colSpan={3} className="py-6 text-center text-slate-400 italic">
                                                    No custom procedure templates added yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            procedureTemplates.map((pt) => (
                                                <tr key={pt.id}>
                                                    <td className="py-2.5 px-4 font-mono font-bold text-indigo-700">
                                                        {pt.trigger_keyword}
                                                    </td>
                                                    <td className="py-2.5 px-4 font-semibold text-slate-800">
                                                        {pt.finding_text}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                                                        ₱{Number(pt.default_fee).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 4: Cryptographic Data Portability & Exports */}
                {activeTab === 'exports' && (
                    <div className="space-y-6">
                        <div className="bg-gradient-to-r from-blue-900 to-indigo-950 p-6 rounded-2xl text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                            <div>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-blue-500/20 text-blue-200 border border-blue-400/30 mb-2">
                                    Zero Data Hostage Guarantee
                                </span>
                                <h3 className="text-lg font-bold text-white">
                                    Authoritative Tenant Cryptographic Data Export
                                </h3>
                                <p className="text-xs text-blue-200 mt-1 max-w-2xl leading-relaxed">
                                    Export all practice master data, branch layouts, and operational ledgers into a portable, cryptographically verified JSON archive protected by SHA-256.
                                </p>
                            </div>
                            <button
                                type="button"
                                data-testid="btn-hero-generate-export"
                                disabled={isGeneratingExport}
                                onClick={handleGenerateExport}
                                className="px-5 py-2.5 bg-white hover:bg-blue-50 text-blue-950 font-bold text-xs rounded-xl shadow-sm transition shrink-0 disabled:opacity-50 flex items-center gap-2"
                            >
                                <i className={`bi ${isGeneratingExport ? 'bi-arrow-repeat animate-spin' : 'bi-download'}`} />
                                <span>{isGeneratingExport ? 'Generating Export...' : 'Request Export Now'}</span>
                            </button>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Generated Clinic Export Archives
                                </h3>
                                <span className="text-xs text-slate-500 font-mono">
                                    {exports.length} Archive{exports.length === 1 ? '' : 's'}
                                </span>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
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
                                                    No export archives generated yet. Click &quot;Request Export Now&quot; to compile your practice archive.
                                                </td>
                                            </tr>
                                        ) : (
                                            exports.map((exp) => (
                                                <tr key={exp.id} className="hover:bg-slate-50/50">
                                                    <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                                                        #{exp.id}
                                                    </td>
                                                    <td className="py-3.5 px-4">
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-emerald-100 text-emerald-800">
                                                            {exp.status}
                                                        </span>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600 truncate max-w-xs" title={exp.checksum || ''}>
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
                                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg transition"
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
                )}

                {/* Tab 5: Architecture & Primitives */}
                {activeTab === 'design' && (
                    <div className="space-y-6">
                        <section aria-labelledby="foundation-status-heading">
                            <h2 id="foundation-status-heading" className="sr-only">
                                Foundation Status
                            </h2>
                            <AlertBanner tone="success" title="S1-05 Architecture & Design System Verified">
                                Frontend Foundation establishes the reusable component library, strict HttpOnly token security, and non-PHI operational context sharing for all downstream sprints.
                            </AlertBanner>
                        </section>

                        <section aria-labelledby="architecture-specs-heading" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <h2 id="architecture-specs-heading" className="sr-only">
                                Architectural Specifications
                            </h2>

                            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Foundation ADR</span>
                                <div className="mt-1 flex items-baseline gap-2">
                                    <span className="text-2xl font-black text-slate-900">{architecture.adr}</span>
                                    <span className="text-xs font-semibold text-emerald-600">Approved</span>
                                </div>
                                <p className="mt-2 text-xs text-slate-600">
                                    Strict decoupling of React components from direct network transports.
                                </p>
                            </div>

                            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Application Stack</span>
                                <div className="mt-1 text-sm font-bold text-slate-900">{architecture.stack.backend}</div>
                                <p className="mt-2 text-xs text-slate-600 font-mono">
                                    {architecture.stack.bridge} + {architecture.stack.styling}
                                </p>
                            </div>

                            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Token Storage Policy</span>
                                <div className="mt-1 text-sm font-bold text-slate-900">Zero Storage Leakage</div>
                                <p className="mt-2 text-xs text-slate-600">
                                    {architecture.tokenStoragePolicy}
                                </p>
                            </div>

                            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Shared Props Boundary</span>
                                <div className="mt-1 text-sm font-bold text-slate-900">Strict Non-PHI Context</div>
                                <p className="mt-2 text-xs text-slate-600">
                                    {architecture.sharedPropsPolicy}
                                </p>
                            </div>
                        </section>

                        <section aria-labelledby="component-catalog-heading" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <h2 id="component-catalog-heading" className="text-base font-bold text-slate-900">
                                    S1-05 Reusable Component Catalog
                                </h2>
                                <div className="w-full sm:w-80">
                                    <SearchInput
                                        id="component-catalog-search"
                                        label="Filter UI primitives"
                                        value={searchFilter}
                                        onChange={setSearchFilter}
                                        placeholder="Filter primitives by name..."
                                    />
                                </div>
                            </div>

                            <DataTable
                                caption="S1-05 Design System Primitives and S1-06 Reuse Mapping"
                                columns={designColumns}
                                data={filteredComponents}
                                getRowKey={(row) => row.id}
                                onRowClick={() => setDrawerOpen(true)}
                                footerSummary={`Showing ${filteredComponents.length} of ${COMPONENT_CATALOG.length} reusable S1-05 UI primitives.`}
                            />
                        </section>
                    </div>
                )}
            </div>

            {/* Modal: Add Branch */}
            {showAddBranchModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <h3 className="text-base font-bold text-slate-900">Add Operational Branch</h3>
                            <button
                                type="button"
                                onClick={() => setShowAddBranchModal(false)}
                                className="text-slate-400 hover:text-slate-600"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateBranch} className="space-y-4 mt-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Branch Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    data-testid="input-branch-name"
                                    value={branchName}
                                    onChange={(e) => setBranchName(e.target.value)}
                                    placeholder="e.g. Mandaue City Satellite"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Slug / Identifier (Optional)
                                </label>
                                <input
                                    type="text"
                                    data-testid="input-branch-slug"
                                    value={branchSlug}
                                    onChange={(e) => setBranchSlug(e.target.value)}
                                    placeholder="e.g. mnd-sat-01"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Address (Optional)
                                </label>
                                <input
                                    type="text"
                                    value={branchAddress}
                                    onChange={(e) => setBranchAddress(e.target.value)}
                                    placeholder="e.g. 2nd Flr City Mall, Mandaue"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Phone (Optional)
                                </label>
                                <input
                                    type="text"
                                    value={branchPhone}
                                    onChange={(e) => setBranchPhone(e.target.value)}
                                    placeholder="e.g. +63 32 888 1234"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setShowAddBranchModal(false)}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-submit-branch"
                                    disabled={isSubmitting || !branchName.trim()}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50"
                                >
                                    {isSubmitting ? 'Creating...' : 'Create Branch'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal: Edit Doctor Credentials */}
            {editingDentist && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Doctor Credentials (PRC)</h3>
                                <p className="text-xs text-slate-500">{editingDentist.name}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditingDentist(null)}
                                className="text-slate-400 hover:text-slate-600"
                            >
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveDentistCredentials} className="space-y-4 mt-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    PRC License Number *
                                </label>
                                <input
                                    type="text"
                                    required
                                    data-testid="input-dentist-prc"
                                    value={licenseNumber}
                                    onChange={(e) => setLicenseNumber(e.target.value)}
                                    placeholder="e.g. PRC-0089421"
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none font-mono font-bold"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                                    Clinical Specialization
                                </label>
                                <select
                                    value={specialization}
                                    onChange={(e) => setSpecialization(e.target.value)}
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                >
                                    <option value="General Dentistry">General Dentistry</option>
                                    <option value="Orthodontics">Orthodontics</option>
                                    <option value="Endodontics">Endodontics</option>
                                    <option value="Periodontics">Periodontics</option>
                                    <option value="Oral & Maxillofacial Surgery">Oral &amp; Maxillofacial Surgery</option>
                                    <option value="Prosthodontics">Prosthodontics</option>
                                    <option value="Pediatric Dentistry">Pediatric Dentistry</option>
                                </select>
                            </div>

                            <div className="space-y-2 pt-2 border-t border-slate-100">
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={canPrescribe}
                                        onChange={(e) => setCanPrescribe(e.target.checked)}
                                        className="rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="text-xs font-semibold text-slate-800">
                                        Prescribing Authority (S2 / Controlled Substances)
                                    </span>
                                </label>

                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={canSupervise}
                                        onChange={(e) => setCanSupervise(e.target.checked)}
                                        className="rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="text-xs font-semibold text-slate-800">
                                        Supervising Dentist Standing
                                    </span>
                                </label>
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setEditingDentist(null)}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    data-testid="btn-submit-dentist-credentials"
                                    disabled={isSubmitting || !licenseNumber.trim()}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50"
                                >
                                    {isSubmitting ? 'Saving...' : 'Save Credentials'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Design System Verification Drawer */}
            <Drawer
                isOpen={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                title="Slide-Over Drawer Primitive Verification"
                subtitle="Accessible modal dialog with Escape key close and backdrop dismissal"
                footer={
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => setDrawerOpen(false)}>
                            Close Drawer
                        </Button>
                    </div>
                }
            >
                <div className="space-y-4 text-sm text-slate-700">
                    <p>
                        This slide-over drawer primitive (<code className="font-mono text-xs">Drawer.tsx</code>)
                        is directly reused in the S1-06 Patient Registry shell for both the{' '}
                        <strong>New Patient Registration</strong> workflow and the{' '}
                        <strong>Patient Profile Quick-View</strong> panel.
                    </p>
                    <AlertBanner tone="success" title="Accessibility Verified">
                        Supports <code className="font-mono text-xs">role=&quot;dialog&quot;</code>,{' '}
                        <code className="font-mono text-xs">aria-modal=&quot;true&quot;</code>, and keyboard{' '}
                        <code className="font-mono text-xs">Escape</code> dismissal.
                    </AlertBanner>
                </div>
            </Drawer>
        </AppShellLayout>
    );
}
