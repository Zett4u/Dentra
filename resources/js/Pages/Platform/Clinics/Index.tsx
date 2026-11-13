import { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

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
    const [actionMsg, setActionMsg] = useState<string | null>(null);

    const filtered = clinics.filter(
        (c) =>
            c.name.toLowerCase().includes(search.toLowerCase()) ||
            c.slug.toLowerCase().includes(search.toLowerCase())
    );

    const handleToggleClinicStatus = async (clinicId: number, currentStatus: string) => {
        const nextStatus = currentStatus === 'active' ? 'suspended' : 'active';
        if (!confirm(`Are you sure you want to change this clinic's status to '${nextStatus}'?`)) return;

        try {
            await axios.patch(`/app/platform/clinics/${clinicId}/status`, { status: nextStatus });
            setActionMsg(`Clinic status set to ${nextStatus}.`);
            router.reload({ only: ['clinics'] });
        } catch (err: any) {
            alert('Failed to update clinic status.');
        }
    };

    return (
        <AppShellLayout
            activeSection="platform-clinics"
            title="Clinics &amp; Branches Directory"
            subtitle="Central administrative registry of dental clinic organizations, subscriptions, and branch locations"
        >
            <Head title="Platform Clinics Directory" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-clinics-root">
                {actionMsg && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center justify-between">
                        <span>{actionMsg}</span>
                        <button type="button" onClick={() => setActionMsg(null)} className="text-emerald-900">×</button>
                    </div>
                )}

                <div className="flex items-center justify-between gap-4">
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search clinics by name or slug..."
                        className="text-xs p-2.5 rounded-xl border border-slate-300 w-80 bg-white"
                        data-testid="input-search-clinics"
                    />
                    <div className="text-xs text-slate-500 font-bold">
                        Total Clinics: <span className="font-mono text-slate-900">{clinics.length}</span>
                    </div>
                </div>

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
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                            {clinic.status}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 text-center">
                                        <div>
                                            <div className="text-[10px] font-bold text-slate-400 uppercase">Branches</div>
                                            <div className="text-base font-bold font-mono text-slate-800">{clinic.branch_count}</div>
                                        </div>
                                        <div>
                                            <div className="text-[10px] font-bold text-slate-400 uppercase">Doctors</div>
                                            <div className="text-base font-bold font-mono text-slate-800">{clinic.workforce_summary.doctors}</div>
                                        </div>
                                        <div>
                                            <div className="text-[10px] font-bold text-slate-400 uppercase">Patients</div>
                                            <div className="text-base font-bold font-mono text-slate-800">{clinic.patient_count}</div>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between text-xs text-slate-500">
                                        <span>Plan: <strong className="font-mono text-slate-800">{clinic.subscription.plan_code}</strong></span>
                                        <span className="capitalize">{clinic.subscription.status}</span>
                                    </div>

                                    <div className="flex items-center justify-between pt-2">
                                        <button
                                            type="button"
                                            onClick={() => handleToggleClinicStatus(clinic.id, clinic.status)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                                                isActive ? 'border-rose-200 text-rose-700 hover:bg-rose-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                            }`}
                                        >
                                            {isActive ? 'Suspend Clinic' : 'Activate Clinic'}
                                        </button>
                                        <Link
                                            href={`/app/platform/clinics/${clinic.id}`}
                                            className="px-3.5 py-1.5 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition no-underline"
                                            data-testid={`btn-view-clinic-${clinic.id}`}
                                        >
                                            View Details →
                                        </Link>
                                    </div>
                                </div>
                            );
                        })
                    ) : (
                        <div className="col-span-3 py-12 text-center text-slate-400">Zero clinics matching search criteria.</div>
                    )}
                </div>
            </div>
        </AppShellLayout>
    );
}

