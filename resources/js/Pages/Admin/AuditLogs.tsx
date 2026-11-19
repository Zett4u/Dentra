import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Modal } from '@/Components/ui/Modal';
import { formatRoleLabel } from '@/lib/roleLabels';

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
                className={`px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-8 rounded-xl text-xs font-bold transition ${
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
                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-xl border border-slate-300 text-base sm:text-xs"
              >
                <option value={0}>All Workforce Users</option>
                {workforceUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({formatRoleLabel(u.role)})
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
                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-xl border border-slate-300 text-base sm:text-xs"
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
                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-xl border border-slate-300 text-base sm:text-xs"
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
                className="w-full px-3 py-2 min-h-[44px] md:min-h-9 rounded-xl border border-slate-300 text-base sm:text-xs"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                data-testid="audit-apply-filters"
                onClick={() => applyFilters()}
                className="w-full px-4 py-2 min-h-[44px] md:min-h-9 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
              >
                Apply Audit Filters
              </button>
            </div>
          </div>
        </div>

        {/* Audit Events Table */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Append-Only Clinical &amp; Security Audit Stream ({events.length} events)
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
              PHI Scrubbed • Immutable
            </span>
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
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
                          className="px-2.5 py-1 min-h-[32px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px]"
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

          {/* Mobile Stacked Cards View (< 768px) */}
          <div className="md:hidden divide-y divide-slate-100" data-testid="audit-mobile-cards-list">
            {events.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                No audit records match the selected filters.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-slate-900">{ev.action}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : '—'}
                      </div>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                      {ev.module}
                    </span>
                  </div>

                  <div className="text-slate-600 font-medium leading-relaxed bg-slate-50 p-2.5 rounded-xl">
                    {ev.summary}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="text-[11px] text-slate-500 font-mono">
                      By: <span className="font-bold text-slate-800">{ev.actor_name}</span> • {ev.resource_type}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      className="inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs"
                    >
                      Inspect JSON
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Inspect Audit Context Modal */}
      <Modal
        isOpen={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent ? <span className="font-mono text-sm">{selectedEvent.action}</span> : undefined}
        subtitle={
          selectedEvent
            ? `Actor: ${selectedEvent.actor_name} • ${selectedEvent.occurred_at ?? '—'}`
            : undefined
        }
        ariaLabel="Audit Event Details"
        size="lg"
        testId="audit-event-modal"
        bodyClassName="space-y-4"
        primaryAction={{
          label: 'Close',
          onClick: () => setSelectedEvent(null),
          variant: 'primary',
        }}
      >
        {selectedEvent && (
          <>
            <div className="text-xs text-slate-700 font-medium">{selectedEvent.summary}</div>
            <pre className="bg-slate-900 text-emerald-400 p-4 rounded-xl text-[11px] font-mono overflow-x-auto max-h-72">
              {JSON.stringify(selectedEvent.context, null, 2)}
            </pre>
          </>
        )}
      </Modal>
    </AppShellLayout>
  );
}

