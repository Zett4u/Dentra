import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

interface AuditEventRow {
  id: string;
  source: string;
  module: string;
  action: string;
  actor_id: number | null;
  actor_name: string;
  resource_type: string;
  resource_id: string | null;
  patient_id: number | null;
  summary: string;
  context: Record<string, any>;
  occurred_at: string | null;
}

interface Props {
  tenant: { id: number; name: string; slug: string };
  branch: { id: number; name: string };
  events: AuditEventRow[];
  workforceUsers: { id: number; name: string; role: string }[];
  filters: {
    module: string;
    actor_id: number;
    action: string;
    date_from: string;
    date_to: string;
  };
}

export default function AuditLogs({
  tenant,
  branch,
  events,
  workforceUsers,
  filters: initialFilters,
}: Props) {
  const [moduleFilter, setModuleFilter] = useState(initialFilters.module || 'all');
  const [actorFilter, setActorFilter] = useState(initialFilters.actor_id || 0);
  const [actionFilter, setActionFilter] = useState(initialFilters.action || '');
  const [dateFrom, setDateFrom] = useState(initialFilters.date_from || '');
  const [dateTo, setDateTo] = useState(initialFilters.date_to || '');
  const [selectedEvent, setSelectedEvent] = useState<AuditEventRow | null>(null);

  const applyFilters = (nextModule?: string) => {
    const mod = nextModule !== undefined ? nextModule : moduleFilter;
    router.get(
      '/app/audit-logs',
      {
        module: mod,
        actor_id: actorFilter || undefined,
        action: actionFilter || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      },
      { preserveState: true, preserveScroll: true }
    );
  };

  const modules = [
    { id: 'all', label: 'All Modules' },
    { id: 'patients', label: 'Patient Registry' },
    { id: 'appointments', label: 'Appointments & Calendar' },
    { id: 'queue', label: 'Live Queue & Intake' },
    { id: 'clinical', label: 'Clinical & Index Card' },
    { id: 'follow_up', label: 'Follow-Up Center' },
    { id: 'billing', label: 'Billing & Receipts' },
    { id: 'email', label: 'Email Deliveries' },
    { id: 'administration', label: 'Clinic Governance' },
  ];

  return (
    <AppShellLayout
      activeSection="audit"
      title="Tamper-Resistant Audit & Activity Logs"
      subtitle={`${tenant.name} • ${branch.name} — ISO 27001 PHI-Scrubbed Clinical & Financial Audit Trail`}
    >
      <Head title="Audit & Activity Logs · DENTRA V2" />

      <div className="space-y-6" data-testid="audit-logs-root">
        {/* Module Filter Pills */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {modules.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`audit-module-${m.id}`}
                onClick={() => {
                  setModuleFilter(m.id);
                  applyFilters(m.id);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                  moduleFilter === m.id
                    ? 'bg-[#122a50] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Actor / Staff User
              </label>
              <select
                data-testid="audit-actor-filter"
                value={actorFilter}
                onChange={(e) => setActorFilter(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              >
                <option value={0}>All Workforce Users</option>
                {workforceUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Action / Keyword
              </label>
              <input
                type="text"
                data-testid="audit-action-filter"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                placeholder="e.g. void, reschedule, odontogram..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                From Date
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                To Date
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                data-testid="audit-apply-filters"
                onClick={() => applyFilters()}
                className="w-full px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
              >
                Apply Audit Filters
              </button>
            </div>
          </div>
        </div>

        {/* Audit Events Table */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Append-Only Clinical &amp; Security Audit Stream ({events.length} events)
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
              PHI Scrubbed • Immutable
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Resource</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      No audit records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  events.map((ev) => (
                    <tr
                      key={ev.id}
                      data-testid={`audit-event-row-${ev.id}`}
                      className="hover:bg-slate-50/80 transition"
                    >
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                          {ev.module}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">
                        {ev.action}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800">
                        {ev.actor_name}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        {ev.resource_type}
                        {ev.resource_id ? ` #${ev.resource_id}` : ''}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-md truncate" title={ev.summary}>
                        {ev.summary}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedEvent(ev)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px]"
                        >
                          JSON Payload
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Inspect Audit Context Modal */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="audit-event-modal"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 font-mono">
                  {selectedEvent.action}
                </h3>
                <p className="text-xs text-slate-500">
                  Actor: {selectedEvent.actor_name} • {selectedEvent.occurred_at}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>
            <div className="text-xs text-slate-700 font-medium">{selectedEvent.summary}</div>
            <pre className="bg-slate-900 text-emerald-400 p-4 rounded-xl text-[11px] font-mono overflow-x-auto max-h-72">
              {JSON.stringify(selectedEvent.context, null, 2)}
            </pre>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShellLayout>
  );
}

