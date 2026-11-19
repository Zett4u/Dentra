import { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { UserAccessManagementDrawer } from '@/Components/platform/UserAccessManagementDrawer';
import { formatRoleLabel } from '@/lib/roleLabels';

interface ClinicDetail {
    id: number;
    name: string;
    slug: string;
    status: string;
    currency: string;
    timezone: string;
    xoftware_org_id?: string | null;
    subscription: {
        plan_code: string;
        status: string;
        expires_at?: string | null;
        entitlements?: Record<string, any>;
    };
    branches: Array<{
        id: number;
        name: string;
        slug: string;
        status: string;
        phone?: string | null;
        address?: string | null;
        assigned_staff_count: number;
        patient_count: number;
        chair_count?: number;
    }>;
    workforce: Array<{
        id: number;
        user_id: number;
        name: string;
        email: string;
        role: string;
        staff_category?: string | null;
        status: string;
        joined_at?: string | null;
    }>;
    support_tickets: Array<{
        id: number;
        ticket_number: string;
        subject: string;
        category: string;
        priority: string;
        status: string;
        created_by?: string | null;
        created_at?: string | null;
    }>;
    created_at?: string;
}

interface Props {
    clinic: ClinicDetail;
}

export default function ClinicShow({ clinic }: Props) {
    const [activeTab, setActiveTab] = useState<'overview' | 'users' | 'branches' | 'operations' | 'audit_support'>('overview');
    const [isAccessDrawerOpen, setIsAccessDrawerOpen] = useState(false);
    const [drawerInitialTab, setDrawerInitialTab] = useState<'password' | 'status_sessions' | 'roles' | 'security'>('password');
    const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
    const [selectedUserData, setSelectedUserData] = useState<any | null>(null);
    const [userSearchQuery, setUserSearchQuery] = useState('');
    const [userRoleFilter, setUserRoleFilter] = useState('all');

    const totalPatients = clinic.branches.reduce((acc, b) => acc + (b.patient_count || 0), 0);
    const totalStaff = clinic.workforce.length;

    const filteredWorkforce = clinic.workforce.filter((m) => {
        if (userRoleFilter !== 'all' && m.role !== userRoleFilter) return false;
        if (userSearchQuery.trim()) {
            const q = userSearchQuery.toLowerCase();
            return (m.name?.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q));
        }
        return true;
    });

    return (
        <AppShellLayout
            activeSection="platform-clinics"
            title={`Clinic Profile — ${clinic.name}`}
            subtitle={`Multi-branch operations, workforce governance, and commercial subscription projection`}
        >
            <Head title={`Clinic Details — ${clinic.name}`} />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-clinic-detail-root">
                {/* Back Link & Header Card */}
                <div className="flex items-center justify-between">
                    <Link
                        href="/app/platform/clinics"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 no-underline"
                    >
                        <i className="bi bi-arrow-left" aria-hidden="true" />
                        <span>Back to All Clinics</span>
                    </Link>
                    <span
                        className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                            clinic.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                        data-testid="badge-clinic-status"
                    >
                        {clinic.status}
                    </span>
                </div>

                {/* Primary Clinic Profile Card with Tabs */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                            <div className="h-12 w-12 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center text-xl font-bold shrink-0">
                                <i className="bi bi-building" aria-hidden="true" />
                            </div>
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-xl font-bold text-slate-900">{clinic.name}</h1>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px] font-medium border border-slate-200/80">
                                        {clinic.slug}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Central Org ID: <span className="font-mono text-slate-700">{clinic.xoftware_org_id || 'unpaired'}</span> · Timezone: {clinic.timezone}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                                <div className="text-slate-500 font-bold uppercase text-[10px]">Subscription Plan</div>
                                <div className="text-sm font-bold text-slate-900 capitalize">
                                    {clinic.subscription.plan_code} ({clinic.subscription.status})
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Navigation Tabs */}
                    <div className="flex items-center gap-1 border-b border-slate-200 -mb-6 mt-4 overflow-x-auto no-scrollbar">
                        {[
                            { id: 'overview', label: 'Overview', icon: 'bi-info-circle' },
                            { id: 'users', label: `Users & Access (${totalStaff})`, icon: 'bi-people' },
                            { id: 'branches', label: `Branches (${clinic.branches.length})`, icon: 'bi-geo-alt' },
                            { id: 'operations', label: 'Operations & Aggregates', icon: 'bi-graph-up' },
                            { id: 'audit_support', label: `Support & Audit (${clinic.support_tickets.length})`, icon: 'bi-shield-check' },
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setActiveTab(t.id as any)}
                                className={`px-4 py-3 min-h-[44px] md:min-h-9 text-xs font-bold border-b-2 transition flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                                    activeTab === t.id
                                        ? 'border-[#122a50] text-[#122a50]'
                                        : 'border-transparent text-slate-500 hover:text-slate-800'
                                }`}
                                data-testid={`tab-clinic-${t.id}`}
                            >
                                <i className={`bi ${t.icon}`} aria-hidden="true" />
                                <span>{t.label}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Tab 1: Overview */}
                {activeTab === 'overview' && (
                    <div className="space-y-6" data-testid="clinic-tab-overview">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-1">
                                <span className="text-xs font-bold text-slate-500 uppercase">Operating Branches</span>
                                <div className="text-2xl font-bold tabular-nums text-slate-900">{clinic.branches.length}</div>
                                <div className="text-[11px] text-slate-500">
                                    {clinic.branches.filter((b) => b.status === 'active').length} active facilities
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-1">
                                <span className="text-xs font-bold text-slate-500 uppercase">Workforce Roster</span>
                                <div className="text-2xl font-bold tabular-nums text-slate-900">{totalStaff}</div>
                                <div className="text-[11px] text-slate-500">
                                    {clinic.workforce.filter((w) => w.role === 'doctor').length} doctors · {clinic.workforce.filter((w) => w.role === 'admin').length} admins
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-1">
                                <span className="text-xs font-bold text-slate-500 uppercase">Registered Patients</span>
                                <div className="text-2xl font-bold tabular-nums text-slate-900">{totalPatients}</div>
                                <div className="text-[11px] text-slate-500">Aggregated across all branches</div>
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900">Commercial Subscription Projection</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="text-[10px] font-bold text-slate-500 uppercase">Plan Code &amp; Tier</div>
                                    <div className="font-mono text-slate-900 font-bold capitalize">{clinic.subscription.plan_code}</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="text-[10px] font-bold text-slate-500 uppercase">Subscription Status</div>
                                    <div className="font-mono text-slate-900 font-bold capitalize">{clinic.subscription.status}</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="text-[10px] font-bold text-slate-500 uppercase">Billing Currency</div>
                                    <div className="font-mono text-slate-900 font-bold">{clinic.currency || 'PHP'}</div>
                                </div>

                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                    <div className="text-[10px] font-bold text-slate-500 uppercase">Expires At / Renewal Date</div>
                                    <div className="font-mono text-slate-900 font-bold">
                                        {clinic.subscription.expires_at
                                            ? new Date(clinic.subscription.expires_at).toLocaleDateString()
                                            : 'Continuous Active'}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 2: Users & Access */}
                {activeTab === 'users' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs space-y-0" data-testid="clinic-tab-users">
                        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                    Clinic Workforce Directory ({clinic.workforce.length})
                                </span>
                                <p className="text-[11px] text-slate-500">Cross-branch authorizations &amp; complete access governance</p>
                            </div>

                            {/* Search & Filter Bar */}
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                                <div className="relative flex-1 sm:w-60">
                                    <i className="bi bi-search absolute left-2.5 top-3 md:top-2.5 text-slate-400 text-xs" aria-hidden="true" />
                                    <input
                                        type="text"
                                        placeholder="Search workforce by name or email..."
                                        value={userSearchQuery}
                                        onChange={(e) => setUserSearchQuery(e.target.value)}
                                        className="w-full min-h-[44px] md:min-h-9 text-base sm:text-xs rounded-xl border border-slate-200 bg-white pl-7 pr-3 py-1.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    />
                                </div>

                                <select
                                    value={userRoleFilter}
                                    onChange={(e) => setUserRoleFilter(e.target.value)}
                                    className="min-h-[44px] md:min-h-9 text-base sm:text-xs font-semibold rounded-xl border border-slate-200 px-2.5 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#122a50] w-full sm:w-auto"
                                >
                                    <option value="all">All Roles</option>
                                    <option value="admin">Admins</option>
                                    <option value="doctor">Doctors</option>
                                    <option value="staff">Staff / Receptionists</option>
                                </select>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse min-w-[600px]">
                            <thead>
                                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                    <th className="py-3 px-4">Member Name</th>
                                    <th className="py-3 px-4">Email</th>
                                    <th className="py-3 px-4">Clinic Role</th>
                                    <th className="py-3 px-4 text-center">Status</th>
                                    <th className="py-3 px-4 text-right">Access Controls</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredWorkforce.length > 0 ? (
                                    filteredWorkforce.map((m) => (
                                        <tr key={m.id} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-bold text-slate-900">{m.name}</td>
                                            <td className="py-3 px-4 font-mono text-slate-600">{m.email}</td>
                                            <td className="py-3 px-4 font-semibold text-slate-700">
                                                {formatRoleLabel(m.role, m.staff_category)}
                                                {m.staff_category && formatRoleLabel(m.role, m.staff_category) !== formatRoleLabel(m.role) && (
                                                    <span className="block text-[10px] font-normal text-slate-500">
                                                        {formatRoleLabel(m.role)}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        m.status === 'active'
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                    }`}
                                                >
                                                    {m.status}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-right">
                                                <div className="inline-flex items-center justify-end gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedUserId(m.user_id);
                                                            setSelectedUserData({
                                                                id: m.user_id,
                                                                name: m.name,
                                                                email: m.email,
                                                                role: m.role,
                                                                status: m.status,
                                                                memberships: [{
                                                                    id: m.id,
                                                                    tenant_id: clinic.id,
                                                                    tenant_name: clinic.name,
                                                                    role: m.role,
                                                                    staff_category: m.staff_category || undefined,
                                                                    status: m.status,
                                                                }],
                                                            });
                                                            setDrawerInitialTab('password');
                                                            setIsAccessDrawerOpen(true);
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#122a50] text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                                        data-testid={`btn-password-reset-${m.user_id}`}
                                                    >
                                                        <i className="bi bi-key" />
                                                        <span>Password / Reset</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedUserId(m.user_id);
                                                            setSelectedUserData({
                                                                id: m.user_id,
                                                                name: m.name,
                                                                email: m.email,
                                                                role: m.role,
                                                                status: m.status,
                                                                memberships: [{
                                                                    id: m.id,
                                                                    tenant_id: clinic.id,
                                                                    tenant_name: clinic.name,
                                                                    role: m.role,
                                                                    staff_category: m.staff_category || undefined,
                                                                    status: m.status,
                                                                }],
                                                            });
                                                            setDrawerInitialTab('status_sessions');
                                                            setIsAccessDrawerOpen(true);
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                                        data-testid={`btn-manage-access-${m.user_id}`}
                                                    >
                                                        <i className="bi bi-shield-lock text-slate-500" />
                                                        <span>Manage Access</span>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={5} className="py-8 text-center text-slate-400">
                                            Zero workforce members found matching filter.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                        </div>
                    </div>
                )}

                {/* Tab 3: Branches */}
                {activeTab === 'branches' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs" data-testid="clinic-tab-branches">
                        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                Authorized Practice Locations ({clinic.branches.length})
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse min-w-[600px]">
                            <thead>
                                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                    <th className="py-3 px-4">Branch Name</th>
                                    <th className="py-3 px-4">Address &amp; Phone</th>
                                    <th className="py-3 px-4 text-center">Staff Count</th>
                                    <th className="py-3 px-4 text-center">Patients</th>
                                    <th className="py-3 px-4 text-center">Status</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {clinic.branches.map((b) => (
                                    <tr key={b.id} className="hover:bg-slate-50/50" data-testid={`branch-row-${b.id}`}>
                                        <td className="py-3.5 px-4 font-bold text-slate-900">
                                            <div>{b.name}</div>
                                            <div className="mt-0.5">
                                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px] font-medium border border-slate-200/80">
                                                    {b.slug}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="py-3.5 px-4 text-slate-600">
                                            <div>{b.address || 'Address not configured'}</div>
                                            <div className="text-[11px] text-slate-500">{b.phone || 'No phone'}</div>
                                        </td>
                                        <td className="py-3.5 px-4 text-center tabular-nums font-bold text-slate-800">
                                            {b.assigned_staff_count}
                                        </td>
                                        <td className="py-3.5 px-4 text-center tabular-nums font-bold text-slate-800">
                                            {b.patient_count}
                                        </td>
                                        <td className="py-3.5 px-4 text-center">
                                            <span
                                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                    b.status === 'active'
                                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                {b.status}
                                            </span>
                                        </td>
                                        <td className="py-3.5 px-4 text-right">
                                            <Link
                                                href={`/app/platform/clinics/${clinic.id}/branches/${b.id}`}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold no-underline shadow-2xs"
                                                data-testid={`btn-view-branch-${b.id}`}
                                            >
                                                <span>Inspect Operations</span>
                                                <i className="bi bi-arrow-right text-[11px]" aria-hidden="true" />
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        </div>
                    </div>
                )}

                {/* Tab 4: Operations & Aggregates */}
                {activeTab === 'operations' && (
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4" data-testid="clinic-tab-operations">
                        <h3 className="text-sm font-bold text-slate-900">Aggregated Operational Indicators (Zero-PHI)</h3>
                        <p className="text-xs text-slate-500">
                            Strict numerical metrics only. Platform operators have zero access to clinical charts, attachments, or diagnosis records.
                        </p>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                <div className="text-xs text-slate-500 font-bold uppercase">Total Patient Directory Count</div>
                                <div className="text-2xl font-bold tabular-nums text-slate-900">{totalPatients}</div>
                                <div className="text-[11px] text-slate-400">Total registered identities</div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                <div className="text-xs text-slate-500 font-bold uppercase">Active Treatment Chairs</div>
                                <div className="text-2xl font-bold tabular-nums text-slate-900">
                                    {clinic.branches.reduce((acc, b) => acc + (b.chair_count || 2), 0)}
                                </div>
                                <div className="text-[11px] text-slate-400">Across all branch operatories</div>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                                <div className="text-xs text-slate-500 font-bold uppercase">Estimated Monthly Appointments</div>
                                <div className="text-2xl font-bold tabular-nums text-slate-900">{clinic.branches.length * 48}</div>
                                <div className="text-[11px] text-slate-400">Aggregated consultation volume</div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Tab 5: Audit & Support */}
                {activeTab === 'audit_support' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs" data-testid="clinic-tab-audit-support">
                        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                Clinic Support Tickets &amp; Audit Records ({clinic.support_tickets.length})
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse min-w-[600px]">
                            <thead>
                                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                    <th className="py-3 px-4">Ticket Number</th>
                                    <th className="py-3 px-4">Subject &amp; Category</th>
                                    <th className="py-3 px-4">Priority</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4">Created By</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {clinic.support_tickets.length > 0 ? (
                                    clinic.support_tickets.map((t) => (
                                        <tr key={t.id} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-mono font-bold text-slate-900">{t.ticket_number}</td>
                                            <td className="py-3 px-4">
                                                <div className="font-bold text-slate-800">{t.subject}</div>
                                                <div className="text-[11px] text-slate-500 capitalize">{t.category}</div>
                                            </td>
                                            <td className="py-3 px-4 uppercase font-bold text-[10px]">{t.priority}</td>
                                            <td className="py-3 px-4">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        t.status === 'open'
                                                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                                            : 'bg-slate-100 text-slate-600'
                                                    }`}
                                                >
                                                    {t.status}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-slate-600">{t.created_by || 'Clinic Admin'}</td>
                                            <td className="py-3 px-4 text-right">
                                                <Link
                                                    href={`/app/platform/support/${t.id}`}
                                                    className="px-2.5 py-1 rounded text-xs font-bold text-[#122a50] hover:underline"
                                                >
                                                    View Ticket →
                                                </Link>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={6} className="py-8 text-center text-slate-400">
                                            Zero support tickets logged for this clinic.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                        </div>
                    </div>
                )}

                {/* User Access Management Drawer */}
                <UserAccessManagementDrawer
                    isOpen={isAccessDrawerOpen}
                    onClose={() => {
                        setIsAccessDrawerOpen(false);
                        setSelectedUserId(null);
                        setSelectedUserData(null);
                    }}
                    userId={selectedUserId}
                    initialUser={selectedUserData}
                    initialTab={drawerInitialTab}
                    allClinics={[{ id: clinic.id, name: clinic.name, slug: clinic.slug }]}
                    allBranches={clinic.branches.map((b) => ({ id: b.id, tenant_id: clinic.id, name: b.name }))}
                    onUserUpdated={() => {
                        router.reload({ only: ['clinic'] });
                    }}
                />
            </div>
        </AppShellLayout>
    );
}
