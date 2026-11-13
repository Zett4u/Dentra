import { Head, Link } from '@inertiajs/react';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';

export default function AdminRoles({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    seatGovernance = null,
}: AdminBaseProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-roles"
            title="Roles & Permissions"
        >
            <Head title="Roles & Permissions · Clinic Admin · DENTRA" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Roles, Clinical Standing &amp; Permission Governance"
                subtitle="Canonical Laravel tenant roles, delegated capabilities, and hard server-enforced boundaries between administration and clinical authority."
                actions={
                    <Link
                        href="/app/admin/staff"
                        data-testid="btn-configure-member-roles"
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition no-underline"
                    >
                        <i className="bi bi-people-fill" aria-hidden="true" />
                        <span>Assign Roles &amp; Capabilities</span>
                    </Link>
                }
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="roles"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    isReadOnly={isReadOnly}
                />

                <div
                    data-testid="rbac-guardrails-banner"
                    className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
                >
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="font-bold text-slate-900">Clinical Chart Isolation</div>
                        <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                            Clinic Owners, Admins, Branch Managers, Receptionists, and Billing personnel cannot edit SOAP notes, prescribe, or write clinical odontogram findings without verified PRC Dentist standing.
                        </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="font-bold text-slate-900">Non-Delegable Governance Boundaries</div>
                        <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                            Server policy blocks self-escalation, receptionists voiding finalized invoices without authorization, branch managers modifying other branches, or granting Central Platform Super Admin access.
                        </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="font-bold text-slate-900">Platform Operator Clinical Separation</div>
                        <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                            Central Platform Operators remain strictly isolated from clinic patient records, billing ledgers, audit logs, and clinic admin pages.
                        </p>
                    </div>
                </div>

                {seatGovernance && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs" data-testid="roles-permissions-matrix">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[10px]">
                                        <th className="py-3 px-4">Operational / Clinical Capability</th>
                                        <th className="py-3 px-3">Clinic Owner</th>
                                        <th className="py-3 px-3">Clinic Admin</th>
                                        <th className="py-3 px-3">Branch Manager</th>
                                        <th className="py-3 px-3 text-emerald-800">Doctor (Verified)</th>
                                        <th className="py-3 px-3 text-amber-800">Doctor (Unverified)</th>
                                        <th className="py-3 px-3">Receptionist</th>
                                        <th className="py-3 px-3">Dental Assistant</th>
                                        <th className="py-3 px-3">Admin Staff</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {seatGovernance.role_permission_matrix.map((row) => (
                                        <tr key={row.category} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-bold text-slate-900">{row.category}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.org_owner}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.admin}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.branch_admin}</td>
                                            <td className="py-3 px-3 font-semibold text-emerald-800">{row.doctor_verified}</td>
                                            <td className="py-3 px-3 text-amber-800">{row.doctor_unverified}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.receptionist}</td>
                                            <td className="py-3 px-3 text-slate-600">{row.dental_assistant}</td>
                                            <td className="py-3 px-3 text-slate-700">{row.administrative_staff}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </AppShellLayout>
    );
}

