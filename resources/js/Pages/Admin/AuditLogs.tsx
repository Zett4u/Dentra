import { useEffect, useMemo, useRef, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer, MobileRecordCard } from '@/Components/framework';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { formatRoleLabel } from '@/lib/roleLabels';
import { formatClinicDateTime } from '@/lib/clinicTimezone';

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
  { id: 'all', label: 'All' },
  { id: 'patients', label: 'Patient Registry' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'queue', label: 'Queue' },
  { id: 'clinical', label: 'Workspace' },
  { id: 'follow_up', label: 'Follow-Up Center' },
  { id: 'billing', label: 'Billing' },
  { id: 'email', label: 'Email Deliveries' },
  { id: 'administration', label: 'Clinic Governance' },
] as const;

const MODULE_LABEL_MAP: Record<string, string> = Object.fromEntries(MODULES.map((m) => [m.id, m.label]));

function formatAuditTitleCase(raw: string): string {
  return raw
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.toUpperCase() === 'PHI' || w.toUpperCase() === 'PRC' || w.toUpperCase() === 'SMS' ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

function formatAuditModuleLabel(mod: string): string {
  return MODULE_LABEL_MAP[mod] ?? formatAuditTitleCase(mod || 'System');
}

function formatAuditResourceLabel(resourceType: string, resourceId: string | null): string {
  const cleanType = formatAuditTitleCase(resourceType || 'Record');
  return resourceId ? `${cleanType} #${resourceId}` : cleanType;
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
  const lastSubmittedActionRef = useRef(initialFilters.action || '');
  const searchTimerRef = useRef<number | null>(null);

  const applyFilters = (
    overrides?: {
      module?: string;
      actor_id?: number;
      action?: string;
      date_from?: string;
      date_to?: string;
    },
    replace = false
  ) => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }

    const mod = overrides?.module !== undefined ? overrides.module : moduleFilter;
    const actor = overrides?.actor_id !== undefined ? overrides.actor_id : actorFilter;
    const act = overrides?.action !== undefined ? overrides.action : actionFilter;
    const from = overrides?.date_from !== undefined ? overrides.date_from : dateFrom;
    const to = overrides?.date_to !== undefined ? overrides.date_to : dateTo;

    lastSubmittedActionRef.current = act;

    router.get(
      '/app/audit-logs',
      {
        module: mod,
        actor_id: actor || undefined,
        action: act || undefined,
        date_from: from || undefined,
        date_to: to || undefined,
      },
      { preserveState: true, preserveScroll: true, replace }
    );
  };

  useEffect(() => {
    if (actionFilter === lastSubmittedActionRef.current) return;
    searchTimerRef.current = window.setTimeout(() => {
      applyFilters({ action: actionFilter }, true);
    }, 300);
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
    };
  }, [actionFilter]);

  const resetFilters = () => {
    lastSubmittedActionRef.current = '';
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
        headerClassName: 'w-[144px] xl:w-[156px]',
        cellClassName: 'w-[144px] xl:w-[156px]',
        sortValue: (ev) => ev.occurred_at ?? '',
        render: (ev) => (
          <span className="text-xs leading-snug text-slate-600">
            {ev.occurred_at ? formatClinicDateTime(ev.occurred_at, { branch, tenant }) : '—'}
          </span>
        ),
      },
      {
        key: 'module',
        header: 'Module',
        kind: 'status',
        headerClassName: 'w-[130px]',
        cellClassName: 'w-[130px]',
        sortValue: (ev) => ev.module,
        render: (ev) => (
          <StatusBadge tone={MODULE_TONE_MAP[ev.module] ?? 'neutral'} size="sm">
            {formatAuditModuleLabel(ev.module)}
          </StatusBadge>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        kind: 'text',
        headerClassName: 'w-[13%]',
        cellClassName: 'w-[13%]',
        sortValue: (ev) => ev.action,
        render: (ev) => (
          <span
            data-testid={`audit-event-row-${ev.id}`}
            title={ev.action}
            className="text-xs font-semibold leading-snug text-[#122a50] break-words"
          >
            {formatAuditTitleCase(ev.action)}
          </span>
        ),
      },
      {
        key: 'actor_name',
        header: 'Actor',
        kind: 'text',
        headerClassName: 'w-[12%]',
        cellClassName: 'w-[12%]',
        sortValue: (ev) => ev.actor_name,
        render: (ev) => <span className="text-xs font-medium leading-snug text-slate-800 break-words">{ev.actor_name}</span>,
      },
      {
        key: 'resource',
        header: 'Resource',
        kind: 'text',
        headerClassName: 'w-[13%]',
        cellClassName: 'w-[13%]',
        sortValue: (ev) => `${ev.resource_type} ${ev.resource_id ?? ''}`,
        render: (ev) => (
          <span className="text-xs leading-snug text-slate-600 break-words">
            {formatAuditResourceLabel(ev.resource_type, ev.resource_id)}
          </span>
        ),
      },
      {
        key: 'summary',
        header: 'Summary',
        kind: 'text',
        render: (ev) => (
          <span className="line-clamp-2 text-xs leading-snug text-slate-700 [overflow-wrap:anywhere]" title={ev.summary}>
            {ev.summary}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Details',
        kind: 'actions',
        headerClassName: 'w-[132px]',
        cellClassName: 'w-[132px]',
        render: (ev) => (
          <RowActionsCell>
            <button
              type="button"
              onClick={() => setSelectedEvent(ev)}
              className="inline-flex min-h-[32px] whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]"
            >
              <i className="bi bi-braces text-xs text-slate-500" aria-hidden="true" />
              <span>View Details</span>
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
      title="Audit Logs"
    >
      <Head title="Audit Logs · DENTRA" />

      <PageContainer testId="audit-logs-root" className="space-y-5 min-w-0 max-w-full">
        <DataTable<AuditEventRow>
          caption="Audit Logs"
          columns={columns}
          data={events}
          getRowKey={(ev) => ev.id}
          onRowClick={(ev) => setSelectedEvent(ev)}
          density="compact"
          tableLayout="fixed"
          tableClassName="min-w-[820px] xl:min-w-0"
          testId="audit-events-table"
          clientPagination={{
            initialPageSize: 25,
            pageSizeOptions: [10, 25, 50, 100],
            itemLabel: 'audit logs',
          }}
          toolbar={
            <TableToolbar
              embedded
              testId="audit-logs-toolbar"
              search={{
                value: actionFilter,
                onChange: setActionFilter,
                onSubmit: (val) => applyFilters({ action: val }),
                placeholder: 'Search action or keyword...',
                label: 'Action or Keyword',
                testId: 'audit-action-filter',
              }}
              filters={[
                {
                  key: 'actor',
                  label: 'Staff',
                  value: actorFilter ? String(actorFilter) : '',
                  allLabel: 'All Staff',
                  options: workforceUsers.map((u) => ({
                    value: String(u.id),
                    label: `${u.name} (${formatRoleLabel(u.role)})`,
                  })),
                  onChange: (val) => {
                    const nextActor = val ? Number(val) : 0;
                    setActorFilter(nextActor);
                    applyFilters({ actor_id: nextActor });
                  },
                  testId: 'audit-actor-filter',
                },
              ]}
              dateRange={{
                from: dateFrom,
                to: dateTo,
                onFromChange: (val) => {
                  setDateFrom(val);
                  applyFilters({ date_from: val });
                },
                onToChange: (val) => {
                  setDateTo(val);
                  applyFilters({ date_to: val });
                },
                fromLabel: 'From',
                toLabel: 'To',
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
              mobileMaxBadges={2}
              filterSheetTitle="Filter Audit Module"
              filterSheetSubtitle="Select an audit module to view"
              hasActiveFilters={hasActiveFilters}
              onResetFilters={resetFilters}
              activeFilterSummary={
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">
                    Audit Logs ({events.length.toLocaleString()} records)
                  </span>
                  <StatusBadge tone="success" size="sm" dot>
                    Read-Only Audit Trail
                  </StatusBadge>
                </div>
              }
            />
          }
          emptyState={{
            icon: 'bi-shield-lock',
            title: 'No audit logs found',
            description: 'Adjust your filters or date range to see matching events.',
            secondaryActionLabel: hasActiveFilters ? 'Clear filters' : undefined,
            onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
          }}
          mobileCard={(ev) => (
            <MobileRecordCard
              testId={`audit-card-${ev.id}`}
              title={formatAuditTitleCase(ev.action)}
              subtitle={ev.occurred_at ? formatClinicDateTime(ev.occurred_at, { branch, tenant }) : '—'}
              badge={
                <StatusBadge tone={MODULE_TONE_MAP[ev.module] ?? 'neutral'} size="sm">
                  {formatAuditModuleLabel(ev.module)}
                </StatusBadge>
              }
              fields={[
                { label: 'Actor', value: ev.actor_name },
                { label: 'Resource', value: formatAuditResourceLabel(ev.resource_type, ev.resource_id) },
                {
                  label: 'Summary',
                  value: ev.summary && /^[a-z0-9._-]+$/i.test(ev.summary.trim()) ? formatAuditTitleCase(ev.summary) : ev.summary,
                },
              ]}
              actions={
                <button
                  type="button"
                  onClick={() => setSelectedEvent(ev)}
                  className="inline-flex w-full sm:w-auto min-h-[44px] sm:min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#122a50] shadow-2xs hover:bg-slate-50"
                >
                  <i className="bi bi-braces text-xs text-slate-500" aria-hidden="true" />
                  <span>View Details</span>
                </button>
              }
            />
          )}
        />
      </PageContainer>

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
