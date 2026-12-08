<?php

declare(strict_types=1);

namespace App\Domains\Tenant\Services;

use App\Models\Tenant;
use App\Models\TenantMembership;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;

class PwaBrandingService
{
    public const DEFAULT_NAME = 'DENTRA Clinical Platform';

    public const DEFAULT_SHORT_NAME = 'DENTRA';

    public const DEFAULT_DESCRIPTION = 'Multi-Tenant Enterprise Dental Practice Operations, Clinical Records & Queue Management Platform';

    public const DEFAULT_THEME_COLOR = '#122a50';

    public const DEFAULT_BACKGROUND_COLOR = '#ffffff';

    public function __construct(
        private readonly TenantDomainRoutingService $domainService
    ) {}

    /**
     * Resolve origin-bound tenant strictly from custom domain or non-reserved subdomain.
     * NEVER trusts query parameters, request headers, cookies, or active session when a shared origin serves multiple clinics.
     */
    public function resolveOriginTenant(Request $request): ?Tenant
    {
        $host = strtolower(trim(explode(':', $request->getHost())[0]));
        if ($host === '' || $this->domainService->isAppDomain($host) || $this->domainService->isCorporateDomain($host)) {
            return null;
        }

        $customDomainTenant = Tenant::where('custom_domain', $host)
            ->where('status', '!=', 'closed')
            ->first();

        if ($customDomainTenant) {
            return $customDomainTenant;
        }

        $subdomain = $this->domainService->extractSubdomain($host);
        if ($subdomain !== null) {
            return Tenant::where('slug', $subdomain)
                ->where('status', '!=', 'closed')
                ->first();
        }

        return null;
    }

    /**
     * Resolve the clinic tenant for PWA manifest/meta:
     * 1. Dedicated clinic custom domain or subdomain (even when signed out).
     * 2. Authenticated shared-origin session tenant (never query parameters or unverified headers).
     */
    public function resolveManifestTenant(Request $request): ?Tenant
    {
        $originTenant = $this->resolveOriginTenant($request);
        if ($originTenant !== null) {
            return $originTenant;
        }

        $host = strtolower(trim(explode(':', $request->getHost())[0]));
        if (
            $host !== ''
            && $this->domainService->isCorporateDomain($host)
            && ! ($request->is('app') || $request->is('app/*') || $request->is('manifest.webmanifest'))
        ) {
            return null;
        }

        $user = Auth::user();
        if (! $user) {
            return null;
        }

        $tenantId = $request->hasSession()
            ? (int) $request->session()->get('active_tenant_id', 0)
            : 0;

        if ($tenantId > 0) {
            $authorized = $user->isPlatformOperator()
                || TenantMembership::where('tenant_id', $tenantId)
                    ->where('user_id', (int) $user->id)
                    ->where('status', 'active')
                    ->exists();

            if ($authorized) {
                return Tenant::where('id', $tenantId)
                    ->where('status', '!=', 'closed')
                    ->first();
            }
        }

        $fallbackTenantId = (int) TenantMembership::where('user_id', (int) $user->id)
            ->where('status', 'active')
            ->value('tenant_id');

        if ($fallbackTenantId <= 0) {
            return null;
        }

        return Tenant::where('id', $fallbackTenantId)
            ->where('status', '!=', 'closed')
            ->first();
    }

