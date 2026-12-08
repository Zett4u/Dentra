<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

use App\Models\Branch;
use App\Models\PlatformSupportMessage;
use App\Models\PlatformSupportTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonImmutable;

class PlatformSupportService
{
    /**
     * Get tickets for Platform Super Admin (all clinics) or Clinic Admin (own clinic only).
     *
     * @return array<string, mixed>
     */
    public function getTickets(?int $tenantIdScope = null, array $filters = []): array
    {
        $query = PlatformSupportTicket::with(['tenant:id,name,slug', 'branch:id,name', 'createdByUser:id,first_name,last_name,email_ciphertext', 'assignedUser:id,first_name,last_name'])
            ->withCount('messages')
            ->withMax('messages', 'created_at')
            ->latest('created_at');

        // Scope to clinic if not platform super admin
        if ($tenantIdScope !== null) {
            $query->where('tenant_id', $tenantIdScope);
        } elseif (! empty($filters['tenant_id'])) {
            $query->where('tenant_id', (int) $filters['tenant_id']);
        }

        if (! empty($filters['status']) && $filters['status'] !== 'all') {
            $query->where('status', $filters['status']);
        }

        if (! empty($filters['priority']) && $filters['priority'] !== 'all') {
            $query->where('priority', $filters['priority']);
        }

        if (! empty($filters['search'])) {
            $s = trim((string) $filters['search']);
            $query->where(function ($q) use ($s) {
                $q->where('subject', 'like', "%{$s}%")
                    ->orWhere('ticket_number', 'like', "%{$s}%");
            });
        }

        $tickets = $query->limit(100)->get()->map(fn (PlatformSupportTicket $t) => [
            'id' => $t->id,
            'ticket_number' => $t->ticket_number,
            'tenant_id' => $t->tenant_id,
            'tenant_name' => $t->tenant?->name ?? 'All Clinics',
            'branch_id' => $t->branch_id,
            'branch_name' => $t->branch?->name,
            'creator_name' => $t->createdByUser?->name,
            'creator_email' => $t->createdByUser?->email,
            'subject' => $t->subject,
            'category' => $t->category,
            'priority' => $t->priority,
            'status' => $t->status,
            'messages_count' => (int) ($t->messages_count ?? 0),
            'last_reply_at' => $t->messages_max_created_at ? CarbonImmutable::parse((string) $t->messages_max_created_at)->toIso8601String() : null,
            'created_by' => $t->createdByUser ? [
                'id' => $t->createdByUser->id,
                'name' => $t->createdByUser->name,
                'email' => $t->createdByUser->email,
            ] : null,
            'assigned_user' => $t->assignedUser ? [
                'id' => $t->assignedUser->id,
                'name' => $t->assignedUser->name,
            ] : null,
            'created_at' => $t->created_at?->toIso8601String(),
            'resolved_at' => $t->resolved_at?->toIso8601String(),
        ]);

        $branchesByTenant = Branch::withoutGlobalScopes()
            ->select(['id', 'tenant_id', 'name'])
            ->orderBy('name')
            ->get()
            ->groupBy('tenant_id');

        return [
            'tickets' => $tickets,
            'counts' => [
                'all' => $tickets->count(),
                'total' => $tickets->count(),
                'open' => $tickets->where('status', 'open')->count(),
                'in_progress' => $tickets->where('status', 'in_progress')->count(),
                'waiting_client' => $tickets->where('status', 'waiting_client')->count(),
                'resolved' => $tickets->where('status', 'resolved')->count(),
                'closed' => $tickets->where('status', 'closed')->count(),
            ],
            // Platform operator has no TenantContext, so branches are loaded unscoped and grouped by tenant.
            'clinics' => Tenant::withoutGlobalScopes()
                ->select(['id', 'name'])
                ->orderBy('name')
                ->get()
                ->map(fn (Tenant $tenant) => [
                    'id' => $tenant->id,
                    'name' => $tenant->name,
                    'branches' => ($branchesByTenant[$tenant->id] ?? collect())
                        ->map(fn (Branch $branch) => ['id' => $branch->id, 'name' => $branch->name])
                        ->values(),
                ])
                ->values(),
        ];
    }

