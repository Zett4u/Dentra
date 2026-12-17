<?php

namespace Tests\Feature\Auth;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class InvitationConcurrencyTest extends TestCase
{
    /**
     * Commit fixture setup to MySQL InnoDB so two independent child OS processes
     * genuinely race on `SELECT ... FOR UPDATE` rather than blocking on the parent's
     * uncommitted RefreshDatabase transaction.
     */
    public function beginDatabaseTransaction(): void {}

    public function test_two_simultaneous_processes_cannot_both_accept_the_same_workforce_invitation_against_innodb(): void
    {
        $suffix = bin2hex(random_bytes(5));
        $invitedEmail = "parallel.race.{$suffix}@clinic.test";
        $rawToken = bin2hex(random_bytes(32));

        $tenant = Tenant::create([
            'name' => "Parallel Race Clinic {$suffix}",
            'slug' => "parallel-race-{$suffix}",
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => "org-race-{$suffix}",
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['emr' => true, 'clinic_billing' => true, 'queue' => true],
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => "main-{$suffix}",
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $owner = User::create([
            'first_name' => 'Race',
            'last_name' => 'Owner',
            'email' => "owner.race.{$suffix}@clinic.test",
            'password' => null,
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'primary_branch_id' => $branch->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $invitation = WorkforceInvitation::create([
            'tenant_id' => $tenant->id,
            'invited_by_user_id' => $owner->id,
            'email' => $invitedEmail,
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac($invitedEmail),
            'first_name' => 'Parallel',
            'last_name' => 'Dentist',
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'branch_ids' => [$branch->id],
            'primary_branch_id' => $branch->id,
            'license_number' => "PRC-RACE-{$suffix}",
            'specialization' => 'General Dentistry',
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'expires_at' => now()->addDays(2),
        ]);

        $activeTestDb = (string) config('database.connections.mysql.database');
        $this->assertStringEndsWith('_test', $activeTestDb, 'Concurrency test must strictly target isolated test DB.');

        try {
            // Barrier timestamp ~350ms ahead so both independent PHP OS processes boot and hit InnoDB simultaneously
            $barrierEpoch = microtime(true) + 0.35;
            $basePath = base_path();

            $phpSnippet = <<<'PHP'
putenv('APP_ENV=testing');
putenv('DB_DATABASE=' . $argv[4]);
$_ENV['APP_ENV'] = $_SERVER['APP_ENV'] = 'testing';
$_ENV['DB_DATABASE'] = $_SERVER['DB_DATABASE'] = $argv[4];
require $argv[1] . '/vendor/autoload.php';
$app = require $argv[1] . '/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Http\Kernel::class);
$targetBarrier = (float) $argv[2];
$rawToken = $argv[3];
while (microtime(true) < $targetBarrier) {
    usleep(5000);
}
$request = Illuminate\Http\Request::create('/invitations/workforce/setup', 'POST', [
    'token' => $rawToken,
    'first_name' => 'Parallel',
    'last_name' => 'Dentist',
    'password' => 'ParallelRace2026!',
    'password_confirmation' => 'ParallelRace2026!',
]);
$response = $kernel->handle($request);
$location = $response->headers->get('Location', '');
echo $response->getStatusCode() . '|' . $location . PHP_EOL;
$kernel->terminate($request, $response);
PHP;

            $cmd = [
                PHP_BINARY,
                '-r',
                $phpSnippet,
                $basePath,
                sprintf('%.6F', $barrierEpoch),
                $rawToken,
                $activeTestDb,
            ];

            $descriptors = [
                0 => ['pipe', 'r'],
                1 => ['pipe', 'w'],
                2 => ['pipe', 'w'],
            ];

            $p1 = proc_open($cmd, $descriptors, $pipes1, $basePath);
            $p2 = proc_open($cmd, $descriptors, $pipes2, $basePath);
            $this->assertIsResource($p1);
            $this->assertIsResource($p2);

            fclose($pipes1[0]);
            fclose($pipes2[0]);

            $out1 = trim((string) stream_get_contents($pipes1[1]));
            $err1 = trim((string) stream_get_contents($pipes1[2]));
            fclose($pipes1[1]);
            fclose($pipes1[2]);

            $out2 = trim((string) stream_get_contents($pipes2[1]));
            $err2 = trim((string) stream_get_contents($pipes2[2]));
            fclose($pipes2[1]);
            fclose($pipes2[2]);

            $code1 = proc_close($p1);
            $code2 = proc_close($p2);

            $this->assertSame(0, $code1, "Process 1 failed: {$err1}");
            $this->assertSame(0, $code2, "Process 2 failed: {$err2}");

            $results = [$out1, $out2];
            $succeeded = array_values(array_filter($results, fn (string $r) => str_contains($r, '/app/home') || str_ends_with($r, '|http://localhost')));
            $rejected = array_values(array_filter($results, fn (string $r) => str_contains($r, 'error=INVITATION_ACCEPTED')));

            $this->assertCount(1, $succeeded, 'Expected exactly 1 concurrent process to succeed; got: '.json_encode($results));
            $this->assertCount(1, $rejected, 'Expected exactly 1 concurrent process to be rejected with INVITATION_ACCEPTED; got: '.json_encode($results));

            $emailHmac = WorkforceInvitation::computeEmailHmac($invitedEmail);
            $createdUsers = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->get();
            $this->assertCount(1, $createdUsers);
            $createdUser = $createdUsers->first();

            $this->assertSame('accepted', $invitation->fresh()->status);
            $this->assertSame(1, TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $createdUser->id)->where('status', 'active')->count());
            $this->assertSame(1, BranchMembership::where('tenant_id', $tenant->id)->where('user_id', $createdUser->id)->where('status', 'active')->count());
            $this->assertSame(1, DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $createdUser->id)->count());
            $this->assertSame(1, DB::table('security_audit_events')->where('tenant_id', $tenant->id)->where('action', 'workforce.invitation.setup_completed')->count());
        } finally {
            $emailHmac = WorkforceInvitation::computeEmailHmac($invitedEmail);
            $createdIds = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->pluck('id')->all();
            if (! empty($createdIds)) {
                // security_audit_events are append-only (protected by DB trigger); clean only mutable invitation/user rows
                DB::table('dentist_profiles')->where('tenant_id', $tenant->id)->delete();
                DB::table('branch_memberships')->where('tenant_id', $tenant->id)->delete();
                DB::table('tenant_memberships')->where('tenant_id', $tenant->id)->delete();
                DB::table('users')->whereIn('id', $createdIds)->delete();
            }
            DB::table('workforce_invitations')->where('tenant_id', $tenant->id)->delete();
            DB::table('tenant_memberships')->where('tenant_id', $tenant->id)->delete();
            DB::table('users')->where('id', $owner->id)->delete();
            DB::table('branches')->where('tenant_id', $tenant->id)->delete();
            DB::table('tenant_subscriptions')->where('tenant_id', $tenant->id)->delete();
            DB::table('tenant_chart_sequences')->where('tenant_id', $tenant->id)->delete();
            DB::table('tenants')->where('id', $tenant->id)->delete();
        }
    }
}
