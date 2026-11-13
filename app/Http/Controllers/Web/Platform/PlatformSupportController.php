<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformSupportService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformSupportController extends Controller
{
    public function __construct(
        private readonly PlatformSupportService $supportService
    ) {}

    /**
     * Display Platform Support Tickets Center.
     */
    public function index(Request $request): Response
    {
        $filters = [
            'status' => $request->query('status', 'all'),
            'priority' => $request->query('priority', 'all'),
            'tenant_id' => $request->query('tenant_id'),
            'search' => $request->query('search', ''),
        ];

        // Platform Super Admin sees all clinic tickets
        $data = $this->supportService->getTickets(tenantIdScope: null, filters: $filters);

        return Inertia::render('Platform/Support/Index', [
            'tickets' => $data['tickets'],
            'counts' => $data['counts'],
            'clinics' => $data['clinics'],
            'filters' => $filters,
        ]);
    }

    /**
     * Display a single support ticket and conversation thread.
     */
    public function show(int $ticketId): Response
    {
        $ticket = $this->supportService->getTicketDetail(
            ticketId: $ticketId,
            tenantIdScope: null,
            isPlatformOperator: true
        );

        return Inertia::render('Platform/Support/Show', [
            'ticket' => $ticket,
        ]);
    }

    /**
     * Create a new support ticket from platform control center.
     */
    public function store(Request $request): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'tenant_id' => 'required|integer|exists:tenants,id',
            'branch_id' => 'nullable|integer|exists:branches,id',
            'subject' => 'required|string|max:255',
            'category' => 'required|string|in:technical,billing,account,integration,clinical_ops',
            'priority' => 'required|string|in:low,normal,high,urgent',
            'initial_message' => 'required|string|max:4000',
        ]);

        $ticket = $this->supportService->createTicket($validated, $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Support ticket created.',
                'ticket' => $ticket,
            ], 201);
        }

        return redirect()->route('app.platform.support.show', $ticket->id)->with('success', 'Support ticket opened.');
    }

    /**
     * Reply to a support ticket or post an internal note.
     */
    public function reply(Request $request, int $ticketId): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'message' => 'required|string|max:4000',
            'is_internal_note' => 'nullable|boolean',
        ]);

        $isInternal = (bool) ($validated['is_internal_note'] ?? false);

        $msg = $this->supportService->replyToTicket(
            ticketId: $ticketId,
            message: $validated['message'],
            isInternalNote: $isInternal,
            actor: $request->user(),
            tenantIdScope: null
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $isInternal ? 'Internal note added.' : 'Reply sent.',
                'support_message' => $msg,
            ]);
        }

        return redirect()->back()->with('success', $isInternal ? 'Internal note added.' : 'Reply sent.');
    }

    /**
     * Update ticket status (e.g. in_progress, resolved, closed).
     */
    public function updateStatus(Request $request, int $ticketId): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'status' => 'required|string|in:open,in_progress,waiting_client,resolved,closed',
        ]);

        $ticket = $this->supportService->updateTicketStatus(
            ticketId: $ticketId,
            newStatus: $validated['status'],
            actor: $request->user(),
            tenantIdScope: null
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "Ticket status updated to {$validated['status']}.",
                'ticket' => $ticket,
            ]);
        }

        return redirect()->back()->with('success', "Ticket status updated to {$validated['status']}.");
    }
}