    /**
     * Get single ticket detail with messages.
     * Internal notes are hidden from non-platform operators.
     *
     * @return array<string, mixed>
     */
    public function getTicketDetail(int $ticketId, ?int $tenantIdScope, bool $isPlatformOperator): array
    {
        $query = PlatformSupportTicket::where('id', $ticketId)
            ->with(['tenant:id,name,slug', 'branch:id,name', 'createdByUser:id,first_name,last_name,email_ciphertext', 'assignedUser:id,first_name,last_name']);

        if ($tenantIdScope !== null) {
            $query->where('tenant_id', $tenantIdScope);
        }

        $ticket = $query->firstOrFail();

        $messagesQuery = PlatformSupportMessage::where('ticket_id', $ticket->id)
            ->with(['user:id,first_name,last_name,email_ciphertext,role,is_platform_operator'])
            ->orderBy('created_at', 'asc');

        if (! $isPlatformOperator) {
            $messagesQuery->where('is_internal_note', false);
        }

        $messages = $messagesQuery->get()->map(fn (PlatformSupportMessage $m) => [
            'id' => $m->id,
            'user' => [
                'id' => $m->user?->id,
                'name' => $m->user?->name ?? 'User',
                'email' => $m->user?->email,
                'is_platform_staff' => (bool) ($m->user?->is_platform_operator ?? false) || $m->user?->role === 'system',
            ],
            'message' => $m->message,
            'is_internal_note' => (bool) $m->is_internal_note,
            'attachments' => $m->attachments ?? [],
            'created_at' => $m->created_at?->toIso8601String(),
        ]);

        return [
            'id' => $ticket->id,
            'ticket_number' => $ticket->ticket_number,
            'tenant' => [
                'id' => $ticket->tenant_id,
                'name' => $ticket->tenant?->name ?? 'Clinic',
                'slug' => $ticket->tenant?->slug,
            ],
            'branch' => $ticket->branch ? [
                'id' => $ticket->branch_id,
                'name' => $ticket->branch->name,
            ] : null,
            'subject' => $ticket->subject,
            'category' => $ticket->category,
            'priority' => $ticket->priority,
            'status' => $ticket->status,
            'created_by' => [
                'id' => $ticket->createdByUser?->id,
                'name' => $ticket->createdByUser?->name,
                'email' => $ticket->createdByUser?->email,
            ],
            'assigned_user' => $ticket->assignedUser ? [
                'id' => $ticket->assignedUser->id,
                'name' => $ticket->assignedUser->name,
            ] : null,
            'created_at' => $ticket->created_at?->toIso8601String(),
            'resolved_at' => $ticket->resolved_at?->toIso8601String(),
            'messages' => $messages,
        ];
    }

    /**
     * Create a new support ticket.
     *
     * @param  array<string, mixed>  $data
     */
    public function createTicket(array $data, User $actor, ?int $tenantId = null): PlatformSupportTicket
    {
        $resolvedTenantId = $tenantId ?? (int) ($data['tenant_id'] ?? 1);
        $ticketNumber = 'TCK-'.date('Ymd').'-'.strtoupper(substr(uniqid(), -4));

        $ticket = PlatformSupportTicket::create([
            'ticket_number' => $ticketNumber,
            'tenant_id' => $resolvedTenantId,
            'branch_id' => ! empty($data['branch_id']) ? (int) $data['branch_id'] : null,
            'created_by_user_id' => $actor->id,
            'assigned_user_id' => ! empty($data['assigned_user_id']) ? (int) $data['assigned_user_id'] : null,
            'subject' => $data['subject'],
            'category' => $data['category'] ?? 'technical',
            'priority' => $data['priority'] ?? 'normal',
            'status' => 'open',
        ]);

        if (! empty($data['initial_message'])) {
            PlatformSupportMessage::create([
                'ticket_id' => $ticket->id,
                'user_id' => $actor->id,
                'message' => $data['initial_message'],
                'is_internal_note' => false,
            ]);
        }

        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'support.ticket.created',
            tenantId: $resolvedTenantId !== null ? (int) $resolvedTenantId : null,
            resourceType: 'platform_support_ticket',
            resourceId: (string) $ticket->id,
            context: [
                'ticket_number' => $ticket->ticket_number,
                'subject' => $ticket->subject,
            ]
        );

        return $ticket;
    }

    /**
     * Add a reply or internal note to a ticket.
     */
    public function replyToTicket(int $ticketId, string $message, bool $isInternalNote, User $actor, ?int $tenantIdScope = null): PlatformSupportMessage
    {
        $query = PlatformSupportTicket::where('id', $ticketId);
        if ($tenantIdScope !== null) {
            $query->where('tenant_id', $tenantIdScope);
        }
        $ticket = $query->firstOrFail();

        $msg = PlatformSupportMessage::create([
            'ticket_id' => $ticket->id,
            'user_id' => $actor->id,
            'message' => $message,
            'is_internal_note' => $isInternalNote,
        ]);

        // Auto-update ticket status based on who replied
        $isPlatformStaff = (bool) ($actor->is_platform_operator ?? false) || $actor->role === 'system';
        if ($isPlatformStaff && ! $isInternalNote && $ticket->status === 'open') {
            $ticket->update(['status' => 'waiting_client']);
        } elseif (! $isPlatformStaff && $ticket->status === 'waiting_client') {
            $ticket->update(['status' => 'in_progress']);
        }

        return $msg;
    }

    /**
     * Transition ticket status.
     */
    public function updateTicketStatus(int $ticketId, string $newStatus, User $actor, ?int $tenantIdScope = null): PlatformSupportTicket
    {
        $query = PlatformSupportTicket::where('id', $ticketId);
        if ($tenantIdScope !== null) {
            $query->where('tenant_id', $tenantIdScope);
        }
        $ticket = $query->firstOrFail();

        $updates = ['status' => $newStatus];
        if (in_array($newStatus, ['resolved', 'closed'], true)) {
            $updates['resolved_at'] = now();
        } else {
            $updates['resolved_at'] = null;
        }

        $ticket->update($updates);

        return $ticket;
    }
}
