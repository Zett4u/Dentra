import { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmModal } from '@/Components/ui/Modal';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { extractAxiosError } from '@/lib/httpErrors';

interface ClinicRow {
    id: number;
    name: string;
    slug: string;
    status: string;
    currency: string;
    timezone: string;
    branding_logo?: string | null;
    subscription: {
        plan_code: string;
        status: string;
        expires_at?: string | null;
    };
    branch_count: number;
    active_branch_count: number;
    workforce_summary: {
        administrators: number;
        doctors: number;
        receptionists: number;
        total_active: number;
    };
    patient_count: number;
    created_at?: string;
}

interface Props {
    clinics: ClinicRow[];
}

export default function ClinicsIndex({ clinics }: Props) {
    const [search, setSearch] = useState('');
    const [planFilter, setPlanFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [pendingToggleClinic, setPendingToggleClinic] = useState<{
        id: number;
        name: string;
        currentStatus: string;
    } | null>(null);
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

    const filtered = clinics.filter((c) => {
        const matchesSearch =
            c.name.toLowerCase().includes(search.toLowerCase()) ||
            c.slug.toLowerCase().includes(search.toLowerCase());
        const matchesPlan = planFilter === 'all' || c.subscription.plan_code === planFilter;
        const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
        return matchesSearch && matchesPlan && matchesStatus;
    });

    const handleConfirmToggleClinicStatus = async () => {
        if (!pendingToggleClinic) return;
        const nextStatus = pendingToggleClinic.currentStatus === 'active' ? 'suspended' : 'active';
        setIsUpdatingStatus(true);
        setActionError(null);

        try {
            await axios.patch(`/app/platform/clinics/${pendingToggleClinic.id}/status`, { status: nextStatus });
            setActionMsg(`Clinic status set to ${nextStatus}.`);
            setPendingToggleClinic(null);
            router.reload({ only: ['clinics'] });
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update clinic status.'));
            setPendingToggleClinic(null);
        } finally {
            setIsUpdatingStatus(false);
        }
    };

    const pendingNextStatus = pendingToggleClinic?.currentStatus === 'active' ? 'suspended' : 'active';

    return (
        <AppShellLayout
            activeSection="platform-clinics"
            title="Clinics &amp; Branches Directory"
            subtitle="Central administrative registry of dental clinic organizations, subscriptions, and branch locations"
        >
            <Head title="Platform Clinics Directory" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-clinics-root">
                {actionError && (
                    <AlertBanner
                        tone="danger"
                        title="Status update failed"
                        role="alert"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionError(null)}
                                aria-label="Dismiss error"
                                className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionError}
                    </AlertBanner>
                )}

                {actionMsg && (
                    <AlertBanner
                        tone="success"
                        title="Clinic status updated"
                        role="status"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionMsg(null)}
                                aria-label="Dismiss notice"
                                className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionMsg}
                    </AlertBanner>
                )}

                {/* Filter and Search Bar */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col md:flex-row items-center justify-between gap-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full md:w-auto md:flex md:flex-wrap md:items-center">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search clinics by name or slug..."
                            aria-label="Search clinics by name or slug"
                            className="min-h-[44px] md:min-h-9 text-base sm:text-xs p-2.5 rounded-xl border border-slate-300 w-full sm:w-72 bg-white text-slate-900"
                            data-testid="input-search-clinics"
                        />

                        <select
                            value={planFilter}
                            onChange={(e) => setPlanFilter(e.target.value)}
                            className="min-h-[44px] md:min-h-9 text-base sm:text-xs p-2.5 rounded-xl border border-slate-300 bg-white"
                            data-testid="select-filter-plan"
                        >
                            <option value="all">All Plans</option>
                            <option value="clinic-enterprise">Enterprise</option>
                            <option value="clinic-pro">Pro</option>
                            <option value="clinic-starter">Starter</option>
                            <option value="trial">Trial</option>
                        </select>

                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="min-h-[44px] md:min-h-9 text-base sm:text-xs p-2.5 rounded-xl border border-slate-300 bg-white"
                            data-testid="select-filter-status"
                        >
                            <option value="all">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="suspended">Suspended</option>
                        </select>
                    </div>

                    <div className="text-xs text-slate-500 font-bold">
                        Showing <span className="font-mono text-slate-900">{filtered.length}</span> of <span className="font-mono text-slate-900">{clinics.length}</span> Clinics
                    </div>
                </div>

                {/* Clinics Directory Grid Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="clinics-cards-grid">
                    {filtered && filtered.length > 0 ? (
                        filtered.map((clinic) => {
                            const isActive = clinic.status === 'active';
                            return (
                                <div
                                    key={clinic.id}
                                    className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4 hover:border-slate-300 transition"
                                    data-testid={`clinic-card-${clinic.id}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 rounded-xl bg-[#122a50] text-[#c5a059] flex items-center justify-center font-bold text-sm">
                                                {clinic.name.substring(0, 2).toUpperCase()}
                                            </div>
                                            <div>
                                                <h3 className="text-sm font-bold text-slate-900">{clinic.name}</h3>
                                                <div className="text-[11px] font-mono text-slate-500">{clinic.slug}</div>
                                            </div>
                                        </div>

                                        <span
                                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                isActive
                                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                            }`}
                                        >
                                            {clinic.status}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100">
                                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                            <div className="text-[10px] text-slate-500 font-bold uppercase">Plan Tier</div>
                                            <div className="font-mono font-bold text-slate-800 capitalize mt-0.5">
                                                {clinic.subscription.plan_code}
                                            </div>
                                        </div>
                                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                            <div className="text-[10px] text-slate-500 font-bold uppercase">Facilities</div>
                                            <div className="font-mono font-bold text-slate-800 mt-0.5">
                                                {clinic.active_branch_count} / {clinic.branch_count} Branches
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                                        <span>Workforce: <strong>{clinic.workforce_summary.total_active}</strong> staff</span>
                                        <span>Patients: <strong>{clinic.patient_count}</strong></span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPendingToggleClinic({
                                                    id: clinic.id,
                                                    name: clinic.name,
                                                    currentStatus: clinic.status,
                                                })
                                            }
                                            className={`inline-flex items-center justify-center min-h-[44px] md:min-h-8 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                                                isActive
                                                    ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                                                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                                            }`}
                                            data-testid={`btn-toggle-clinic-${clinic.id}`}
                                        >
                                            {isActive ? 'Suspend' : 'Activate'}
                                        </button>

                                        <Link
                                            href={`/app/platform/clinics/${clinic.id}`}
                                            className="inline-flex items-center justify-center min-h-[44px] md:min-h-8 px-3.5 py-1.5 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition no-underline shadow-2xs text-center"
                                            data-testid={`btn-view-clinic-${clinic.id}`}
                                        >
                                            View Clinic →
                                        </Link>
                                    </div>
                                </div>
                            );
                        })
                    ) : (
                        <div className="col-span-full bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-600">
                            Zero clinics match the selected search or filter criteria.
                        </div>
                    )}
                </div>
            </div>

            <ConfirmModal
                isOpen={Boolean(pendingToggleClinic)}
                onClose={() => {
                    if (!isUpdatingStatus) setPendingToggleClinic(null);
                }}
                onConfirm={handleConfirmToggleClinicStatus}
                title={pendingNextStatus === 'suspended' ? 'Suspend Clinic Organization' : 'Activate Clinic Organization'}
                message={
                    pendingToggleClinic ? (
                        <span>
                            Are you sure you want to change <strong>{pendingToggleClinic.name}</strong>&apos;s status to{' '}
                            <span className="font-mono font-bold">{pendingNextStatus}</span>?
                        </span>
                    ) : null
                }
                confirmLabel={pendingNextStatus === 'suspended' ? 'Suspend Clinic' : 'Activate Clinic'}
                variant={pendingNextStatus === 'suspended' ? 'danger' : 'teal'}
                isLoading={isUpdatingStatus}
                testId="confirm-modal-toggle-clinic"
                confirmTestId="btn-confirm-toggle-clinic"
                cancelTestId="btn-cancel-toggle-clinic"
            />
        </AppShellLayout>
    );
}
