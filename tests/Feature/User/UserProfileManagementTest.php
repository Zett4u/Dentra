<?php

namespace Tests\Feature\User;

use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class UserProfileManagementTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $user;

    private User $other;

    private function makeUser(string $first, string $last, string $email, string $role = 'doctor'): User
    {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'OldPassw0rd!',
        ]);
        $u->setEmailAddress($email);
        $u->save();

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $u->id,
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $u->id,
            'role' => $role,
            'status' => 'active',
        ]);

        return $u;
    }

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Profile Dental',
            'slug' => 'profile-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->user = $this->makeUser('Ana', 'Reyes', 'ana.reyes@profile-test.ph');
        $this->other = $this->makeUser('Ben', 'Cruz', 'ben.cruz@profile-test.ph', 'staff');
    }

    private function actingAsUser(?User $user = null): static
    {
        return $this->actingAs($user ?? $this->user)->withSession([
            'active_tenant_id' => $this->tenant->id,
            'active_branch_id' => $this->branch->id,
        ]);
    }

    public function test_unauthenticated_access_redirects_to_login(): void
    {
        $this->get('/app/profile')->assertRedirect(route('login'));
        $this->patch('/app/profile', ['first_name' => 'X'])->assertRedirect(route('login'));
        $this->post('/app/profile/password', [])->assertRedirect(route('login'));
    }

    public function test_authenticated_user_can_view_profile(): void
    {
        $this->actingAsUser()->get('/app/profile')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Profile/Index')
                ->where('profile.first_name', 'Ana')
                ->where('profile.last_name', 'Reyes')
                ->where('profile.email', 'ana.reyes@profile-test.ph')
                ->where('context.tenant_name', 'Profile Dental')
                ->where('context.role', 'doctor')
                ->where('auth.user.id', $this->user->id)
                ->where('auth.user.first_name', 'Ana')
                ->where('auth.user.email', 'ana.reyes@profile-test.ph'));
    }

    public function test_user_can_update_profile_and_changes_persist(): void
    {
        $this->actingAsUser()->patch('/app/profile', [
            'first_name' => 'Anna',
            'middle_name' => 'Maria',
            'last_name' => 'Reyes-Santos',
            'suffix' => 'DMD',
            'phone' => '+639171234567',
            'email' => 'Anna.Santos@profile-test.ph',
        ])->assertSessionHasNoErrors()->assertRedirect()->assertSessionHas('success');

        $fresh = User::findOrFail($this->user->id);
        $this->assertSame('Anna', $fresh->first_name);
        $this->assertSame('Maria', $fresh->middle_name);
        $this->assertSame('Reyes-Santos', $fresh->last_name);
        $this->assertSame('DMD', $fresh->suffix);
        $this->assertSame('+639171234567', $fresh->phone);
        $this->assertSame('Anna.Santos@profile-test.ph', $fresh->email);
        $this->assertSame($this->user->id, User::findByEmail('anna.santos@profile-test.ph')?->id);
        $this->assertNull(User::findByEmail('ana.reyes@profile-test.ph'));
        $this->assertSame('Anna Maria Reyes-Santos DMD', $fresh->name);
        // Role / platform flags are never mutable through this endpoint.
        $this->assertSame('doctor', $fresh->role);
    }

    public function test_profile_update_ignores_privilege_fields(): void
    {
        $this->actingAsUser()->patch('/app/profile', [
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'email' => 'ana.reyes@profile-test.ph',
            'role' => 'org_owner',
            'is_platform_operator' => true,
            'id' => $this->other->id,
        ])->assertSessionHasNoErrors();

        $fresh = User::findOrFail($this->user->id);
        $this->assertSame('doctor', $fresh->role);
        $this->assertFalse((bool) $fresh->is_platform_operator);
        $this->assertSame('Ben', User::findOrFail($this->other->id)->first_name);
    }

    public function test_updating_email_to_existing_user_email_returns_422(): void
    {
        $this->actingAsUser()->patchJson('/app/profile', [
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'email' => 'BEN.CRUZ@profile-test.ph',
        ])->assertStatus(422)->assertJsonValidationErrors('email');

        $this->assertSame('ana.reyes@profile-test.ph', User::findOrFail($this->user->id)->email);
    }

    public function test_required_fields_are_validated(): void
    {
        $this->actingAsUser()->patchJson('/app/profile', [
            'first_name' => '',
            'last_name' => '',
            'email' => 'not-an-email',
        ])->assertStatus(422)->assertJsonValidationErrors(['first_name', 'last_name', 'email']);
    }

    public function test_password_update_with_incorrect_current_password_returns_422(): void
    {
        $this->actingAsUser()->postJson('/app/profile/password', [
            'current_password' => 'WrongPassword!',
            'password' => 'BrandNewPass1!',
            'password_confirmation' => 'BrandNewPass1!',
        ])->assertStatus(422)->assertJsonValidationErrors('current_password');

        $this->assertTrue(Hash::check('OldPassw0rd!', User::findOrFail($this->user->id)->password));
    }

    public function test_password_confirmation_and_length_are_enforced(): void
    {
        $this->actingAsUser()->postJson('/app/profile/password', [
            'current_password' => 'OldPassw0rd!',
            'password' => 'short',
            'password_confirmation' => 'different',
        ])->assertStatus(422)->assertJsonValidationErrors('password');
    }

    public function test_password_update_with_valid_credentials_succeeds(): void
    {
        $this->actingAsUser()->post('/app/profile/password', [
            'current_password' => 'OldPassw0rd!',
            'password' => 'BrandNewPass1!',
            'password_confirmation' => 'BrandNewPass1!',
        ])->assertSessionHasNoErrors()->assertRedirect()->assertSessionHas('success');

        $fresh = User::findOrFail($this->user->id);
        $this->assertTrue(Hash::check('BrandNewPass1!', $fresh->password));
        $this->assertFalse(Hash::check('OldPassw0rd!', $fresh->password));
        $this->assertNotSame('BrandNewPass1!', $fresh->getRawOriginal('password'));

        // The new credential verifies against the stored hash. Interactive workforce sign-in
        // itself stays delegated to Xoftware X central identity by design (no local password login).
        $this->assertTrue(Hash::check('BrandNewPass1!', User::findOrFail($this->user->id)->password));
    }

    public function test_security_audit_events_are_recorded_for_profile_and_password_updates(): void
    {
        $this->actingAsUser()->patch('/app/profile', [
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'phone' => '+639170000000',
            'email' => 'ana.reyes@profile-test.ph',
        ])->assertSessionHasNoErrors();

        $this->actingAsUser()->post('/app/profile/password', [
            'current_password' => 'OldPassw0rd!',
            'password' => 'BrandNewPass1!',
            'password_confirmation' => 'BrandNewPass1!',
        ])->assertSessionHasNoErrors();

        $profileEvent = SecurityAuditEvent::where('action', 'user.profile.updated')->first();
        $this->assertNotNull($profileEvent);
        $this->assertSame((int) $this->user->id, (int) $profileEvent->actor_id);
        $this->assertSame('user', $profileEvent->resource_type);
        $this->assertSame((string) $this->user->id, (string) $profileEvent->resource_id);
        $this->assertSame((int) $this->tenant->id, (int) $profileEvent->tenant_id);

        $passwordEvent = SecurityAuditEvent::where('action', 'user.password.updated')->first();
        $this->assertNotNull($passwordEvent);
        $this->assertSame((int) $this->user->id, (int) $passwordEvent->actor_id);
        $this->assertStringNotContainsString('BrandNewPass1!', json_encode($passwordEvent->context));
        $this->assertStringNotContainsString('OldPassw0rd!', json_encode($passwordEvent->context));
    }
}
