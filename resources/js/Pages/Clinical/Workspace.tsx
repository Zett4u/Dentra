import { useState } from 'react';
import { Head } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { WorkspaceHeader, EncounterPatient, EncounterVisit } from '@/Components/Clinical/WorkspaceHeader';
import { SoapNotesEditor, ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';

interface EncounterPayload {
    visit: EncounterVisit;
    patient: EncounterPatient;
    treating_doctor: { id: number; name: string; email: string };
    scheduled_doctor: { id: number; name: string; email: string };
    queue_ticket: {
        id: number;
        queue_code: string;
        ticket_number: number;
        status: string;
        is_walk_in: boolean;
        checkin_time: string | null;
    } | null;
    appointment: {
        id: number;
        scheduled_start_at: string | null;
        scheduled_end_at: string | null;
        service_name: string;
    } | null;
    clinical_note: ClinicalNoteData;
}

interface WorkspaceProps {
    encounter: EncounterPayload;
}

export default function Workspace({ encounter }: WorkspaceProps) {
    const { visit, patient, treating_doctor, scheduled_doctor, queue_ticket, appointment, clinical_note } = encounter;
    const [activeTab, setActiveTab] = useState<'clinical' | 'overview' | 'timeline' | 'billing'>('clinical');

    return (
        <AppShellLayout activeSection="dcc">
            <Head title={`Clinical Workspace - ${patient.name}`} />

            <div className="min-h-screen bg-slate-50 flex flex-col">
                {/* 1. Master Workspace Patient Header */}
                <WorkspaceHeader
                    patient={patient}
                    visit={visit}
                    treatingDoctor={treating_doctor}
                    scheduledDoctor={scheduled_doctor}
                    queueTicket={queue_ticket}
                />

                {/* 2. Workspace Navigation Tabs (Mirrors Legacy V1 Tabs) */}
                <div className="bg-white border-b border-slate-200">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                        <nav className="flex space-x-6 overflow-x-auto" aria-label="Tabs">
                            <button
                                type="button"
                                onClick={() => setActiveTab('clinical')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'clinical'
                                        ? 'border-blue-600 text-blue-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                                </svg>
                                <span>Clinical Workspace</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab('overview')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'overview'
                                        ? 'border-blue-600 text-blue-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                                <span>Overview</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab('timeline')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'timeline'
                                        ? 'border-blue-600 text-blue-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                                </svg>
                                <span>Timeline & History</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab('billing')}
                                className={`py-3 px-1 border-b-2 font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                                    activeTab === 'billing'
                                        ? 'border-blue-600 text-blue-700'
                                        : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                                </svg>
                                <span>Invoices & Billing</span>
                            </button>
                        </nav>
                    </div>
                </div>

                {/* 3. Main Body */}
                <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full flex-1">
                    {/* TAB 1: Clinical Workspace */}
                    {activeTab === 'clinical' && (
                        <div className="space-y-6">
                            {/* Summary Metrics Strip (Legacy V1 Parity) */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Session Status
                                    </div>
                                    <div className="mt-1 text-base font-bold text-slate-900 capitalize">
                                        {visit.status === 'open' ? 'Active In Chair' : visit.status}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400">
                                        Type: {visit.visit_type}
                                    </div>
                                </div>

                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Attending Dentist
                                    </div>
                                    <div className="mt-1 text-base font-bold text-slate-900 truncate">
                                        {treating_doctor.name}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                                        {treating_doctor.email}
                                    </div>
                                </div>

                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Intake Context
                                    </div>
                                    <div className="mt-1 text-base font-bold text-slate-900">
                                        {queue_ticket ? queue_ticket.queue_code : 'Scheduled Direct'}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400">
                                        {appointment ? appointment.service_name : 'Walk-in encounter'}
                                    </div>
                                </div>

                                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                                    <div className="text-slate-500 text-[11px] font-semibold uppercase tracking-wider">
                                        Clinical Note
                                    </div>
                                    <div className="mt-1 text-base font-bold text-emerald-700">
                                        {clinical_note.is_locked ? 'Finalized' : 'Draft / Editing'}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-400">
                                        v{clinical_note.version} · {clinical_note.amendments.length} amendments
                                    </div>
                                </div>
                            </div>

                            {/* SOAP Notes Component */}
                            <SoapNotesEditor
                                visitId={visit.id}
                                initialNote={clinical_note}
                            />

                            {/* Odontogram & Treatment Ledger Placeholder (Scheduled for Sprint S1-10) */}
                            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
                                <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900">
                                            Interactive Odontogram & Treatment Ledger
                                        </h3>
                                        <p className="text-xs text-slate-500">
                                            FDI 32-tooth permanent / deciduous charting and Google Sheets-style treatment ledger
                                        </p>
                                    </div>
                                    <span className="px-2.5 py-1 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                                        Roadmap Phase 4 (S1-10)
                                    </span>
                                </div>
                                <div className="py-8 text-center text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200 text-xs">
                                    Odontogram interactive tooth visualizer and tabular procedure ledger will be activated in Milestone S1-10.1.
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 2: Overview */}
                    {activeTab === 'overview' && (
                        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                Patient Demographic & Contact Details
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <div>
                                    <span className="font-semibold text-slate-500 block">Full Name:</span>
                                    <span className="text-slate-900 font-medium">{patient.name}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Chart Number:</span>
                                    <span className="text-slate-900 font-mono">#{patient.chart_number || 'N/A'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Date of Birth:</span>
                                    <span className="text-slate-900">{patient.date_of_birth || 'Not recorded'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Gender:</span>
                                    <span className="text-slate-900 capitalize">{patient.gender || 'Not specified'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Contact Phone:</span>
                                    <span className="text-slate-900 font-mono">{patient.contact_number || 'None'}</span>
                                </div>
                                <div>
                                    <span className="font-semibold text-slate-500 block">Emergency Contact:</span>
                                    <span className="text-slate-900">{patient.emergency_contact || 'None'}</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: Timeline & History */}
                    {activeTab === 'timeline' && (
                        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                Encounter Session Timeline
                            </h3>
                            <div className="text-xs text-slate-600 space-y-2">
                                <p>• Encounter initialized at: <strong>{visit.started_at ? new Date(visit.started_at).toLocaleString() : 'N/A'}</strong></p>
                                <p>• Chief Complaint: <em>{visit.chief_complaint || 'None recorded at check-in'}</em></p>
                                <p>• Primary Attending Doctor: <strong>{treating_doctor.name}</strong></p>
                            </div>
                        </div>
                    )}

                    {/* TAB 4: Invoices & Billing */}
                    {activeTab === 'billing' && (
                        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs text-center py-12">
                            <svg className="w-8 h-8 text-slate-400 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                            </svg>
                            <h3 className="text-sm font-bold text-slate-900">Financial Ledger & Billing</h3>
                            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                                Invoice line items, POS payments and package installments are scheduled for Roadmap Phase 5 (Sprint S1-11).
                            </p>
                        </div>
                    )}
                </main>
            </div>
        </AppShellLayout>
    );
}
