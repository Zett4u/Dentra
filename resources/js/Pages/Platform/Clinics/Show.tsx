import { Head, Link } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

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
    return (
        <AppShellLayout
            activeSection="platform-clinics"
            title={`Clinic — ${clinic.name}`}
            subtitle={`Platform profile, multi-branch network, and workforce roster for ${clinic.name}`}
        >
            <Head title={`Clinic Details — ${clinic.name}`} />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-clinic-detail-root">
                {/* Header Back & Overview Card */}
                <div className="flex items-center justify-between">
                    <Link
                        href="/app/platform/clinics"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 no-underline"
                    >
                        <i className="bi bi-arrow-left" />
                        <span>← Back to All Clinics</span>
                    </Link>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase ${clinic.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                        {clinic.status}
                    </span>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-xl font-bold text-slate-900">{clinic.name}</h2>
                            <p className="text-xs text-slate-500 font-mono mt-0.5">
                                Slug: {clinic.slug} · Central Org ID: {clinic.xoftware_org_id || 'unpaired'} · Timezone: {clinic.timezone}
                            </p>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                            <div className="text-slate-500 font-bold uppercase text-[10px]">Subscription Plan</div>
                            <div className="text-sm font-bold font-mono text-slate-900 capitalize">{clinic.subscription.plan_code} ({clinic.subscription.status})</div>
                        </div>
                    </div>
                </div>

                {/* Branches Section */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Operating Branches ({clinic.branches.length})
                        </span>
                        <span className="text-[11px] text-slate-500">Authorized clinic practice facilities</span>
                    </div>
                    <table className="w-full text-left text-xs border-collapse" data-testid="clinic-branches-table">
                        <thead>
                            <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                <th className="py-3 px-4">Branch Name</th>
                                <th className="py-3 px-4">Address &amp; Contact</th>
                                <th className="py-3 px-4 text-center">Assigned Staff</th>
                                <th className="py-3 px-4 text-center">Registered Patients</th>
                                <th className="py-3 px-4 text-center">Status</th>
                                <th className="py-3 px-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {clinic.branches.map((b) => (
                                <tr key={b.id} className="hover:bg-slate-50/50" data-testid={`branch-row-${b.id}`}>
                                    <td className="py-3.5 px-4 font-bold text-slate-900">
                                        <div>{b.name}</div>
                                        <div className="text-[11px] font-mono text-slate-500 font-normal">{b.slug}</div>
                                    </td>
                                    <td className="py-3.5 px-4 text-slate-600">
                                        <div>{b.address || 'Address not configured'}</div>
                                        <div className="text-[11px] text-slate-500">{b.phone || 'No phone'}</div>
                                    </td>
                                    <td className="py-3.5 px-4 text-center font-mono font-bold text-slate-800">{b.assigned_staff_count}</td>
                                    <td className="py-3.5 px-4 text-center font-mono font-bold text-slate-800">{b.patient_count}</td>
                                    <td className="py-3.5 px-4 text-center">
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${b.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                            {b.status}
                                        </span>
                                    </td>
                                    <td className="py-3.5 px-4 text-right">
                                        <Link
                                            href={`/app/platform/clinics/${clinic.id}/branches/${b.id}`}
                                            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold no-underline"
                                            data-testid={`btn-view-branch-${b.id}`}
                                        >
                                            Inspect Operations →
                                        </Link>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Workforce Section */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="p-4 border-b border-slate-200 bg-slate-50">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Clinic Workforce Roster ({clinic.workforce.length})
                        </span>
                    </div>
                    <table className="w-full text-left text-xs border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                <th className="py-3 px-4">Member Name</th>
                                <th className="py-3 px-4">Email</th>
                                <th className="py-3 px-4">Clinic Role</th>
                                <th className="py-3 px-4 text-center">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {clinic.workforce.map((m) => (
                                <tr key={m.id} className="hover:bg-slate-50/50">
                                    <td className="py-3 px-4 font-bold text-slate-900">{m.name}</td>
                                    <td className="py-3 px-4 font-mono text-slate-600">{m.email}</td>
                                    <td className="py-3 px-4 capitalize font-semibold text-slate-700">{m.role.replace('_', ' ')}</td>
                                    <td className="py-3 px-4 text-center">
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${m.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                            {m.status}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </AppShellLayout>
    );
}