    /**
     * Build a W3C Web App Manifest payload safe for the request origin/session.
     *
     * @return array<string, mixed>
     */
    public function buildManifest(Request $request): array
    {
        $tenant = $this->resolveManifestTenant($request);
        if ($tenant !== null) {
            $tenant = $this->ensureTenantPwaIcons($tenant);
        }
        $isTenantBranded = $tenant !== null;

        $name = $isTenantBranded ? $this->sanitizeClinicName((string) $tenant->name) : self::DEFAULT_NAME;
        $shortName = $isTenantBranded ? $this->resolveShortName($tenant) : self::DEFAULT_SHORT_NAME;
        $themeColor = $isTenantBranded ? $this->resolveThemeColor($tenant) : self::DEFAULT_THEME_COLOR;
        $icons = $isTenantBranded ? $this->resolveTenantManifestIcons($tenant) : $this->defaultManifestIcons();
        $shortcutIcon = $icons[0]['src'] ?? '/images/pwa/icon-192.png';

        $description = $isTenantBranded
            ? "{$name} clinical workspace & patient care portal powered by DENTRA"
            : self::DEFAULT_DESCRIPTION;

        return [
            'id' => '/',
            'name' => $name,
            'short_name' => $shortName,
            'description' => $description,
            'start_url' => '/app',
            'scope' => '/',
            'display' => 'standalone',
            'display_override' => ['standalone', 'minimal-ui'],
            'background_color' => self::DEFAULT_BACKGROUND_COLOR,
            'theme_color' => $themeColor,
            'orientation' => 'any',
            'icons' => $icons,
            'related_applications' => [
                [
                    'platform' => 'webapp',
                    'url' => rtrim($request->getSchemeAndHttpHost(), '/').'/manifest.webmanifest',
                    'id' => '/',
                ],
            ],
            'prefer_related_applications' => false,
            'shortcuts' => [
                [
                    'name' => 'Dashboard',
                    'short_name' => 'Home',
                    'description' => 'Open clinic workspace home',
                    'url' => '/app/home',
                    'icons' => [['src' => $shortcutIcon, 'sizes' => '192x192', 'type' => 'image/png']],
                ],
                [
                    'name' => 'Appointments',
                    'short_name' => 'Calendar',
                    'description' => 'View clinic schedule and appointments',
                    'url' => '/app/calendar',
                    'icons' => [['src' => $shortcutIcon, 'sizes' => '192x192', 'type' => 'image/png']],
                ],
                [
                    'name' => 'Patients',
                    'short_name' => 'Patients',
                    'description' => 'Open patient registry and charts',
                    'url' => '/app/patients',
                    'icons' => [['src' => $shortcutIcon, 'sizes' => '192x192', 'type' => 'image/png']],
                ],
                [
                    'name' => 'Notifications',
                    'short_name' => 'Alerts',
                    'description' => 'View notifications and action items',
                    'url' => '/app/notifications',
                    'icons' => [['src' => $shortcutIcon, 'sizes' => '192x192', 'type' => 'image/png']],
                ],
            ],
        ];
    }

    /**
     * Resolve safe HTML <head> PWA tags matching the current origin or active session tenant.
     *
     * @return array{name: string, short_name: string, theme_color: string, apple_touch_icon: string, origin_branded: bool}
     */
    public function resolveHeadMeta(Request $request): array
    {
        $tenant = $this->resolveManifestTenant($request);
        if (! $tenant) {
            return [
                'name' => self::DEFAULT_NAME,
                'short_name' => self::DEFAULT_SHORT_NAME,
                'theme_color' => self::DEFAULT_THEME_COLOR,
                'apple_touch_icon' => '/images/pwa/apple-touch-icon.png',
                'origin_branded' => false,
            ];
        }

        $tenant = $this->ensureTenantPwaIcons($tenant);
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $appleUrl = '/images/pwa/apple-touch-icon.png';
        $applePath = $prefs['pwa_apple_icon_path'] ?? null;
        if (is_string($applePath) && str_starts_with($applePath, "tenant_branding/{$tenant->id}/") && Storage::disk('public')->exists($applePath)) {
            $appleUrl = Storage::disk('public')->url($applePath);
        } elseif (! empty($prefs['logo_url']) && is_string($prefs['logo_url'])) {
            $appleUrl = $prefs['logo_url'];
        }

        return [
            'name' => $this->sanitizeClinicName((string) $tenant->name),
            'short_name' => $this->resolveShortName($tenant),
            'theme_color' => $this->resolveThemeColor($tenant),
            'apple_touch_icon' => $appleUrl,
            'origin_branded' => true,
        ];
    }

