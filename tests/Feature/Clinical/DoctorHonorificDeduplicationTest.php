<?php

namespace Tests\Feature\Clinical;

use App\Models\Branch;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class DoctorHonorificDeduplicationTest extends TestCase
{
    use RefreshDatabase;

    public function test_clinical_and_queue_endpoints_never_duplicate_dr_prefix(): void
    {
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $tenant = Tenant::where('slug', 'dentra-qa-clinic-a')->firstOrFail();
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('slug', 'dentra-qa-clinic-a-main')
            ->firstOrFail();

        $staff = User::findByEmail('qa.staff.clinica@qa.staging.xoftwarex.com');
        $doctor = User::findByEmail('qa.doctor.clinica@qa.staging.xoftwarex.com');
        $this->assertNotNull($staff);
        $this->assertNotNull($doctor);

        // Seeded QA doctor intentionally has `first_name` starting with "Dr. "
        $this->assertStringStartsWith('Dr. ', (string) $doctor->first_name);

        // Ensure today's queue ticket exists for Public Display JSON check
        $ticket = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->first();
        if ($ticket) {
            $ticket->queue_date = now()->toDateString();
            $ticket->status = 'current';
            $ticket->dentist_user_id = $doctor->id;
            $ticket->save();
        }

        $staffSession = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];

        $staffDashboard = $this->actingAs($staff)
            ->withSession($staffSession)
            ->getJson('/app/staff/dashboard');
        $staffDashboard->assertOk();
        $this->assertStringNotContainsString('Dr. Dr.', $staffDashboard->getContent());
        $this->assertStringContainsString('Dr. Jose Rizal A', $staffDashboard->getContent());

        $calendar = $this->actingAs($staff)
            ->withSession($staffSession)
            ->get('/app/calendar');
        $calendar->assertOk();
        $this->assertStringNotContainsString('Dr. Dr.', $calendar->getContent());

        $calendarEvents = $this->actingAs($staff)
            ->withSession($staffSession)
            ->getJson('/app/calendar/events?start='.now()->subDays(7)->toDateString().'&end='.now()->addDays(7)->toDateString());
        $calendarEvents->assertOk();
        $this->assertStringNotContainsString('Dr. Dr.', $calendarEvents->getContent());

        $dcc = $this->actingAs($doctor)
            ->withSession($staffSession)
            ->get('/app/dcc');
        $dcc->assertOk();
        $this->assertStringNotContainsString('Dr. Dr.', $dcc->getContent());
        $this->assertStringContainsString('Dr. Jose Rizal A', $dcc->getContent());

        $followUps = $this->actingAs($staff)
            ->withSession($staffSession)
            ->get('/app/follow-ups');
        $followUps->assertOk();
        $this->assertStringNotContainsString('Dr. Dr.', $followUps->getContent());

        $publicState = $this->getJson('/display/dentra-qa-clinic-a/dentra-qa-clinic-a-main/state');
        $publicState->assertOk();
        $this->assertStringNotContainsString('Dr. Dr.', $publicState->getContent());
    }
}

