<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class CreatePlatformOperatorCommand extends Command
{
    protected $signature = 'dentra:platform-operator:create
                            {--email= : The email address of the platform operator}
                            {--name= : The full name of the platform operator}
                            {--password= : Optional password (prompted if omitted)}';

    protected $description = 'Provision or promote a restricted DENTRA Platform Operator with satellite integration capabilities.';

    public function handle(): int
    {
        $email = $this->option('email') ?: $this->ask('Enter operator email address');
        if (empty($email) || ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $this->error('A valid email address is required.');

            return self::FAILURE;
        }

        $user = User::findByEmail($email);
        $name = $this->option('name') ?: ($user ? $user->name : $this->ask('Enter operator full name', 'Platform Operations'));

        $password = $this->option('password');
        if (empty($password) && ! $user) {
            $password = $this->secret('Enter account password (min 10 chars)');
            if (strlen((string) $password) < 10) {
                $this->error('Password must be at least 10 characters long.');

                return self::FAILURE;
            }
        }

        if ($user) {
            $user->is_platform_operator = true;
            if (! empty($password)) {
                $user->password = Hash::make($password);
            }
            $user->save();
            $this->info("User [{$email}] successfully promoted to Platform Operator.");
        } else {
            $user = new User();
            $user->first_name = explode(' ', trim((string) $name))[0] ?? 'Platform';
            $user->last_name = explode(' ', trim((string) $name), 2)[1] ?? 'Operator';
            $user->setEmailAddress($email);
            $user->password = Hash::make($password ?: Str::random(16));
            $user->role = 'system';
            $user->status = 'active';
            $user->is_platform_operator = true;
            $user->save();

            $this->info("Platform Operator [{$email}] successfully created.");
        }

        // Security Audit Log via SecurityAuditService (platform-global: tenant_id = null, valid actor_id)
        try {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'system',
                actorId: (int) $user->id,
                action: 'platform_operator.provisioned',
                tenantId: null,
                resourceType: 'user',
                resourceId: (string) $user->id,
                context: [
                    'email_domain' => explode('@', (string) $email)[1] ?? 'unknown',
                    'provisioned_via' => 'artisan_cli',
                ]
            );
        } catch (\Throwable) {
            // Ignore audit fallback
        }

        $this->warn('SECURITY NOTICE: Platform Operators manage satellite trust and integration health.');
        $this->warn('They do NOT receive access to private patient charts, SOAP notes, clinical attachments, or billing.');

        return self::SUCCESS;
    }
}
