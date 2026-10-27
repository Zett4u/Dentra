<?php

namespace Tests\Feature;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Exceptions\AccountLinkingRequiredException;
use App\Exceptions\ExternalIdentityAlreadyLinkedException;
use App\Listeners\Octane\FlushContextListener;
use App\Models\ExternalIdentity;
use App\Models\User;
use App\Services\Auth\ExternalIdentityService;
use App\Services\Crypto\CryptoService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use InvalidArgumentException;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function test_external_identity_maps_strictly_to_local_user(): void
    {
        $service = app(ExternalIdentityService::class);

        $issuer = 'https://auth.xoftware.internal';
        $subject = 'usr_109283921';

        $user = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'John',
            'last_name' => 'Doe',
            'email' => 'john.doe@example.com',
            'role' => 'doctor',
        ]);

        $this->assertInstanceOf(User::class, $user);
        $this->assertEquals('John', $user->first_name);
        $this->assertEquals('Doe', $user->last_name);
        $this->assertEquals('john.doe@example.com', $user->getEmailAddress());

        // Verify ExternalIdentity record in database
        $identity = ExternalIdentity::where('issuer', $issuer)->where('subject', $subject)->first();
        $this->assertNotNull($identity);
        $this->assertEquals($user->id, $identity->user_id);
    }

    public function test_external_identity_creation_is_idempotent(): void
    {
        $service = app(ExternalIdentityService::class);

        $issuer = 'https://auth.xoftware.internal';
        $subject = 'usr_concurrency_test';

        // Call multiple times simulating repeated logins or retries
        $user1 = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'Jane',
            'last_name' => 'Doe',
            'email' => 'jane.doe@example.com',
        ]);

        $user2 = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'Jane',
            'last_name' => 'Doe',
            'email' => 'jane.doe@example.com',
        ]);

        $this->assertEquals($user1->id, $user2->id);
        $this->assertEquals(1, ExternalIdentity::where('issuer', $issuer)->where('subject', $subject)->count());
        $this->assertEquals(1, User::count());
    }

    public function test_email_only_external_identity_linking_is_impossible(): void
    {
        $service = app(ExternalIdentityService::class);

        // Pre-create existing local user with email
        $existingUser = new User([
            'first_name' => 'Alice',
            'last_name' => 'Existing',
            'role' => 'staff',
            'status' => 'active',
        ]);
        $existingUser->setEmailAddress('alice.existing@clinic.test');
        $existingUser->password = 'ExistingPassword123!';
        $existingUser->save();

        $issuer = 'https://accounts.google.com';
        $subject = 'google_sub_alice_123';

        // Attempting to login via external provider presenting matching email MUST fail closed
        $this->expectException(AccountLinkingRequiredException::class);
        $this->expectExceptionMessage('An account with this email address already exists');

        try {
            $service->findOrCreateFromExternalIdentity($issuer, $subject, [
                'first_name' => 'Alice',
                'last_name' => 'Attacker',
                'email' => 'alice.existing@clinic.test',
            ]);
        } finally {
            // Assert no identity was linked to existingUser
            $this->assertSame(0, ExternalIdentity::where('issuer', $issuer)->where('subject', $subject)->count());
            $this->assertSame(0, $existingUser->externalIdentities()->count());
        }
    }

    public function test_explicit_linking_requires_authenticated_user_intent(): void
    {
        $service = app(ExternalIdentityService::class);

        // 1. Unpersisted/unauthenticated user cannot link
        $unpersistedUser = new User(['first_name' => 'Ghost']);
        $this->expectException(InvalidArgumentException::class);
        $service->linkAccount($unpersistedUser, 'https://accounts.google.com', 'google_ghost');
    }

    public function test_explicit_linking_attaches_identity_and_prevents_hijacking(): void
    {
        $service = app(ExternalIdentityService::class);

        $alice = new User([
            'first_name' => 'Alice',
            'last_name' => 'Doctor',
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $alice->setEmailAddress('alice.doctor@clinic.test');
        $alice->password = 'DoctorPassword123!';
        $alice->save();

        $issuer = 'https://accounts.google.com';
        $subject = 'google_alice_verified';

        // Explicit link initiated by authenticated user
        $linkedIdentity = $service->linkAccount($alice, $issuer, $subject);
        $this->assertInstanceOf(ExternalIdentity::class, $linkedIdentity);
        $this->assertSame($alice->id, $linkedIdentity->user_id);
        $this->assertSame($issuer, $linkedIdentity->issuer);
        $this->assertSame($subject, $linkedIdentity->subject);

        // Subsequent login via external provider resolves directly to Alice
        $resolvedUser = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'Alice',
            'last_name' => 'Doctor',
            'email' => 'alice.doctor@clinic.test',
        ]);
        $this->assertSame($alice->id, $resolvedUser->id);

        // Attempting to link the same external identity to another user (Bob) must fail
        $bob = new User([
            'first_name' => 'Bob',
            'last_name' => 'Staff',
            'role' => 'staff',
            'status' => 'active',
        ]);
        $bob->setEmailAddress('bob.staff@clinic.test');
        $bob->password = 'StaffPassword123!';
        $bob->save();

        $this->expectException(ExternalIdentityAlreadyLinkedException::class);
        $service->linkAccount($bob, $issuer, $subject);
    }

    public function test_new_passwords_use_argon2id(): void
    {
        $user = new User([
            'first_name' => 'Argon',
            'last_name' => 'User',
            'role' => 'staff',
            'status' => 'active',
        ]);
        $user->setEmailAddress('argon.user@clinic.test');
        $user->password = 'ArgonPassword123!';
        $user->save();

        // Stored password hash must use Argon2id
        $this->assertStringStartsWith('$argon2id$', $user->password);
        $this->assertTrue(Hash::check('ArgonPassword123!', $user->password));
        $this->assertFalse(Hash::needsRehash($user->password));
    }

    public function test_bcrypt_accounts_successfully_migrate_to_argon2id_after_login(): void
    {
        $user = new User([
            'first_name' => 'Bcrypt',
            'last_name' => 'Legacy',
            'role' => 'staff',
            'status' => 'active',
        ]);
        $user->setEmailAddress('legacy.bcrypt@clinic.test');
        // Set raw bcrypt hash
        $legacyBcryptHash = password_hash('LegacyPassword123!', PASSWORD_BCRYPT);
        $user->setRawHashedPassword($legacyBcryptHash);
        $user->save();

        // Verify initial stored password is truly bcrypt
        $this->assertStringStartsWith('$2y$', $user->password);
        $this->assertTrue(Hash::needsRehash($user->password));

        // Authenticate via Laravel Auth
        $authSuccess = Auth::attempt(['id' => $user->id, 'password' => 'LegacyPassword123!']);
        $this->assertTrue($authSuccess, 'Bcrypt user must authenticate successfully.');

        // Refresh user record from database
        $user->refresh();

        // Verify password hash was opportunistically upgraded to Argon2id
        $this->assertStringStartsWith('$argon2id$', $user->password, 'Password must be migrated to Argon2id after login.');
        $this->assertFalse(Hash::needsRehash($user->password), 'Migrated Argon2id password must not need further rehash.');

        // Verify user can immediately authenticate again using migrated Argon2id hash
        $secondAuth = Auth::attempt(['id' => $user->id, 'password' => 'LegacyPassword123!']);
        $this->assertTrue($secondAuth, 'Migrated Argon2id account must authenticate consistently.');
    }

    public function test_octane_configuration_is_present_and_laravel_11_compatible(): void
    {
        $composerJson = json_decode(file_get_contents(base_path('composer.json')), true);

        // Prove octane dependency is in composer.json
        $this->assertArrayHasKey('laravel/octane', $composerJson['require']);
        $this->assertStringStartsWith('^2.', $composerJson['require']['laravel/octane']);

        // Prove octane configuration is loaded and valid
        $this->assertSame('frankenphp', config('octane.server'));
        $this->assertContains(TenantContext::class, config('octane.flush'));
        $this->assertContains(BranchContext::class, config('octane.flush'));
    }

    public function test_sse_remains_safe_under_octane_persistence(): void
    {
        // Simulate active context
        TenantContext::set(new TenantContext(
            tenantId: 10,
            tenantSlug: 'octane-test',
            tenantName: 'Octane Clinic',
            status: 'active',
            userId: 5,
            role: 'admin',
        ));

        BranchContext::set(new BranchContext(
            branchId: 2,
            tenantId: 10,
            branchName: 'Main Branch',
            status: 'active',
            userId: 5,
            role: 'admin',
        ));

        $this->assertNotNull(TenantContext::current());
        $this->assertNotNull(BranchContext::current());

        // Invoke Octane flush listener
        $listener = new FlushContextListener();
        $listener->handle();

        // Verify both contexts are completely flushed to prevent cross-request leakage
        $this->assertNull(TenantContext::current(), 'TenantContext must be null after Octane request termination.');
        $this->assertNull(BranchContext::current(), 'BranchContext must be null after Octane request termination.');
    }

    public function test_searchable_encryption_and_envelope_integrity(): void
    {
        $crypto = app(CryptoService::class);
        $rawEmail = 'secret.patient@domain.org';

        $envelope = $crypto->encryptEnvelope($rawEmail, 'EMAIL_ENC_KEY_V1');
        $this->assertStringContainsString('"alg":"AES-256-GCM"', $envelope);
        $this->assertStringContainsString('"kid":"EMAIL_ENC_KEY_V1"', $envelope);

        $decrypted = $crypto->decryptEnvelope($envelope);
        $this->assertEquals($rawEmail, $decrypted);

        // Test deterministic search HMAC
        $hmac1 = $crypto->computeLookupHmac('secret.patient@domain.org', 'EMAIL_LOOKUP_KEY_V1');
        $hmac2 = $crypto->computeLookupHmac('  SECRET.PATIENT@domain.org ', 'EMAIL_LOOKUP_KEY_V1');
        $this->assertEquals($hmac1, $hmac2); // Canonicalized

        // User lookup
        $user = new User([
            'first_name' => 'Secret',
            'last_name' => 'Patient',
            'role' => 'patient',
        ]);
        $user->setEmailAddress($rawEmail);
        $user->save();

        $found = User::findByEmail('secret.patient@domain.org');
        $this->assertNotNull($found);
        $this->assertEquals($user->id, $found->id);
        $this->assertEquals($rawEmail, $found->getEmailAddress());
    }
}
