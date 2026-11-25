<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CentralAuthOriginTriggerTest extends TestCase
{
    use RefreshDatabase;

    private const TRIGGER_NAME = 'trg_users_immutable_central_auth_origin';

    private function createUserWithOrigin(string $origin, string $role = 'doctor'): User
    {
        $user = new User([
            'first_name' => 'Trigger',
            'last_name' => 'Subject',
            'role' => $role,
            'status' => 'active',
            'password' => 'ValidPass2026!',
        ]);
        $user->auth_origin = $origin;
        $user->setEmailAddress('trigger.'.uniqid('', true).'@clinic.test');
        $user->save();

        return $user->fresh();
    }

    public function test_mysql_trigger_blocks_eloquent_raw_sql_and_query_builder_downgrades(): void
    {
        $this->assertSame('mysql', DB::getDriverName());

        $triggers = DB::select("SHOW TRIGGERS LIKE 'users'");
        $triggerNames = array_map(static fn ($row) => $row->Trigger ?? $row->trigger ?? null, $triggers);
        $this->assertContains(self::TRIGGER_NAME, $triggerNames);

        $central = $this->createUserWithOrigin(User::AUTH_ORIGIN_CENTRAL_SSO);

        // 1. Eloquent downgrade rejected
        try {
            $central->forceFill(['auth_origin' => User::AUTH_ORIGIN_INVITED_LOCAL])->save();
            $this->fail('Expected DomainException on Eloquent downgrade.');
        } catch (\DomainException $e) {
            $this->assertStringContainsString('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE', $e->getMessage());
        }

        // 2. Raw SQL downgrade to invited_local rejected with explicit DB error
        try {
            DB::update('UPDATE users SET auth_origin = ? WHERE id = ?', [User::AUTH_ORIGIN_INVITED_LOCAL, $central->id]);
            $this->fail('Expected QueryException on raw SQL downgrade to invited_local.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE', $e->getMessage());
        }

        // 3. Raw SQL downgrade to NULL rejected with explicit DB error
        try {
            DB::update('UPDATE users SET auth_origin = NULL WHERE id = ?', [$central->id]);
            $this->fail('Expected QueryException on raw SQL downgrade to NULL.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE', $e->getMessage());
        }

        // 4. Query-builder downgrade rejected with explicit DB error
        try {
            DB::table('users')->where('id', $central->id)->update(['auth_origin' => User::AUTH_ORIGIN_INVITED_LOCAL]);
            $this->fail('Expected QueryException on query-builder downgrade.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE', $e->getMessage());
        }

        $this->assertSame(User::AUTH_ORIGIN_CENTRAL_SSO, $central->fresh()->auth_origin);
    }

    public function test_mysql_trigger_allows_retaining_central_sso_unrelated_updates_and_invited_local_updates(): void
    {
        $this->assertSame('mysql', DB::getDriverName());

        $central = $this->createUserWithOrigin(User::AUTH_ORIGIN_CENTRAL_SSO);
        $local = $this->createUserWithOrigin(User::AUTH_ORIGIN_INVITED_LOCAL);

        // 1. Retaining central_sso succeeds
        $affectedSame = DB::table('users')
            ->where('id', $central->id)
            ->update(['auth_origin' => User::AUTH_ORIGIN_CENTRAL_SSO]);
        $this->assertGreaterThanOrEqual(0, $affectedSame);
        $this->assertSame(User::AUTH_ORIGIN_CENTRAL_SSO, $central->fresh()->auth_origin);

        // 2. Unrelated user-column updates on central_sso succeed
        $central->update(['first_name' => 'UpdatedCentral']);
        DB::table('users')->where('id', $central->id)->update(['last_name' => 'UpdatedLast']);
        $this->assertSame('UpdatedCentral', $central->fresh()->first_name);
        $this->assertSame('UpdatedLast', $central->fresh()->last_name);

        // 3. invited_local user remains eligible for normal updates and upgrade to central_sso
        $local->update(['first_name' => 'UpdatedLocal']);
        $this->assertSame('UpdatedLocal', $local->fresh()->first_name);
        $this->assertFalse($local->fresh()->hasCentralManagedIdentity());

        $local->markAsCentralManaged();
        $this->assertSame(User::AUTH_ORIGIN_CENTRAL_SSO, $local->fresh()->auth_origin);
    }

    public function test_mysql_trigger_migration_rollback_removes_trigger_and_reapply_recreates_it(): void
    {
        $this->assertSame('mysql', DB::getDriverName());

        $migration = require database_path('migrations/2026_11_25_000002_enforce_immutable_central_auth_origin_trigger.php');

        try {
            $migration->down();
            $afterDown = array_map(
                static fn ($row) => $row->Trigger ?? $row->trigger ?? null,
                DB::select("SHOW TRIGGERS LIKE 'users'")
            );
            $this->assertNotContains(self::TRIGGER_NAME, $afterDown);

            $migration->up();
            $afterUp = array_map(
                static fn ($row) => $row->Trigger ?? $row->trigger ?? null,
                DB::select("SHOW TRIGGERS LIKE 'users'")
            );
            $this->assertContains(self::TRIGGER_NAME, $afterUp);
        } finally {
            // Ensure trigger is always restored even on assertion failure
            $migration->up();
        }
    }
}
