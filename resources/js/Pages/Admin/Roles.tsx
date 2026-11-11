import { Head } from '@inertiajs/react';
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
            title="Roles & Permissions Matrix"
        >
            <Head title="Roles & Permissions · Clinic Administration" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Authoritative Clinic Roles, Clinical Standing & Permission Matrix"
                subtitle="Clinical encounter signing, odontogram writes, and prescribing require verified PRC standing and are never granted automatically to non-clinical administrators."
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="roles"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    isReadOnly={isReadOnly}
                />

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

