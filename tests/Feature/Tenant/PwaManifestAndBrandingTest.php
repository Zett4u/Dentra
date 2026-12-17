<?php

declare(strict_types=1);

namespace Tests\Feature\Tenant;

use App\Domains\Tenant\Services\PwaBrandingService;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PwaManifestAndBrandingTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA;

    private User $ownerA;

    private User $staffA;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('public');

        $this->tenantA = Tenant::create([
            'name' => 'Aurora Dental Care',
            'slug' => 'aurora-care',
            'status' => 'active',
            'custom_domain' => 'portal.auroradental.test',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'clinical_preferences' => [
                'short_name' => 'AuroraDental',
                'brand_primary_color' => '#0f766e',
            ],
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Bayside Orthodontics',
            'slug' => 'bayside-ortho',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'clinical_preferences' => [
                'short_name' => 'Bayside',
                'brand_primary_color' => '#1e3a8a',
            ],
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main',
            'slug' => 'main-aurora',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->ownerA = $this->createClinicUser('Owner', 'Aurora', 'admin', $this->tenantA->id, 'org_owner', $this->branchA->id);
        $this->staffA = $this->createClinicUser('Staff', 'Aurora', 'staff', $this->tenantA->id, 'staff', $this->branchA->id);
    }

    public function test_pwa_icon_assets_and_static_manifest_exist_with_valid_dimensions_and_branding(): void
    {
        $staticManifest = json_decode((string) file_get_contents(public_path('manifest.json')), true);
        $this->assertIsArray($staticManifest);
        $this->assertSame('DENTRA Clinical Platform', $staticManifest['name']);
        $this->assertSame('DENTRA', $staticManifest['short_name']);
        $this->assertSame('/app', $staticManifest['start_url']);
        $this->assertSame('/', $staticManifest['scope']);
        $this->assertSame('standalone', $staticManifest['display']);
        $this->assertStringNotContainsString('Dominguez', (string) json_encode($staticManifest));

        $expectedDimensions = [
            'images/pwa/icon-192.png' => [192, 192],
            'images/pwa/icon-512.png' => [512, 512],
            'images/pwa/icon-maskable-512.png' => [512, 512],
            'images/pwa/apple-touch-icon.png' => [180, 180],
            'images/pwa/favicon-32x32.png' => [32, 32],
            'images/pwa/favicon-16x16.png' => [16, 16],
        ];

        foreach ($expectedDimensions as $relPath => [$expectedW, $expectedH]) {
            $fullPath = public_path($relPath);
            $this->assertFileExists($fullPath);
            $info = getimagesize($fullPath);
            $this->assertIsArray($info);
            $this->assertSame($expectedW, $info[0]);
            $this->assertSame($expectedH, $info[1]);
            $this->assertSame(IMAGETYPE_PNG, $info[2]);
        }

        $svgPath = public_path('images/pwa/dentra-icon.svg');
        $this->assertFileExists($svgPath);
        $svgContent = (string) file_get_contents($svgPath);
        $this->assertStringContainsString('<svg', $svgContent);
        $this->assertStringNotContainsString('<script', strtolower($svgContent));
        $this->assertFileExists(public_path('favicon.ico'));
    }

    public function test_shared_origin_uses_dentra_identity_when_guest_and_active_clinic_branding_when_signed_in(): void
    {
        // Unauthenticated shared origin keeps canonical DENTRA platform identity
        $guestRes = $this->get('http://clinicstaging.xoftwarex.com/manifest.webmanifest');
        $guestRes->assertOk();
        $this->assertStringContainsString('application/manifest+json', (string) $guestRes->headers->get('Content-Type'));
        $guestJson = $guestRes->json();
        $this->assertSame(PwaBrandingService::DEFAULT_NAME, $guestJson['name']);
        $this->assertSame(PwaBrandingService::DEFAULT_SHORT_NAME, $guestJson['short_name']);
        $this->assertSame('#122a50', $guestJson['theme_color']);
        $this->assertSame('/app', $guestJson['start_url']);
        $this->assertStringNotContainsString('Aurora', (string) json_encode($guestJson));

        // Signed-in clinic user on shared origin receives their own active clinic branding (ignoring spoofed ?tenant= query)
        $authRes = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->get('http://clinicstaging.xoftwarex.com/manifest.webmanifest?tenant=bayside-ortho');

        $authRes->assertOk();
        $authJson = $authRes->json();
        $this->assertSame('Aurora Dental Care', $authJson['name']);
        $this->assertSame('AuroraDental', $authJson['short_name']);
        $this->assertSame('#0f766e', $authJson['theme_color']);
        $this->assertStringNotContainsString('Bayside', (string) json_encode($authJson));
    }

    public function test_dedicated_clinic_subdomain_and_custom_domain_serve_isolated_clinic_branding(): void
    {
        // Subdomain A
        $resA = $this->get('http://aurora-care.clinicstaging.xoftwarex.com/manifest.webmanifest');
        $resA->assertOk()
            ->assertJson([
                'name' => 'Aurora Dental Care',
                'short_name' => 'AuroraDental',
                'theme_color' => '#0f766e',
                'background_color' => '#ffffff',
                'start_url' => '/app',
                'scope' => '/',
                'display' => 'standalone',
            ]);
        $this->assertStringNotContainsString('Bayside', (string) $resA->getContent());

        // Custom Domain A
        $resCustom = $this->get('http://portal.auroradental.test/manifest.webmanifest');
        $resCustom->assertOk()->assertJsonPath('name', 'Aurora Dental Care');

        // Subdomain B receives strictly Clinic B branding
        $resB = $this->get('http://bayside-ortho.clinicstaging.xoftwarex.com/manifest.webmanifest');
        $resB->assertOk()
            ->assertJson([
                'name' => 'Bayside Orthodontics',
                'short_name' => 'Bayside',
                'theme_color' => '#1e3a8a',
            ]);
        $this->assertStringNotContainsString('Aurora', (string) $resB->getContent());

        // Query param on shared domain cannot spoof tenant branding (returns DENTRA fallback)
        $resSpoof = $this->get('http://clinicstaging.xoftwarex.com/manifest.webmanifest?tenant=aurora-care');
        $resSpoof->assertOk()
            ->assertJson([
                'name' => PwaBrandingService::DEFAULT_NAME,
                'short_name' => PwaBrandingService::DEFAULT_SHORT_NAME,
                'theme_color' => '#122a50',
            ]);

        // Unknown subdomain fails closed (404) without leaking any tenant branding
        $resUnknown = $this->get('http://unknown-clinic.clinicstaging.xoftwarex.com/manifest.webmanifest?tenant=aurora-care');
        $resUnknown->assertNotFound();
        $this->assertStringNotContainsString('Aurora', (string) $resUnknown->getContent());

        // HTML head on custom domain reflects clinic theme color & short title
        $loginHtml = $this->get('http://portal.auroradental.test/login');
        $loginHtml->assertOk();
        $html = (string) $loginHtml->getContent();
        $this->assertStringContainsString('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">', $html);
        $this->assertStringContainsString('<meta name="theme-color" content="#0f766e">', $html);
        $this->assertStringContainsString('<meta name="apple-mobile-web-app-title" content="AuroraDental">', $html);
        $this->assertStringContainsString('dentra-boot-splash', $html);
    }

    public function test_clinic_branding_upload_generates_square_pwa_icons_and_blocks_unauthorized_staff(): void
    {
        // Create solid teal (#0d9488) PNG logo to test automatic logo-based theme color extraction
        $img = imagecreatetruecolor(300, 300);
        $teal = imagecolorallocate($img, 13, 148, 136);
        imagefilledrectangle($img, 0, 0, 299, 299, $teal);
        ob_start();
        imagepng($img);
        $rawPng = (string) ob_get_clean();
        imagedestroy($img);
        $pngFile = UploadedFile::fake()->createWithContent('clinic-logo.png', $rawPng);

        // Regular staff cannot update clinic logo or preferences
        $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->postJson('/app/foundation/clinic-branding', ['logo' => $pngFile])
            ->assertStatus(403);

        $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->postJson('/app/foundation/preferences', [
                'short_name' => 'Hijacked',
            ])
            ->assertStatus(403);

        // Authorized org_owner uploads logo -> generates tenant PWA 192/512/180 PNG derivatives + extracts dominant color
        $uploadRes = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->postJson('/app/foundation/clinic-branding', ['logo' => $pngFile]);
        $uploadRes->assertOk()->assertJson(['success' => true]);

        $freshA = $this->tenantA->fresh();
        $prefs = $freshA->clinical_preferences;
        $this->assertNotEmpty($prefs['pwa_icon_192_path'] ?? null);
        $this->assertNotEmpty($prefs['pwa_icon_512_path'] ?? null);
        $this->assertNotEmpty($prefs['pwa_apple_icon_path'] ?? null);
        $this->assertSame('#0d9488', $prefs['brand_primary_color'] ?? null);
        Storage::disk('public')->assertExists($prefs['pwa_icon_192_path']);
        Storage::disk('public')->assertExists($prefs['pwa_icon_512_path']);
        Storage::disk('public')->assertExists($prefs['pwa_apple_icon_path']);

        // Also test dynamic name & icon on shared origin manifest
        $manifestA = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->get('http://clinicstaging.xoftwarex.com/manifest.webmanifest')
            ->json();
        $this->assertStringContainsString('pwa_192_', (string) ($manifestA['icons'][0]['src'] ?? ''));
        $this->assertSame('#0d9488', $manifestA['theme_color']);

        // Shared-origin app reload renders the signed-in clinic's icon, color, and name in #dentra-boot-splash and favicon
        $appHtml = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->get('http://clinicstaging.xoftwarex.com/app/settings/app')
            ->assertOk()
            ->getContent();
        $this->assertStringContainsString('pwa_apple_', $appHtml);
        $this->assertStringContainsString('color:#0d9488;', $appHtml);
        $this->assertStringContainsString('Aurora', $appHtml);

        // Pre-existing uploaded logo without PWA derivatives is backfilled lazily
        $this->tenantA->refresh();
        $stalePrefs = $this->tenantA->clinical_preferences ?? [];
        Storage::disk('public')->delete([
            $prefs['pwa_icon_192_path'],
            $prefs['pwa_icon_512_path'],
            $prefs['pwa_apple_icon_path'],
        ]);
        unset($stalePrefs['pwa_icon_192_path'], $stalePrefs['pwa_icon_512_path'], $stalePrefs['pwa_apple_icon_path'], $stalePrefs['brand_primary_color']);
        $this->tenantA->update(['clinical_preferences' => $stalePrefs]);
        $backfilled = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->get('http://clinicstaging.xoftwarex.com/manifest.webmanifest')
            ->json();
        $this->assertStringContainsString('pwa_192_', (string) ($backfilled['icons'][0]['src'] ?? ''));
        $this->assertSame('#0d9488', $backfilled['theme_color']);
        $backfilledPrefs = $this->tenantA->fresh()->clinical_preferences;

        // Removing logo cleans up generated PWA derivatives and falls back cleanly
        $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->deleteJson('/app/foundation/clinic-branding')
            ->assertOk();

        Storage::disk('public')->assertMissing($backfilledPrefs['pwa_icon_192_path']);
        $manifestFallback = $this->get('http://aurora-care.clinicstaging.xoftwarex.com/manifest.webmanifest')->json();
        $this->assertSame('/images/pwa/icon-192.png', $manifestFallback['icons'][0]['src'] ?? null);
        $this->assertSame('#122a50', $manifestFallback['theme_color']);
    }

    public function test_install_settings_page_requires_auth_and_renders_for_all_active_clinic_roles(): void
    {
        $this->get('/app/settings/app')->assertRedirect('/login');

        $staffRes = $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->get('/app/settings/app');

        $staffRes->assertOk();
        $staffRes->assertInertia(fn ($page) => $page->component('App/InstallSettings'));
    }

    private function createClinicUser(
        string $first,
        string $last,
        string $role,
        int $tenantId,
        string $tenantRole,
        int $branchId
    ): User {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => strtolower("{$first}.{$last}.".uniqid()).'@dentra-pwa.test',
            'password' => bcrypt('SecretPassword123!'),
            'role' => $role,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantId,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'user_id' => $user->id,
            'role' => $tenantRole === 'org_owner' ? 'branch_admin' : $tenantRole,
            'status' => 'active',
        ]);

        return $user;
    }
}
