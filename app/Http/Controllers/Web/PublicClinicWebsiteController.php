<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Tenant\Services\TenantDomainRoutingService;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\ProcedureTemplate;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class PublicClinicWebsiteController extends Controller
{
    public function __construct(
        private readonly TenantDomainRoutingService $domainService
    ) {}

    /**
     * Display the dynamic public website for an individual clinic.
     */
    public function show(Request $request, ?string $slug = null): Response
    {
        $tenant = $request->attributes->get('domain_tenant')
            ?? $this->domainService->resolveTenantFromRequest($request);

        if (! $tenant || $tenant->isClosed()) {
            abort(404, 'CLINIC_NOT_FOUND');
        }

        $tenantId = (int) $tenant->id;

        // 1. Fetch Active Branches
        $branches = Branch::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->orderBy('id')
            ->get(['id', 'name', 'slug', 'address', 'phone', 'reply_to_email', 'operating_hours'])
            ->map(fn (Branch $b) => [
                'id' => (int) $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'address' => $b->address ?? 'Main Clinic Location',
                'phone' => $b->phone ?? 'Contact Reception',
                'reply_to_email' => $b->reply_to_email ?? $tenant->reply_to_email,
                'operating_hours' => $b->operating_hours ?? 'Mon–Sat: 9:00 AM – 6:00 PM',
            ]);

        // 2. Fetch Verified Attending Dentists
        $doctorMemberships = TenantMembership::where('tenant_id', $tenantId)
            ->where('role', 'doctor')
            ->where('status', 'active')
            ->with(['user'])
            ->get();

        $doctorUserIds = $doctorMemberships->pluck('user_id')->all();
        $dentistProfiles = DentistProfile::where('tenant_id', $tenantId)
            ->whereIn('user_id', $doctorUserIds)
            ->get()
            ->keyBy('user_id');

        $dentists = $doctorMemberships->map(function (TenantMembership $m) use ($dentistProfiles) {
            $user = $m->user;
            $profile = $dentistProfiles->get($m->user_id);

            return [
                'id' => (int) $user->id,
                'name' => User::formatDoctorName($user, 'Attending Dentist'),
                'specialization' => $profile?->specialization ?? 'General Dentistry',
                'prc_license_number' => $profile?->prc_license_number ? 'PRC Verified' : 'Licensed Practitioner',
                'bio' => $profile?->bio ?? 'Dedicated to compassionate, evidence-based dental aesthetics and comprehensive oral health care.',
            ];
        });

        // 3. Fetch Featured Services and Procedure Templates
        $services = ProcedureTemplate::where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->take(12)
            ->get(['id', 'trigger_keyword', 'finding_text', 'default_fee', 'clinical_summary'])
            ->map(fn (ProcedureTemplate $p) => [
                'id' => (int) $p->id,
                'name' => $p->trigger_keyword,
                'category' => 'Dental Care',
                'description' => $p->clinical_summary ?: ($p->finding_text ?: 'Professional diagnostic and clinical restorative care.'),
                'price' => $p->default_fee ? '₱' . number_format((float) $p->default_fee, 2) : 'Consultation Required',
                'duration' => '45 mins',
            ]);

        // 4. Fetch Treatment Packages (if configured)
        $packages = ClinicPackage::where('tenant_id', $tenantId)
            ->where('status', 'ACTIVE')
            ->take(6)
            ->get(['id', 'package_name', 'contract_amount', 'payment_type'])
            ->map(fn (ClinicPackage $pkg) => [
                'id' => (int) $pkg->id,
                'name' => $pkg->package_name,
                'description' => $pkg->payment_type ? "Structured {$pkg->payment_type} Care Plan" : 'Comprehensive Care Package',
                'price' => '₱' . number_format((float) $pkg->contract_amount, 2),
                'sessions_count' => 1,
            ]);

        $prefs = (array) ($tenant->clinical_preferences ?? []);
        $branding = [
            'name' => $tenant->name,
            'slug' => $tenant->slug,
            'logo_url' => $tenant->logo_url,
            'headline' => $prefs['public_headline'] ?? "Compassionate, World-Class Dental Care at {$tenant->name}",
            'about' => $prefs['public_about'] ?? "At {$tenant->name}, our team of verified dental specialists is dedicated to personalized oral health, restorative excellence, and lasting smile transformations.",
            'primary_phone' => $branches->first()['phone'] ?? 'Contact clinic reception',
            'contact_email' => $tenant->reply_to_email ?? 'info@' . $this->domainService->getBaseDomain(),
        ];

        return Inertia::render('Public/ClinicWebsite', [
            'clinic' => $branding,
            'branches' => $branches,
            'dentists' => $dentists,
            'services' => $services,
            'packages' => $packages,
            'corporateHomeUrl' => $this->domainService->buildCorporateUrl(),
            'appLoginUrl' => $this->domainService->buildAppUrl('/login?clinic=' . urlencode($tenant->slug)),
        ]);
    }

    /**
     * Public appointment request submission with double-booking safety and tenant isolation.
     */
    public function book(Request $request, ?string $slug = null): JsonResponse
    {
        $tenant = $request->attributes->get('domain_tenant')
            ?? $this->domainService->resolveTenantFromRequest($request);

        if (! $tenant || $tenant->isClosed()) {
            return response()->json([
                'error' => 'CLINIC_NOT_FOUND',
                'message' => 'The requested clinic is unavailable for booking.',
            ], 404);
        }

        $tenantId = (int) $tenant->id;

        $validated = $request->validate([
            'branch_id' => ['required', 'integer'],
            'dentist_user_id' => ['nullable', 'integer'],
            'procedure_id' => ['nullable', 'integer'],
            'first_name' => ['required', 'string', 'max:80'],
            'last_name' => ['required', 'string', 'max:80'],
            'email' => ['required', 'email', 'max:150'],
            'phone' => ['required', 'string', 'max:30'],
            'appointment_day' => ['required', 'date_format:Y-m-d', 'after_or_equal:today'],
            'preferred_time' => ['nullable', 'string', 'max:20'],
            'chief_complaint' => ['nullable', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($validated, $tenant, $tenantId, $request) {
            // 1. Verify Branch belongs strictly to this Tenant
            $branch = Branch::where('tenant_id', $tenantId)
                ->where('id', $validated['branch_id'])
                ->where('status', 'active')
                ->first();

            if (! $branch) {
                return response()->json([
                    'error' => 'INVALID_BRANCH',
                    'message' => 'The selected branch does not belong to this clinic.',
                ], 422);
            }

            // 2. Verify Dentist (if selected) belongs strictly to this Tenant
            $dentistUserId = null;
            if (! empty($validated['dentist_user_id'])) {
                $isMember = TenantMembership::where('tenant_id', $tenantId)
                    ->where('user_id', $validated['dentist_user_id'])
                    ->where('role', 'doctor')
                    ->where('status', 'active')
                    ->exists();

                if ($isMember) {
                    $dentistUserId = (int) $validated['dentist_user_id'];
                }
            }

            // 3. Atomically find or create the Patient within this specific Tenant boundary
            $cleanEmail = strtolower(trim($validated['email']));
            $cleanPhone = trim($validated['phone']);

            $cryptoService = app(\App\Domains\Patient\Services\PatientCryptoService::class);
            $emailCrypto = ! empty($cleanEmail) ? $cryptoService->encryptEmail($cleanEmail) : null;
            $phoneCrypto = ! empty($cleanPhone) ? $cryptoService->encryptPhone($cleanPhone) : null;

            $patient = null;
            if ($emailCrypto) {
                $patient = Patient::where('tenant_id', $tenantId)
                    ->where('email_lookup_hmac', $emailCrypto['hmac'])
                    ->first();
            }
            if (! $patient && $phoneCrypto) {
                $patient = Patient::where('tenant_id', $tenantId)
                    ->where('phone_lookup_hmac', $phoneCrypto['hmac'])
                    ->first();
            }

            if (! $patient) {
                $chartNumber = app(\App\Domains\Patient\Services\ChartNumberService::class)->generate($tenantId);

                $patient = Patient::create([
                    'tenant_id' => $tenantId,
                    'chart_number' => $chartNumber,
                    'first_name' => trim($validated['first_name']),
                    'last_name' => trim($validated['last_name']),
                    'email_ciphertext' => $emailCrypto ? $emailCrypto['ciphertext'] : null,
                    'email_lookup_hmac' => $emailCrypto ? $emailCrypto['hmac'] : null,
                    'phone_ciphertext' => $phoneCrypto ? $phoneCrypto['ciphertext'] : null,
                    'phone_lookup_hmac' => $phoneCrypto ? $phoneCrypto['hmac'] : null,
                    'intake_source' => 'online_booking',
                    'status' => 'active',
                ]);

                \App\Models\PatientBranchAssignment::create([
                    'tenant_id' => $tenantId,
                    'patient_id' => $patient->id,
                    'branch_id' => $branch->id,
                    'assignment_type' => 'primary',
                    'assigned_at' => now(),
                    'notes' => 'Online booking auto-registration',
                ]);
            }

            // 4. Resolve Timeslots & enforce branch schedule + hourly capacity atomically inside DB::transaction
            $schedulingType = 'open_time';
            $scheduledStartAt = null;
            $scheduledEndAt = null;
            $durationMinutes = null;
            $branchTz = $branch->getTimezone();
            $capacityService = app(\App\Domains\Appointment\Services\BranchCapacityService::class);

            if (! empty($validated['preferred_time']) && preg_match('/^\d{2}:\d{2}$/', $validated['preferred_time'])) {
                $durationMinutes = $branch->getDefaultAppointmentDurationMinutes();
                $start = Carbon::parse($validated['appointment_day'].' '.$validated['preferred_time'], $branchTz);
                $end = (clone $start)->addMinutes($durationMinutes);
                $schedulingType = 'fixed_one_hour';
                $scheduledStartAt = $start;
                $scheduledEndAt = $end;

                $capacityService->lockBranchAndAssertHourlyCapacity(
                    tenantId: $tenantId,
                    branchId: $branch->id,
                    startDt: $start,
                    endDt: $end
                );
            } else {
                $capacityService->assertBranchDateAndLeadTimeRules($branch, $validated['appointment_day']);
            }

            // 5. Create Appointment
            $purpose = ! empty($validated['chief_complaint'])
                ? trim($validated['chief_complaint'])
                : 'Initial Consultation & Oral Examination';

            $appointment = Appointment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branch->id,
                'patient_id' => $patient->id,
                'dentist_user_id' => $dentistUserId,
                'appointment_day' => $validated['appointment_day'],
                'scheduled_start_at' => $scheduledStartAt,
                'scheduled_end_at' => $scheduledEndAt,
                'duration_minutes' => $durationMinutes,
                'scheduling_type' => $schedulingType,
                'purpose' => $purpose,
                'notes' => 'Online booking request via clinic public portal',
                'status' => 'pending_confirmation',
                'revision' => 1,
            ]);

            // 6. Queue Appointment Request Received (Pending) email post-commit if patient has valid email
            app(TransactionalEmailService::class)->dispatchAppointmentEmail(
                $appointment,
                'appointment.request_received'
            );

            // 7. Security Audit Event (PHI-scrubbed)
            app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
                actorType: 'patient_public',
                actorId: null,
                action: 'appointment.public_booking_requested',
                tenantId: $tenantId,
                resourceType: 'appointment',
                resourceId: $appointment->id,
                context: [
                    'branch_id' => $branch->id,
                    'patient_id' => $patient->id,
                    'appointment_day' => $validated['appointment_day'],
                    'scheduling_type' => $schedulingType,
                ]
            );

            app(\App\Domains\Appointment\Services\CalendarChangePublisher::class)->record(
                $tenantId,
                $branch->id,
                \App\Domains\Appointment\Services\CalendarChangePublisher::CREATED,
                (int) $appointment->id,
                (int) ($appointment->revision ?? 1),
                null,
                $validated['appointment_day'],
                $dentistUserId
            );

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                ->dispatchAppointmentEvent($appointment, 'appointment.request_received');

            $reference = 'APT-' . str_pad((string) $appointment->id, 6, '0', STR_PAD_LEFT);

            return response()->json([
                'success' => true,
                'reference' => $reference,
                'message' => "Your appointment request ({$reference}) has been successfully submitted to {$tenant->name}. Our reception coordinator will review and send your confirmation shortly.",
                'appointment' => [
                    'reference' => $reference,
                    'clinic' => $tenant->name,
                    'branch' => $branch->name,
                    'date' => $validated['appointment_day'],
                    'time' => $scheduledStartAt ? $scheduledStartAt->format('h:i A') : 'Flexible / Queue Consultation',
                ],
            ]);
        });
    }
}
