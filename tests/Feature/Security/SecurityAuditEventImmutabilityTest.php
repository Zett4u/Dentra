<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Models\SecurityAuditEvent;
use App\Services\Audit\SecurityAuditService;
use DomainException;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SecurityAuditEventImmutabilityTest extends TestCase
{
    use RefreshDatabase;

    public function test_security_audit_events_allow_append_and_block_update_and_delete_at_model_and_db_layers(): void
    {
        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'system',
            actorId: null,
            action: 'security.audit.append_probe',
            tenantId: null,
            resourceType: 'audit_probe',
            resourceId: 'probe-1',
            context: ['probe' => 'original']
        );

        $event = SecurityAuditEvent::where('action', 'security.audit.append_probe')->firstOrFail();

        $this->assertDatabaseHas('security_audit_events', [
            'id' => $event->id,
            'action' => 'security.audit.append_probe',
        ]);

        // 1. Eloquent model update must fail closed
        try {
            $event->update(['action' => 'security.audit.tampered']);
            $this->fail('Expected DomainException when updating SecurityAuditEvent.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('AUDIT_IMMUTABLE', $e->getMessage());
        }

        // 2. Eloquent model delete must fail closed
        try {
            $event->delete();
            $this->fail('Expected DomainException when deleting SecurityAuditEvent.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('AUDIT_IMMUTABLE', $e->getMessage());
        }

        // 3. Raw SQL UPDATE trigger must fail closed
        try {
            DB::table('security_audit_events')->where('id', $event->id)->update(['action' => 'raw_sql_tamper']);
            $this->fail('Expected QueryException from BEFORE UPDATE trigger.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('AUDIT_IMMUTABLE', $e->getMessage());
        }

        // 4. Raw SQL DELETE trigger must fail closed
        try {
            DB::table('security_audit_events')->where('id', $event->id)->delete();
            $this->fail('Expected QueryException from BEFORE DELETE trigger.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('AUDIT_IMMUTABLE', $e->getMessage());
        }

        $this->assertSame('security.audit.append_probe', $event->fresh()->action);
    }
}
