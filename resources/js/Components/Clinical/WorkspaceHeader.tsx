import React from 'react';
import { Link } from '@inertiajs/react';

export interface EncounterPatient {
    id: number;
    name: string;
    first_name: string;
    last_name: string;
    chart_number: string | null;
    date_of_birth: string | null;
    gender: string | null;
    contact_number: string | null;
    emergency_contact: string | null;
    allergies?: string[];
    medical_alerts?: string[];
}

export interface EncounterVisit {
    id: number;
    tenant_id: number;
    branch_id: number;
    status: 'open' | 'completed' | 'interrupted' | 'cancelled';
    visit_type: string;
    started_at: string | null;
    completed_at: string | null;
    chief_complaint: string | null;
    notes: string | null;
}

export interface WorkspaceHeaderProps {
    patient: EncounterPatient;
    visit: EncounterVisit;
    treatingDoctor: { id: number; name: string; email: string };
    scheduledDoctor: { id: number; name: string; email: string };
    queueTicket: {
        id: number;
        queue_code: string;
        ticket_number: number;
        status: string;
        is_walk_in: boolean;
        checkin_time: string | null;
    } | null;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
    patient,
    visit,
    treatingDoctor,
    scheduledDoctor,
    queueTicket,
}) => {
    // Calculate Age if date of birth available
    const calculateAge = (dobString: string | null) => {
        if (!dobString) return null;
        const dob = new Date(dobString);
        const diffMs = Date.now() - dob.getTime();
        const ageDt = new Date(diffMs);
        return Math.abs(ageDt.getUTCFullYear() - 1970);
    };

    const patientAge = calculateAge(patient.date_of_birth);

    return (
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    {/* Left: Back Link & Patient Identity */}
                    <div className="flex items-start sm:items-center gap-3">
                        <Link
                            href="/dcc"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors border border-slate-200"
                        >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                            </svg>
                            <span>DCC</span>
                        </Link>

                        <div>
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                                    {patient.name}
                                </h1>

                                {patient.chart_number && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-slate-100 text-slate-700 border border-slate-200">
                                        #{patient.chart_number}
                                    </span>
                                )}

                                {queueTicket && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                        {queueTicket.queue_code}
                                    </span>
                                )}

                                <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                        visit.status === 'open'
                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                            : visit.status === 'completed'
                                            ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                                    }`}
                                >
                                    {visit.status === 'open' ? 'In Chair / Active' : visit.status}
                                </span>
                            </div>

                            <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                                {patientAge !== null && <span>{patientAge} yrs old</span>}
                                {patient.gender && (
                                    <span>
                                        •{' '}
                                        {patient.gender.charAt(0).toUpperCase() +
                                            patient.gender.slice(1)}
                                    </span>
                                )}
                                {patient.contact_number && <span>• {patient.contact_number}</span>}
                                <span>
                                    • Treating:{' '}
                                    <strong className="text-slate-800 font-medium">
                                        {treatingDoctor.name}
                                    </strong>
                                </span>
                                {treatingDoctor.id !== scheduledDoctor.id && (
                                    <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[11px] border border-amber-200">
                                        (Covering for {scheduledDoctor.name})
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right: Alerts & Session Info */}
                    <div className="flex items-center gap-3 self-end md:self-center">
                        {patient.allergies && patient.allergies.length > 0 && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <span>Allergies: {patient.allergies.join(', ')}</span>
                            </div>
                        )}

                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                            <svg className="w-3.5 h-3.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>Visit #{visit.id}</span>
                        </div>
                    </div>
                </div>
            </div>
        </header>
    );
};
