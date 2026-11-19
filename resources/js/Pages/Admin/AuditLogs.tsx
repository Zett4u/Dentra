import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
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

const MODULE_TONE_MAP: Record<string, StatusTone> = {
  patients: 'info',
  appointments: 'info',
  queue: 'warning',
  clinical: 'brand',
  follow_up: 'warning',
  billing: 'success',
  email: 'neutral',
  administration: 'brand',
};

const MODULES = [
  { id: 'all', label: 'All Modules' },
  { id: 'patients', label: 'Patient Registry' },
  { id: 'appointments', label: 'Appointments & Calendar' },
  { id: 'queue', label: 'Live Queue & Intake' },
  { id: 'clinical', label: 'Clinical & Index Card' },
  { id: 'follow_up', label: 'Follow-Up Center' },
  { id: 'billing', label: 'Billing & Receipts' },
  { id: 'email', label: 'Email Deliveries' },
  { id: 'administration', label: 'Clinic Governance' },
] as const;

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

  const applyFilters = (overrides?: {
    module?: string;
    actor_id?: number;
    action?: string;
    date_from?: string;
    date_to?: string;
  }) => {
    const mod = overrides?.module !== undefined ? overrides.module : moduleFilter;
    const actor = overrides?.actor_id !== undefined ? overrides.actor_id : actorFilter;
    const act = overrides?.action !== undefined ? overrides.action : actionFilter;
    const from = overrides?.date_from !== undefined ? overrides.date_from : dateFrom;
    const to = overrides?.date_to !== undefined ? overrides.date_to : dateTo;

    router.get(
      '/app/audit-logs',
      {
        module: mod,
        actor_id: actor || undefined,
        action: act || undefined,
        date_from: from || undefined,
        date_to: to || undefined,
      },
      { preserveState: true, preserveScroll: true }
    );
  };

  const resetFilters = () => {
    setModuleFilter('all');
    setActorFilter(0);
    setActionFilter('');
    setDateFrom('');
    setDateTo('');
    applyFilters({
      module: 'all',
      actor_id: 0,
      action: '',
      date_from: '',
      date_to: '',
    });
  };

  const hasActiveFilters = Boolean(
    moduleFilter !== 'all' ||
      actorFilter > 0 ||
      actionFilter.trim() !== '' ||
      dateFrom !== '' ||
      dateTo !== ''
  );

  const columns = useMemo<DataTableColumn<AuditEventRow>[]>(
    () => [
      {
        key: 'occurred_at',
        header: 'Timestamp',
        kind: 'datetime',
        sortValue: (ev) => ev.occurred_at ?? '',
        render: (ev) => (
          <span className="text-xs text-slate-600">
            {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : '—'}
          </span>
        ),
      },
      {
        key: 'module',
        header: 'Module',
        kind: 'status',
        sortValue: (ev) => ev.module,
        render: (ev) => (
          <StatusBadge tone={MODULE_TONE_MAP[ev.module] ?? 'neutral'} size="sm">
            {ev.module}
          </StatusBadge>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        kind: 'text',
        sortValue: (ev) => ev.action,
        render: (ev) => (
          <span
            data-testid={`audit-event-row-${ev.id}`}
            className="font-mono text-xs font-semibold text-slate-900"
          >
            {ev.action}
          </span>
        ),
      },
      {
        key: 'actor_name',
        header: 'Actor',
        kind: 'text',
        sortValue: (ev) => ev.actor_name,
        render: (ev) => <span className="font-medium text-slate-800">{ev.actor_name}</span>,
      },
      {
        key: 'resource',
        header: 'Resource',
        kind: 'text',
        sortValue: (ev) => `${ev.resource_type} ${ev.resource_id ?? ''}`,
        render: (ev) => (
          <span className="font-mono text-xs text-slate-600 whitespace-nowrap">
            {ev.resource_type}
            {ev.resource_id ? ` #${ev.resource_id}` : ''}
          </span>
        ),
      },
      {
        key: 'summary',
        header: 'Summary',
        kind: 'text',
        cellClassName: 'max-w-md',
        render: (ev) => (
          <span className="block max-w-md truncate text-slate-700" title={ev.summary}>
            {ev.summary}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Inspect',
        kind: 'actions',
        render: (ev) => (
          <RowActionsCell>
            <button
              type="button"
              onClick={() => setSelectedEvent(ev)}
              className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
            >
              <i className="bi bi-braces text-xs text-slate-500" aria-hidden="true" />
              <span>JSON Payload</span>
            </button>
          </RowActionsCell>
        ),
      },
    ],
    []
  );

  return (
    <AppShellLayout
      activeSection="audit"
      title="Tamper-Resistant Audit & Activity Logs"
      subtitle={`${tenant.name} • ${branch.name} — ISO 27001 PHI-Scrubbed Clinical & Financial Audit Trail`}
    >
      <Head title="Audit & Activity Logs · DENTRA V2" />

      <div className="space-y-5 min-w-0 max-w-full" data-testid="audit-logs-root">
        <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
          <nav
            aria-label="Clinic Administration Breadcrumb"
            data-testid="admin-breadcrumb"
            className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 text-xs"
          >
            <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
              <Link
                href="/app/admin"
                data-testid="breadcrumb-admin-home"
                className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] hover:underline no-underline shrink-0"
              >
                <i className="bi bi-speedometer2" aria-hidden="true" />
                <span>Admin Dashboard</span>
              </Link>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-bold text-slate-800 truncate">Audit &amp; Activity Logs</span>
            </div>
            <Link
              href="/app/admin"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition no-underline shrink-0"
            >
              <i className="bi bi-arrow-left" aria-hidden="true" />
              <span>Back to Overview</span>
            </Link>
          </nav>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                Tamper-Resistant Audit &amp; Activity Logs
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
                PHI-scrubbed clinical and administrative activity trail for {tenant.name} ({branch.name}).
              </p>
            </div>
            <div className="flex shrink-0 items-center">
              <StatusBadge tone="success" icon="bi-shield-check">
                PHI Scrubbed • Immutable
              </StatusBadge>
            </div>
          </div>
        </header>

        <DataTable<AuditEventRow>
          caption="Append-Only Clinical and Security Audit Stream"
          columns={columns}
          data={events}
          getRowKey={(ev) => ev.id}
          onRowClick={(ev) => setSelectedEvent(ev)}
          density="compact"
          testId="audit-events-table"
          clientPagination={{
            initialPageSize: 25,
            pageSizeOptions: [10, 25, 50, 100],
            itemLabel: 'audit events',
          }}
          toolbar={
            <TableToolbar
              embedded
              testId="audit-logs-toolbar"
              search={{
                value: actionFilter,
                onChange: setActionFilter,
                onSubmit: (val) => applyFilters({ action: val }),
                placeholder: 'Action / keyword (e.g. void, reschedule, odontogram)...',
                label: 'Action / Keyword',
                testId: 'audit-action-filter',
              }}
              filters={[
                {
                  key: 'actor',
                  label: 'Actor / Staff User',
                  value: actorFilter ? String(actorFilter) : '',
                  allLabel: 'All Workforce Users',
                  options: workforceUsers.map((u) => ({
                    value: String(u.id),
                    label: `${u.name} (${formatRoleLabel(u.role)})`,
                  })),
                  onChange: (val) => setActorFilter(val ? Number(val) : 0),
                  testId: 'audit-actor-filter',
                },
              ]}
              dateRange={{
                from: dateFrom,
                to: dateTo,
                onFromChange: setDateFrom,
                onToChange: setDateTo,
                fromLabel: 'From Date',
                toLabel: 'To Date',
                testId: 'audit-date-range',
              }}
              filterBadges={MODULES.map((m) => ({
                key: m.id,
                label: m.label,
                active: moduleFilter === m.id,
                onClick: () => {
                  setModuleFilter(m.id);
                  applyFilters({ module: m.id });
                },
                tone: 'brand' as StatusTone,
                testId: `audit-module-${m.id}`,
              }))}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={resetFilters}
              actions={
                <button
                  type="button"
                  data-testid="audit-apply-filters"
                  onClick={() => applyFilters()}
                  className="inline-flex h-10 sm:h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#122a50] px-4 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-[#1a3a6c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-1"
                >
                  <i className="bi bi-funnel" aria-hidden="true" />
                  <span>Apply Audit Filters</span>
                </button>
              }
              activeFilterSummary={
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">
                    Append-Only Clinical &amp; Security Audit Stream ({events.length.toLocaleString()} events)
                  </span>
                  <StatusBadge tone="success" size="sm" dot>
                    PHI Scrubbed • Immutable
                  </StatusBadge>
                </div>
              }
            />
          }
          emptyState={{
            icon: 'bi-shield-lock',
            title: 'No audit records match the selected filters',
            description:
              'Adjust the module, workforce actor, keyword, or date range to inspect historical audit events.',
            secondaryActionLabel: hasActiveFilters ? 'Clear filters' : undefined,
            onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
          }}
          mobileCard={(ev) => (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono font-bold text-slate-900 truncate">{ev.action}</div>
                  <div className="text-[11px] text-slate-500 font-sans tabular-nums">
                    {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : '—'}
                  </div>
                </div>
                <StatusBadge tone={MODULE_TONE_MAP[ev.module] ?? 'neutral'} size="sm">
                  {ev.module}
                </StatusBadge>
              </div>

              <div className="text-slate-700 font-medium leading-relaxed bg-slate-50 p-2.5 rounded-xl">
                {ev.summary}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-[11px] text-slate-500 font-mono">
                  By: <span className="font-semibold text-slate-800">{ev.actor_name}</span> •{' '}
                  {ev.resource_type}
                  {ev.resource_id ? ` #${ev.resource_id}` : ''}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEvent(ev)}
                  className="inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#122a50] shadow-2xs hover:bg-slate-50"
                >
                  Inspect JSON
                </button>
              </div>
            </div>
          )}
        />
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
