# 02 — Centralized Clinic Sender Identity Resolver

## 1. Architecture Overview
To eliminate persona variance and guarantee that every email sent by DENTRA represents the clinic rather than an individual staff member, a centralized identity resolution subsystem was engineered:

- **DTO**: `App\Domains\Notification\Data\ClinicEmailIdentity`
- **Service**: `App\Domains\Notification\Services\ClinicEmailIdentityResolver`

## 2. ClinicEmailIdentity DTO
Encapsulates all resolved clinic branding and contact attributes:
```php
final class ClinicEmailIdentity
{
    public function __construct(
        public readonly string $clinicName,
        public readonly ?string $branchName,
        public readonly string $senderName,
        public readonly string $senderEmail,
        public readonly ?string $replyToEmail,
        public readonly string $replyToName,
        public readonly ?string $logoUrl = null,
        public readonly ?string $clinicAddress = null,
        public readonly ?string $clinicPhone = null,
    ) {}
}
```

## 3. Resolution Hierarchy & Multi-Tenant Isolation
The `ClinicEmailIdentityResolver::resolve()` method enforces a strict 4-tier precedence:

1. **Tenant Model Resolution**:
   - Accepts `Tenant` model, tenant ID, or resolves from `TenantContext::current()`.
2. **Branch Model Resolution & Strict Isolation**:
   - Accepts `Branch` model, branch ID, or resolves from `BranchContext::current()`.
   - **Enforced Security Rule**: If `$branch->tenant_id !== $tenant->id`, the branch candidate is **immediately dropped/nulled**. Cross-tenant leakage is strictly prevented.
3. **Clinic Name & Sender Display Format**:
   - Resolves tenant name: `$tenant->name`.
   - Safe fallback: `config('app.clinic_name', config('mail.from.name', 'Dentra Dental Clinic'))`.
   - If a valid branch is resolved and is neither `"Main Branch"` nor redundant with the clinic name:
     `senderName = "{$clinicName} — {$branchName}"`
   - Otherwise:
     `senderName = "{$clinicName}"`
4. **Sender Email & Reply-To Routing**:
   - `senderEmail`: Authenticated mailbox `config('mail.from.address', 'dentra@xoftwarex.com')` (never spoofed to avoid SPF/DKIM rejections).
   - `replyToEmail`: Evaluated in order:
     1. Verified branch reply-to email (`$branch->reply_to_email`)
     2. Verified tenant reply-to email (`$tenant->reply_to_email`)
     3. Global fallback (`config('mail.reply_to.address')`)

## 4. Exclusion of Staff and Doctor Personas
- **Staff User Names**: Receptionists, billing officers, and system administrators initiating actions are completely decoupled from email branding. Their IDs are recorded solely in `security_audit_events` and `notification_deliveries.triggered_by_user_id`.
- **Doctor Personas**: The treating dentist's name is strictly formatted as metadata in the appointment schedule details:
  ```php
  'details' => [
      'Schedule' => 'Friday, Nov 27 • 10:00 AM',
      'Dentist' => 'Dr. Clara Bautista',
      'Service' => 'Comprehensive Oral Examination',
  ]
  ```
  The doctor's name never appears in the email sender (`From`), email header, or email signatory (`Warm regards, [Clinic Name]`).
