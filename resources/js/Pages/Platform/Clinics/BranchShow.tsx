import { Head, Link } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { formatRoleLabel } from '@/lib/roleLabels';

interface BranchDetailProps {
    branch: {
        tenant: {
            id: number;
            name: string;
        };
        branch: {
            id: number;
            name: string;
            slug: string;
            status: string;
            address?: string | null;
            phone?: string | null;
            created_at?: string;
        };
        operational_summary: {
            today_appointments: number;
            active_queue_tickets: number;
            pending_followups: number;
            total_assigned_staff: number;
        };
        assigned_staff: Array<{
            user_id: number;
            name: string;
            email: string;
            role: string;
            status: string;
        }>;
    };
}

export default function BranchShow({ branch }: BranchDetailProps) {
    const { tenant, branch: b, operational_summary: ops, assigned_staff: staff } = branch;

    return (
        <AppShellLayout
            activeSection="platform-clinics"
            title={`Branch Operations — ${b.name}`}
            subtitle={`Facility operational health, live queue activity, and workforce assignments for ${tenant.name}`}
        >
            <Head title={`Branch Operations — ${b.name}`} />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-branch-detail-root">
                {/* Back Link & Header */}
                <div className="flex items-center justify-between">
                    <Link
                        href={`/app/platform/clinics/${tenant.id}`}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 no-underline"
                    >
                        <i className="bi bi-arrow-left" aria-hidden="true" />
                        <span>Back to {tenant.name}</span>
                    </Link>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase ${b.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                        {b.status}
                    </span>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-bold text-slate-900">{b.name}</h2>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px] font-medium border border-slate-200/80">
                            {b.slug}
                        </span>
                    </div>
                    <div className="text-xs text-slate-500">
                        {b.address || 'Address unconfigured'} · Phone: <span className="tabular-nums">{b.phone || 'N/A'}</span>
                    </div>
                </div>

                {/* Real Operational Telemetry (Zero PHI) */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="branch-ops-grid">
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-xs font-bold text-slate-500 uppercase">Today&apos;s Appointments</div>
                        <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1" data-testid="stat-branch-appointments">
                            {ops.today_appointments}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">Scheduled for today</div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-xs font-bold text-slate-500 uppercase">Live Queue Tickets</div>
                        <div className="text-2xl font-bold tabular-nums text-teal-700 mt-1" data-testid="stat-branch-queue">
                            {ops.active_queue_tickets}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">Waiting &amp; in-consultation</div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-xs font-bold text-slate-500 uppercase">Pending Follow-Ups</div>
                        <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1">
                            {ops.pending_followups}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">Awaiting patient contact</div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                        <div className="text-xs font-bold text-slate-500 uppercase">Assigned Workforce</div>
                        <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1">
                            {ops.total_assigned_staff}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">Staff &amp; Doctors on site</div>
                    </div>
                </div>

                {/* Assigned Workforce Table */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="p-4 border-b border-slate-200 bg-slate-50">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Branch Assigned Workforce Roster ({staff.length})
                        </span>
                    </div>
                    <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse min-w-[500px]" data-testid="branch-staff-table">
                        <thead>
                            <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                <th className="py-3 px-4">Name</th>
                                <th className="py-3 px-4">Email</th>
                                <th className="py-3 px-4">Role</th>
                                <th className="py-3 px-4 text-center">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {staff && staff.length > 0 ? (
                                staff.map((s) => (
                                    <tr key={s.user_id} className="hover:bg-slate-50/50">
                                        <td className="py-3 px-4 font-bold text-slate-900">{s.name}</td>
                                        <td className="py-3 px-4 font-mono text-slate-600">{s.email}</td>
                                        <td className="py-3 px-4 font-semibold text-slate-700">{formatRoleLabel(s.role)}</td>
                                        <td className="py-3 px-4 text-center">
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${s.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                                {s.status}
                                            </span>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={4} className="py-8 text-center text-slate-400">Zero workforce assigned to this branch.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                    </div>
                </div>
            </div>
        </AppShellLayout>
    );
}