    /**
     * Resolve a same-origin relative Web Push icon path strictly scoped to this clinic's uploaded branding,
     * returning null when the clinic has not configured a custom logo.
     */
    public function resolvePushNotificationIcon(Tenant $tenant): ?string
    {
        $tenant = $this->ensureTenantPwaIcons($tenant);
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];

        foreach (['pwa_icon_192_path', 'logo_path'] as $key) {
            $relPath = $prefs[$key] ?? null;
            if (
                ! is_string($relPath)
                || ! str_starts_with($relPath, "tenant_branding/{$tenant->id}/")
                || str_contains($relPath, '..')
                || ! Storage::disk('public')->exists($relPath)
            ) {
                continue;
            }

            $parsedPath = parse_url(Storage::disk('public')->url($relPath), PHP_URL_PATH);

            return is_string($parsedPath) && str_starts_with($parsedPath, '/storage/')
                ? $parsedPath
                : '/storage/'.ltrim($relPath, '/');
        }

        return null;
    }

    /**
     * Generate compliant square 192x192, 512x512, and 180x180 Apple touch PNG assets on clinic logo upload.
     *
     * @return array<string, string>
     */
    public function generateTenantPwaIcons(int $tenantId, string $sourceAbsolutePath): array
    {
        if (! extension_loaded('gd') || ! is_file($sourceAbsolutePath)) {
            return [];
        }

        $info = @getimagesize($sourceAbsolutePath);
        if ($info === false || ! isset($info[2])) {
            return [];
        }

        $src = match ($info[2]) {
            IMAGETYPE_PNG => @imagecreatefrompng($sourceAbsolutePath),
            IMAGETYPE_JPEG => @imagecreatefromjpeg($sourceAbsolutePath),
            IMAGETYPE_WEBP => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($sourceAbsolutePath) : false,
            default => false,
        };

        if (! $src) {
            return [];
        }

        $sw = imagesx($src);
        $sh = imagesy($src);
        if ($sw <= 0 || $sh <= 0) {
            imagedestroy($src);

            return [];
        }

        $dir = "tenant_branding/{$tenantId}";
        $stamp = time();
        $targets = [
            'pwa_icon_192_path' => ["{$dir}/pwa_192_{$stamp}.png", 192, 0.84, [255, 255, 255]],
            'pwa_icon_512_path' => ["{$dir}/pwa_512_{$stamp}.png", 512, 0.84, [255, 255, 255]],
            'pwa_apple_icon_path' => ["{$dir}/pwa_apple_180_{$stamp}.png", 180, 0.82, [255, 255, 255]],
        ];

        $storedPaths = [
            'brand_primary_color' => $this->extractLogoBrandColor($src, $sw, $sh),
        ];
        foreach ($targets as $key => [$relPath, $size, $fill, $bgRgb]) {
            $dst = imagecreatetruecolor($size, $size);
            imagesavealpha($dst, true);
            $bg = imagecolorallocate($dst, $bgRgb[0], $bgRgb[1], $bgRgb[2]);
            imagefilledrectangle($dst, 0, 0, $size, $size, $bg);
            imagealphablending($dst, true);

            $maxDim = (int) round($size * $fill);
            $scale = min($maxDim / $sw, $maxDim / $sh);
            $dw = max(1, (int) round($sw * $scale));
            $dh = max(1, (int) round($sh * $scale));
            $dx = (int) round(($size - $dw) / 2);
            $dy = (int) round(($size - $dh) / 2);

            imagecopyresampled($dst, $src, $dx, $dy, 0, 0, $dw, $dh, $sw, $sh);
            ob_start();
            imagepng($dst, null, 9);
            $binary = (string) ob_get_clean();
            imagedestroy($dst);

            if ($binary !== '' && Storage::disk('public')->put($relPath, $binary)) {
                $storedPaths[$key] = $relPath;
            }
        }

        imagedestroy($src);

        return $storedPaths;
    }

    /**
     * Extract dominant non-white, non-transparent brand hex color from uploaded logo icon.
     */
    private function extractLogoBrandColor(\GdImage $src, int $width, int $height): string
    {
        $steps = 32;
        $buckets = [];

        for ($gx = 0; $gx < $steps; $gx++) {
            $x = (int) min($width - 1, floor(($gx + 0.5) * $width / $steps));
            for ($gy = 0; $gy < $steps; $gy++) {
                $y = (int) min($height - 1, floor(($gy + 0.5) * $height / $steps));
                $rgba = imagecolorsforindex($src, imagecolorat($src, $x, $y));
                if (($rgba['alpha'] ?? 127) >= 96) {
                    continue;
                }

                $r = (int) $rgba['red'];
                $g = (int) $rgba['green'];
                $b = (int) $rgba['blue'];

                // Skip near-white canvas backgrounds and extreme blacks unless needed
                if (($r > 235 && $g > 235 && $b > 235) || ($r < 18 && $g < 18 && $b < 18)) {
                    continue;
                }

                $max = max($r, $g, $b);
                $min = min($r, $g, $b);
                $weight = 24 + ($max - $min);
                $key = ($r >> 3).':'.($g >> 3).':'.($b >> 3);

                if (! isset($buckets[$key])) {
                    $buckets[$key] = ['w' => 0, 'r' => 0, 'g' => 0, 'b' => 0, 'n' => 0];
                }
                $buckets[$key]['w'] += $weight;
                $buckets[$key]['r'] += $r;
                $buckets[$key]['g'] += $g;
                $buckets[$key]['b'] += $b;
                $buckets[$key]['n']++;
            }
        }

        if ($buckets === []) {
            return self::DEFAULT_THEME_COLOR;
        }

        usort($buckets, fn (array $a, array $b): int => $b['w'] <=> $a['w']);
        $top = $buckets[0];
        $n = max(1, (int) $top['n']);

        return sprintf('#%02x%02x%02x', (int) round($top['r'] / $n), (int) round($top['g'] / $n), (int) round($top['b'] / $n));
    }

    public function cleanupTenantPwaIcons(int $tenantId, array $prefs): void
    {
        foreach (['pwa_icon_192_path', 'pwa_icon_512_path', 'pwa_apple_icon_path'] as $key) {
            $path = $prefs[$key] ?? null;
            if (
                is_string($path)
                && str_starts_with($path, "tenant_branding/{$tenantId}/")
                && Storage::disk('public')->exists($path)
            ) {
                Storage::disk('public')->delete($path);
            }
        }
    }

    /**
     * @return array<int, array<string, string>>
     */
    private function defaultManifestIcons(): array
    {
        return [
            [
                'src' => '/images/pwa/icon-192.png',
                'sizes' => '192x192',
                'type' => 'image/png',
                'purpose' => 'any',
            ],
            [
                'src' => '/images/pwa/icon-512.png',
                'sizes' => '512x512',
                'type' => 'image/png',
                'purpose' => 'any',
            ],
            [
                'src' => '/images/pwa/icon-maskable-512.png',
                'sizes' => '512x512',
                'type' => 'image/png',
                'purpose' => 'maskable',
            ],
            [
                'src' => '/images/pwa/favicon-48x48.png',
                'sizes' => '48x48',
                'type' => 'image/png',
                'purpose' => 'any',
            ],
        ];
    }

    /**
     * Lazily generate missing square PWA icons from a clinic's pre-existing logo_path.
     */
    public function ensureTenantPwaIcons(Tenant $tenant): Tenant
    {
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $logoPath = $prefs['logo_path'] ?? null;
        if (! is_string($logoPath) || ! str_starts_with($logoPath, "tenant_branding/{$tenant->id}/")) {
            return $tenant;
        }

        $p192 = $prefs['pwa_icon_192_path'] ?? null;
        $p512 = $prefs['pwa_icon_512_path'] ?? null;
        $pApple = $prefs['pwa_apple_icon_path'] ?? null;
        $color = $prefs['brand_primary_color'] ?? null;
        if (
            is_string($p192) && Storage::disk('public')->exists($p192)
            && is_string($p512) && Storage::disk('public')->exists($p512)
            && is_string($pApple) && Storage::disk('public')->exists($pApple)
            && is_string($color) && preg_match('/^#[0-9a-fA-F]{6}$/', $color) === 1
        ) {
            return $tenant;
        }

        if (! Storage::disk('public')->exists($logoPath)) {
            return $tenant;
        }

        $this->cleanupTenantPwaIcons((int) $tenant->id, $prefs);
        $generated = $this->generateTenantPwaIcons((int) $tenant->id, Storage::disk('public')->path($logoPath));
        if (! empty($generated)) {
            $tenant->clinical_preferences = array_merge($prefs, $generated);
            $tenant->save();
        }

        return $tenant;
    }

    /**
     * @return array<int, array<string, string>>
     */
    private function resolveTenantManifestIcons(Tenant $tenant): array
    {
        $tenant = $this->ensureTenantPwaIcons($tenant);
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $icons = [];

        $p192 = $prefs['pwa_icon_192_path'] ?? null;
        if (is_string($p192) && str_starts_with($p192, "tenant_branding/{$tenant->id}/") && Storage::disk('public')->exists($p192)) {
            $icons[] = [
                'src' => Storage::disk('public')->url($p192),
                'sizes' => '192x192',
                'type' => 'image/png',
                'purpose' => 'any',
            ];
        }

        $p512 = $prefs['pwa_icon_512_path'] ?? null;
        if (is_string($p512) && str_starts_with($p512, "tenant_branding/{$tenant->id}/") && Storage::disk('public')->exists($p512)) {
            $icons[] = [
                'src' => Storage::disk('public')->url($p512),
                'sizes' => '512x512',
                'type' => 'image/png',
                'purpose' => 'any',
            ];
            $icons[] = [
                'src' => Storage::disk('public')->url($p512),
                'sizes' => '512x512',
                'type' => 'image/png',
                'purpose' => 'maskable',
            ];
        }

        return ! empty($icons) ? $icons : $this->defaultManifestIcons();
    }

    public function sanitizeClinicName(string $raw): string
    {
        $cleaned = preg_replace('/[\x00-\x1F\x7F]/', '', $raw) ?? '';
        $cleaned = trim((string) preg_replace('/\s+/', ' ', $cleaned));

        if ($cleaned === '') {
            return self::DEFAULT_NAME;
        }

        return mb_substr($cleaned, 0, 60);
    }

    public function resolveShortName(Tenant $tenant): string
    {
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $custom = $prefs['short_name'] ?? null;
        if (is_string($custom)) {
            $cleanCustom = trim((string) preg_replace('/[\x00-\x1F\x7F]/', '', $custom));
            if ($cleanCustom !== '') {
                return mb_substr($cleanCustom, 0, 16);
            }
        }

        $name = $this->sanitizeClinicName((string) $tenant->name);
        if (mb_strlen($name) <= 15) {
            return $name;
        }

        $firstWord = explode(' ', $name)[0] ?? self::DEFAULT_SHORT_NAME;

        return mb_strlen($firstWord) >= 2 && mb_strlen($firstWord) <= 15
            ? $firstWord
            : mb_substr($name, 0, 15);
    }

    public function resolveThemeColor(Tenant $tenant): string
    {
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $candidate = $prefs['brand_primary_color'] ?? null;

        if (is_string($candidate) && preg_match('/^#[0-9a-fA-F]{6}$/', trim($candidate)) === 1) {
            return strtolower(trim($candidate));
        }

        return self::DEFAULT_THEME_COLOR;
    }
}
