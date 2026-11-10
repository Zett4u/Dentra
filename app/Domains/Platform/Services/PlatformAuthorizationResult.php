<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

class PlatformAuthorizationResult
{
    public function __construct(
        private readonly bool $authorized,
        private readonly ?string $capability = null,
        private readonly ?string $role = null,
        private readonly ?string $deploymentUuid = null,
        private readonly ?string $environment = null,
        private readonly ?int $permissionVersion = null,
        private readonly bool $mfaVerified = false,
        private readonly ?string $denialCode = null,
        private readonly ?string $denialReason = null,
        private readonly ?string $grantedAt = null,
    ) {}

    public static function authorized(
        string $capability,
        string $role,
        string $deploymentUuid,
        string $environment,
        int $permissionVersion = 1,
        bool $mfaVerified = true,
        ?string $grantedAt = null
    ): self {
        return new self(
            authorized: true,
            capability: $capability,
            role: $role,
            deploymentUuid: $deploymentUuid,
            environment: $environment,
            permissionVersion: $permissionVersion,
            mfaVerified: $mfaVerified,
            denialCode: null,
            denialReason: null,
            grantedAt: $grantedAt ?? now()->toIso8601String()
        );
    }

    public static function denied(string $code, string $reason): self
    {
        return new self(
            authorized: false,
            capability: null,
            role: null,
            deploymentUuid: null,
            environment: null,
            permissionVersion: null,
            mfaVerified: false,
            denialCode: $code,
            denialReason: $reason,
            grantedAt: null
        );
    }

    public function isAuthorized(): bool
    {
        return $this->authorized;
    }

    public function getCapability(): ?string
    {
        return $this->capability;
    }

    public function getRole(): ?string
    {
        return $this->role;
    }

    public function getDeploymentUuid(): ?string
    {
        return $this->deploymentUuid;
    }

    public function getEnvironment(): ?string
    {
        return $this->environment;
    }

    public function getPermissionVersion(): ?int
    {
        return $this->permissionVersion;
    }

    public function isMfaVerified(): bool
    {
        return $this->mfaVerified;
    }

    public function getDenialCode(): ?string
    {
        return $this->denialCode;
    }

    public function getDenialReason(): ?string
    {
        return $this->denialReason;
    }

    public function getGrantedAt(): ?string
    {
        return $this->grantedAt;
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'authorized' => $this->authorized,
            'capability' => $this->capability,
            'role' => $this->role,
            'deployment_uuid' => $this->deploymentUuid,
            'environment' => $this->environment,
            'permission_version' => $this->permissionVersion,
            'mfa_verified' => $this->mfaVerified,
            'denial_code' => $this->denialCode,
            'denial_reason' => $this->denialReason,
            'granted_at' => $this->grantedAt,
        ];
    }
}

