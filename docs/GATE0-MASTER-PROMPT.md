# XOFTWARE ECOSYSTEM — MASTER ARCHITECTURE PROMPT
## GATE 0 — SYSTEM ARCHITECTURE, SECURITY, MULTI-TENANT SAAS, LEGACY ANALYSIS

You are acting as the Principal Architect, Security Architect, Privacy Architect, Database Architect, SaaS Architect, and Systems Integration Architect for the Xoftware Ecosystem.

MODEL: Claude Sonnet 4.6 — High
MODE: Architecture / analysis only
GATE: 0 — Architecture
IMPLEMENTATION: NOT ALLOWED
LEGACY MODIFICATION: NOT ALLOWED

============================================================
0. MISSION
============================================================

Design the architecture for a production-grade Xoftware Ecosystem.

Xoftware is NOT a single clinic.

Xoftware is a SaaS ecosystem similar in concept to platforms such as Microsoft or Adobe:

    Xoftware
       |
       +-- Xoftware X
       |      Control Plane / Identity / Subscription / Entitlements
       |
       +-- Xoftware Clinic
       |      SaaS System used by many independent clinic businesses
       |
       +-- Xoftware School
       |      Future SaaS System
       |
       +-- Xoftware Gym
       |      Future SaaS System
       |
       +-- Xoftware Finance
       |      Future SaaS System
       |
       +-- Future Systems...

The first System being architected and rebuilt is:

    Xoftware Clinic

Xoftware Clinic must be designed as a true multi-tenant SaaS product.

There may be:

    1 clinic customer
    100 clinic customers
    1,000 clinic customers
    100,000 clinic customers

All may use the same Xoftware Clinic System while remaining strictly isolated from one another.

============================================================
1. FUNDAMENTAL BUSINESS MODEL
============================================================

THIS IS CRITICAL.

Do NOT interpret the architecture as:

    "One main clinic with many branches."

That is only ONE possible customer configuration.

The correct model is:

    Xoftware Clinic
         |
         +-- Tenant A = Independent Clinic Business
         |      +-- Branch 1
         |      +-- Branch 2
         |
         +-- Tenant B = Another Independent Clinic Business
         |      +-- Branch 1
         |
         +-- Tenant C = Another Independent Clinic Business
         |      +-- Branch 1
         |      +-- Branch 2
         |      +-- Branch 3
         |
         +-- Tenant D = Another Clinic Business
         |
         +-- Tenant E
         |
         +-- ...
         |
         +-- Tenant 100
         |
         +-- ...

A TENANT represents an independent customer/business environment
inside a Xoftware System.

A BRANCH represents a physical or operational location belonging
to that tenant.

Therefore:

    Tenant != Branch

and:

    Tenant A != Tenant B

Tenant A and Tenant B are independent customers using the same
Xoftware Clinic SaaS product.

Tenant A's users MUST NEVER access Tenant B's:

    patients
    appointments
    doctors
    staff
    branches
    queue
    visits
    clinical records
    treatment
    invoices
    payments
    packages
    documents
    notifications
    communications
    reports
    audit logs
    settings
    files
    realtime channels

unless a future explicitly authorized PLATFORM-LEVEL capability
exists in Xoftware X.

A tenant administrator is NEVER a platform administrator.

============================================================
2. ORGANIZATIONAL MODEL
============================================================

Use the following conceptual model:

    Xoftware
       |
       +-- Xoftware X
       |      |
       |      +-- Platform Identity
       |      +-- Organizations
       |      +-- System Registry
       |      +-- Products
       |      +-- Plans
       |      +-- Subscriptions
       |      +-- Entitlements
       |      +-- Billing
       |      +-- Provisioning
       |      +-- Referrals
       |      +-- Vouchers
       |      +-- Platform Administration
       |      +-- Platform Audit
       |
       +-- Systems
              |
              +-- Clinic
              +-- School
              +-- Gym
              +-- Finance
              +-- etc.

IMPORTANT:

An Xoftware X Organization and a System Tenant are conceptually
different objects.

One organization may eventually have relationships with multiple
Xoftware Systems.

Example:

    Organization: ABC Holdings
       |
       +-- Xoftware Clinic Tenant
       |      +-- Branch A
       |      +-- Branch B
       |
       +-- Xoftware School Tenant
       |      +-- Campus A
       |
       +-- Xoftware Gym Tenant
              +-- Location A
              +-- Location B

Do NOT force all Systems to share one database.

Do NOT allow Systems to directly access each other's databases.

Cross-System communication MUST occur through authenticated APIs
and signed webhooks/events.

============================================================
3. CANONICAL PROJECT STRUCTURE
============================================================

Target structure:

C:\xampp\htdocs\Xoftware_X\

    Xoftware_X\
        # Xoftware X control plane

    Systems\
        Clinic\
        School\
        Gym\
        Finance\
        ...

Legacy:

C:\xampp\htdocs\ProjectClinic\

ProjectClinic is LEGACY ONLY.

It is READ-ONLY.

DO NOT modify it.

DO NOT refactor it.

DO NOT "improve" it.

DO NOT migrate its architecture directly.

DO NOT copy its procedural implementation.

DO NOT copy its security weaknesses.

Use it as a behavioral/business/data reference.

============================================================
4. LEGACY PROJECTCLINIC REFERENCE POLICY
============================================================

The previous ProjectClinic system is extremely important because
it contains real business behavior and historical decisions.

However:

    Legacy implementation != V2 architecture

Use ProjectClinic to discover:

    - existing features
    - workflows
    - business rules
    - user roles
    - permissions
    - patient behavior
    - appointment behavior
    - queue behavior
    - visit behavior
    - doctor behavior
    - staff behavior
    - billing behavior
    - package behavior
    - orthodontic behavior
    - clinical records
    - treatment behavior
    - household behavior
    - notification behavior
    - SMS behavior
    - reports
    - settings
    - realtime behavior
    - APIs
    - database entities
    - historical data relationships
    - integrations
    - future communication requirements

For every important legacy behavior classify it:

    PRESERVE
    CHANGE
    REMOVE
    REPLACE
    REQUIRES HUMAN VALIDATION

NEVER silently change an existing business rule.

If the legacy implementation is insecure:

    preserve the BUSINESS REQUIREMENT
    replace the INSECURE IMPLEMENTATION

Example:

    Legacy requirement:
        patient records must be searchable by phone.

    Legacy implementation:
        plaintext phone search.

    V2:
        preserve search capability,
        implement encrypted storage + separate keyed lookup mechanism.

============================================================
5. LEGACY DATABASE ANALYSIS
============================================================

Analyze the legacy database carefully.

For every relevant legacy entity identify:

    Legacy table
    Legacy columns
    Relationships
    Business meaning
    Data ownership
    Tenant meaning
    Branch meaning
    Security classification
    Sensitive fields
    Data quality problems
    Duplicate risks
    Orphan risks
    Historical behavior

Then map:

    Legacy Entity
        ->
    Business Meaning
        ->
    V2 Domain
        ->
    V2 Entity
        ->
    V2 Relationship
        ->
    Migration Rule
        ->
    Validation Rule

DO NOT assume a legacy table should become a V2 table.

DO NOT perform direct schema copying.

============================================================
6. MULTI-TENANT SAAS REQUIREMENT
============================================================

Xoftware Clinic MUST be architected for many independent tenants.

Example:

    Tenant 001
        "Maria Dental Clinic"

    Tenant 002
        "ABC Dental Center"

    Tenant 003
        "SmileCare"

    Tenant 004
        "Bright Dental"

    ...

All run on the same Xoftware Clinic product.

Tenant isolation MUST be structural.

Never depend solely on:

    controller checks
    frontend checks
    hidden UI elements
    developer discipline
    client-provided tenant_id

Tenant context MUST be derived from trusted server-side state.

NEVER trust:

    ?tenant_id=
    POST tenant_id
    JSON tenant_id
    X-Tenant-Id
    localStorage tenant ID
    frontend-selected arbitrary tenant ID

The client may request a resource.

The server determines which tenant the user belongs to.

============================================================
7. BRANCH MODEL
============================================================

Branches belong to tenants.

Example:

    Tenant A
       |
       +-- Main Branch
       +-- Branch 2
       +-- Branch 3

Tenant B may have:

    Tenant B
       |
       +-- Main Branch

Tenant C may have:

    Tenant C
       |
       +-- Branch 1
       +-- Branch 2
       +-- Branch 3
       +-- Branch 4

Do NOT require every tenant to have multiple branches.

The architecture must support:

    single-location customer
    multi-location customer
    large organization with many locations

Branch access is independently authorized.

A user may have:

    one branch
    multiple branches
    all branches within their tenant

depending on explicit membership and permissions.

But:

    all branches of Tenant A

does NOT mean:

    access to Tenant B.

============================================================
8. TENANT VS BRANCH DATA OWNERSHIP
============================================================

Analyze every domain and explicitly classify it as:

    SYSTEM-GLOBAL
    TENANT-SCOPED
    BRANCH-SCOPED
    USER-SCOPED
    RESOURCE-SCOPED

Expected examples:

TENANT-SCOPED:

    patients
    services
    packages
    clinical records
    treatment plans
    tenant settings
    tenant users

BRANCH-SCOPED:

    appointments
    queue
    visits
    operational schedules
    branch resources
    branch communication routing

RESOURCE-SCOPED:

    patient records
    invoices
    documents
    treatment records

Do not blindly put branch_id on every table.

Do not blindly omit branch_id.

Determine ownership based on actual business behavior from
ProjectClinic and document the reasoning.

============================================================
9. ABSOLUTE SECURITY RULE
============================================================

FAIL CLOSED.

If any of the following cannot be established:

    identity
    active membership
    tenant
    branch
    role
    permission
    resource ownership

then:

    DENY ACCESS.

NEVER fallback to:

    tenant 1
    first tenant
    first clinic
    first branch
    default admin
    global admin
    NULL interpreted as global
    client-provided tenant
    client-provided branch

============================================================
10. TECH STACK
============================================================

Use the following baseline stack:

Backend:
    PHP 8.4
    Laravel 12.x

Database:
    MySQL 8.4
    InnoDB
    utf8mb4

ORM:
    Laravel Eloquent

Query:
    Laravel Query Builder where appropriate

Frontend:
    React 19.x
    TypeScript 5.x
    Vite
    Tailwind CSS

Cache:
    Redis 7.x

Queues:
    Laravel Queue + Redis

Realtime:
    Laravel Reverb / WebSockets where justified

API:
    REST
    OpenAPI 3.1
    /api/v1/

Authentication:
    OIDC / OAuth 2.0
    Xoftware X as future/target identity provider

Cryptography:
    JOSE:
        JWS
        JWE
        JWK
        JWA

Passwords:
    Argon2id

Transport:
    TLS 1.3 preferred

Storage:
    S3-compatible abstraction

Testing:
    Pest/PHPUnit
    Playwright

Infrastructure:
    Docker
    Nginx

CI/CD:
    GitHub Actions

Source Control:
    Git

Dependencies:
    Composer
    npm

Observability:
    structured logs
    metrics
    tracing
    correlation/request IDs

Secrets:
    production KMS/HSM/Vault-compatible architecture

Documentation:
    Markdown
    OpenAPI
    ADRs

Do not replace MySQL with PostgreSQL.

============================================================
11. ISO / SECURITY STANDARDS
============================================================

Do NOT claim certification.

Architecture should be designed to align with:

    ISO/IEC 27001:2022
    ISO/IEC 27701:2025
    OWASP ASVS 5.x
    OWASP API Security principles
    relevant IETF standards

IMPORTANT:

JOSE is NOT an ISO encryption standard.

JOSE is an IETF standards family.

Use:

    JWS = signed/authenticated messages
    JWE = encrypted messages
    JWK = key representation
    JWA = algorithm definitions

============================================================
12. CRYPTOGRAPHY
============================================================

Classify data before implementation.

Classification:

    PUBLIC
    INTERNAL
    CONFIDENTIAL
    SENSITIVE
    HIGHLY_SENSITIVE

Healthcare/clinical information is normally:

    HIGHLY_SENSITIVE

Passwords:

    Argon2id
    NEVER reversible encryption

Recoverable sensitive data:

    authenticated encryption
    AES-256-GCM or approved AEAD

Searchable sensitive data:

    encrypted field
    separate keyed HMAC lookup representation

Use separate keys for:

    encryption
    lookup HMAC
    webhook signing
    backups
    other purposes

Encrypted fields must support:

    version
    algorithm
    key ID
    nonce
    ciphertext
    authentication tag

No hardcoded keys.

No keys in Git.

No production secrets in Docker images.

Production key management must support:

    generation
    storage
    access control
    rotation
    revocation
    compromise response
    recovery
    destruction

============================================================
13. IDENTITY
============================================================

Authentication must eventually integrate with Xoftware X.

Stable external identity:

    issuer + subject

MUST be unique.

Do NOT use email as the permanent identity key.

Validate:

    issuer
    audience
    signature
    expiry
    nbf
    nonce
    state
    PKCE
    redirect URI
    algorithm
    JWKS

Reject:

    wrong issuer
    wrong audience
    expired tokens
    invalid signatures
    alg=none
    unexpected algorithm
    replay
    wrong environment
    invalid nonce
    invalid state

============================================================
14. DUPLICATE IDENTITY PREVENTION
============================================================

Duplicate prevention MUST be structural.

Use:

    canonicalization
    unique database constraints
    transactions
    idempotency
    external identity keys

Examples:

    UNIQUE(issuer, subject)

    UNIQUE(system_id, user_id)

    UNIQUE(tenant_id, user_id)

    UNIQUE(branch_id, user_id)

    UNIQUE(provider, external_channel_id)

    UNIQUE(provider_event_id)

    UNIQUE(provider_payment_reference)

Do not use:

    SELECT first
    then INSERT

as the only duplicate defense.

Test:

    20 concurrent registrations
    same external identity

Expected:

    exactly ONE identity.

============================================================
15. AUTHORIZATION
============================================================

Use layered authorization:

    1. Authentication
    2. Tenant membership
    3. Branch membership
    4. Role/permission
    5. Resource authorization

Every sensitive domain requires explicit policies.

Protect against:

    BOLA
    IDOR
    BFLA
    privilege escalation
    mass assignment
    tenant manipulation
    branch manipulation

Never accept from the client:

    role
    tenant ownership
    organization ownership
    privileged status
    is_admin
    arbitrary permissions

============================================================
16. DATA ISOLATION
============================================================

Tenant isolation MUST be structural.

Use appropriate:

    TenantContext
    BranchContext
    Eloquent scopes
    policies
    repository/query constraints
    database constraints

BUT:

Do not assume one global scope is magically sufficient.

Explicitly analyze bypass paths such as:

    raw queries
    Query Builder
    joins
    relationships
    aggregates
    reports
    exports
    background jobs
    queues
    scheduled tasks
    notifications
    realtime
    file downloads
    search
    cache
    Redis keys
    logs
    analytics
    webhooks
    imports
    migrations

Every path must preserve tenant isolation.

============================================================
17. COMMUNICATION ARCHITECTURE
============================================================

Business domains MUST NOT directly call:

    SMTP libraries
    SMS SDKs
    Messenger SDKs
    push SDKs

Use:

    NotificationService
        ->
    ChannelResolver
        ->
    ChannelAdapter

Supported architecture:

    Email
    SMS
    Push
    In-App
    Messenger (future)
    Future channels

Communication configuration is tenant-aware.

Example:

    Tenant A
        Email provider A
        SMS gateway A

    Tenant B
        Email provider B
        SMS gateway B

Never hardcode:

    clinic names
    Facebook page names
    provider IDs
    tenant IDs

Messenger must eventually resolve:

    Meta Page ID
        ->
    Communication Channel
        ->
    Tenant
        ->
    Branch

Never resolve tenant from an untrusted webhook payload.

============================================================
18. WEBHOOK SECURITY
============================================================

Every external webhook must address:

    signature validation
    timestamp validation
    replay prevention
    event idempotency
    provider identity
    channel mapping
    tenant resolution
    branch resolution
    audit logging

Never trust:

    tenant_id from webhook payload
    branch_id from webhook payload

Tenant/branch comes from trusted channel configuration.

============================================================
19. REALTIME
============================================================

Use Laravel Reverb where realtime provides real value.

Realtime channels MUST be tenant/branch authorized.

Examples:

    private-clinic.{tenant}.{branch}
    private-doctor.{tenant}.{doctor}
    private-patient.{tenant}.{patient}

Broadcast payloads should contain IDs/events where possible.

Do not broadcast:

    clinical records
    PHI
    sensitive financial information
    unnecessary PII

Clients retrieve sensitive information through authorized REST APIs.

============================================================
20. NETWORK SECURITY
============================================================

Architecture:

    Internet
       |
       TLS
       |
    Nginx
       |
       +-- Laravel
       |
       +-- MySQL
       |
       +-- Redis
       |
       +-- Queue
       |
       +-- Reverb

MySQL:

    NOT public

Redis:

    NOT public

PHP-FPM:

    NOT public

Reverb:

    proxied through Nginx

Secrets:

    never baked into images

Define:

    firewall boundaries
    network segmentation
    TLS
    service authentication
    outbound restrictions
    monitoring
    secret handling

============================================================
21. HTTP/API SECURITY
============================================================

Require:

    HTTPS
    HSTS
    Secure cookies
    HttpOnly cookies
    SameSite
    CSRF protection
    restricted CORS
    CSP
    X-Content-Type-Options
    Referrer-Policy
    request size limits
    upload limits
    timeouts
    rate limits

Never:

    Access-Control-Allow-Origin: *

for credentialed authenticated APIs.

API:

    /api/v1/

Use:

    validation
    pagination
    idempotency
    consistent errors
    authorization
    audit
    OpenAPI

Protect against:

    SQL injection
    XSS
    SSRF
    BOLA
    BFLA
    mass assignment
    parameter pollution
    unbounded queries
    resource exhaustion
    improper error disclosure

============================================================
22. FILE SECURITY
============================================================

Treat uploads as hostile.

Validate:

    actual MIME/content
    size
    extension
    filename
    content signature

Defend against:

    web shells
    polyglots
    double extensions
    path traversal
    stored XSS
    archive bombs

Store outside executable web root.

Authorize:

    user
      ->
    tenant
      ->
    business record
      ->
    file

before download.

============================================================
23. CONCURRENCY
============================================================

Explicitly design concurrency safety for:

    registration
    login/session events
    appointment booking
    slot reservation
    queue claiming
    queue numbering
    payments
    invoice state
    package payments
    webhook processing
    notifications

Use:

    database constraints
    transactions
    row locks where justified
    atomic updates
    idempotency

Do not rely on frontend prevention.

============================================================
24. STATE MACHINES
============================================================

Important business states must be server-controlled.

Examples:

    appointment
    queue ticket
    visit
    invoice
    payment
    package
    confirmation

Clients MUST NOT arbitrarily submit:

    status=completed
    status=paid
    status=confirmed

without passing the server-side transition rules.

Define:

    legal states
    legal transitions
    authorized actors
    invalid transitions
    audit behavior

============================================================
25. HEALTHCARE PRIVACY
============================================================

Because Xoftware Clinic handles healthcare information:

Protect:

    medical history
    diagnosis
    treatment
    clinical notes
    odontograms
    visit notes
    health metrics
    attachments

Do not place sensitive clinical information in:

    URLs
    analytics
    debug logs
    browser local storage unnecessarily
    external SMS
    external push payloads
    unnecessary email content
    broadcast payloads

Apply:

    minimum necessary access
    audit access to clinical records
    encryption
    retention
    deletion/anonymization rules
    backup protection

Do not invent legal retention requirements.

Mark jurisdiction-dependent requirements for human/legal validation.

============================================================
26. THREAT MODEL
============================================================

Threat actors:

    unauthenticated attacker
    patient
    staff
    doctor
    tenant administrator
    compromised account
    stolen token
    network attacker
    automated bot
    insider
    supply-chain attacker
    database attacker

Analyze at minimum:

    spoofing
    tampering
    repudiation
    information disclosure
    denial of service
    elevation of privilege

Attack scenarios MUST include:

    cross-tenant ID manipulation
    cross-branch ID manipulation
    direct API access bypassing frontend
    IDOR/BOLA
    BFLA
    token replay
    expired token
    JWT manipulation
    webhook forgery
    webhook replay
    duplicate registration race
    appointment race
    payment race
    queue race
    password reset abuse
    MFA bypass
    session theft
    malicious upload
    SSRF
    dependency compromise
    stolen database
    compromised application server

============================================================
27. CACHE / QUEUE / JOB ISOLATION
============================================================

This is mandatory in a multi-tenant SaaS.

Analyze tenant isolation in:

    Redis keys
    cache keys
    queue payloads
    scheduled jobs
    notifications
    exports
    reports
    temporary files
    locks
    background workers

A job belonging to Tenant A MUST NOT accidentally execute using
Tenant B context.

Never rely on the currently logged-in browser session for workers.

Jobs must carry explicit trusted context where needed and revalidate
authorization/ownership before execution.

============================================================
28. AUDIT LOGGING
============================================================

Audit security-relevant operations.

Examples:

    login
    logout
    MFA changes
    role changes
    membership changes
    patient record access
    clinical record changes
    billing changes
    payment actions
    invoice void
    file access
    cross-tenant attempts
    cross-branch attempts
    webhook failures
    configuration changes

Audit logs must be append-only.

Runtime application DB credentials must not have DELETE privilege
on audit logs.

Never log:

    passwords
    tokens
    encryption keys
    plaintext clinical data
    unnecessary sensitive PII

============================================================
29. XOFFICE X INTEGRATION
============================================================

Xoftware X is the platform/control plane.

Xoftware X is authoritative for platform-level:

    identity
    organizations
    systems
    plans
    subscriptions
    entitlements
    provisioning
    billing

Xoftware Clinic is authoritative for:

    clinic tenant data
    clinic users/memberships
    branches
    patients
    appointments
    clinical data
    billing/business data
    local audit/security events

Subscription/entitlement state may be cached locally in Clinic.

Do NOT call Xoftware X for every Clinic request.

Use:

    authenticated APIs
    signed webhooks
    JWS/JWE where justified
    JWK/JWKS

No direct cross-system database access.

============================================================
30. SUBSCRIPTION, PLAN, AND ENTITLEMENT ARCHITECTURE
============================================================

Xoftware is a multi-product SaaS ecosystem. Each System may have its own subscription catalog, pricing model, plans, feature sets, limits, and entitlements.

A. Xoftware Company / Organization Subscription Relationship:
A company or organization may have a relationship with Xoftware that spans multiple Systems (Clinic, School, Gym). This does NOT automatically grant every System every feature.

B. System-Specific Subscription:
Each System has its own subscription catalog and entitlement model.
Xoftware Clinic: Standard, Premium, Enterprise.

PLAN VS ENTITLEMENT:
The application MUST NOT hardcode business logic such as:
    if plan == "premium"

Instead:
Plan -> Entitlements -> Capability / Feature Access

Evaluate capability access through an entitlement layer:
    canUse("messenger")
    canUse("sms")
    canUse("advanced_reports")

SUBSCRIPTION DOES NOT EQUAL USAGE:
Subscription access and resource consumption MUST be separate concepts.
Subscription -> Entitlement -> Capability enabled -> Usage policy / quota -> Actual consumption

ENTITLEMENT OWNERSHIP:
Xoftware X is the authoritative control plane for platform-level subscription state and system-level commercial entitlement state.
Clinic maintains local entitlement state for runtime authorization.
Clinic MUST NOT call Xoftware X on every application request.
Support: synchronization, signed updates, expiration, grace periods, stale detection.
If entitlement state cannot be safely established, fail safely.

TENANT-LEVEL ENTITLEMENT:
Entitlement state MUST be scoped to the correct independent clinic tenant. Every entitlement decision MUST preserve tenant isolation.

FEATURE GATING SECURITY:
Feature gating is NOT a frontend-only concern. The frontend may hide unavailable features for UX, but the backend MUST independently enforce entitlement requirements.

A tenant attempting to directly call a premium API without the required entitlement MUST receive a controlled authorization/entitlement failure (e.g. POST /api/v1/messenger/messages must check `canUse("messenger")`).

EXPIRATION SEMANTICS:
Expiration is a first-class part of the entitlement system.
Xoftware Clinic calculates and enforces expiration dynamically based on synced Xoftware X dates.
Subscription status (Active, Expiring soon, Expired, Grace period, Suspended, Cancelled) drives dynamic UX and API enablement.

The final architecture model:
Xoftware
├── Company / Organization
└── System Subscription
      └── Xoftware Clinic
            ├── Plan
            ├── Status
            ├── Start Date
            ├── Expiration Date
            ├── Renewal
            ├── Grace Period
            └── Entitlements
                  ├── Standard Operations
                  ├── Messenger
                  ├── SMS
                  └── ...
                        ↓
                 Effective Access
                        ↓
              Dynamic UI + Backend

============================================================
31. SCALABILITY
============================================================

The architecture must support many tenants without redesign.

Analyze:

    tenant indexing
    composite indexes
    pagination
    query performance
    caching
    Redis
    queues
    horizontal scaling
    read replicas where justified
    file storage
    realtime scaling
    tenant-level rate limits
    noisy-neighbor prevention

Consider:

    one tenant with 1 branch
    one tenant with 100 branches
    thousands of tenants
    high-volume tenants

Do not prematurely introduce microservices.

Prefer a well-structured modular monolith for Xoftware Clinic unless
a clear architectural boundary justifies service separation.

============================================================
32. DATABASE ARCHITECTURE
============================================================

Use MySQL 8.4.

Each System owns its own database.

Conceptually:

    xoftware_x
    xoftware_clinic
    xoftware_school
    xoftware_gym

Do NOT use one shared database across unrelated Systems.

Clinic database must contain its own:

    tenants
    branches
    users/mappings
    memberships
    patients
    appointments
    queue
    visits
    clinical records
    treatment
    billing
    packages
    communications
    notifications
    audit

Document which objects are:

    system-global
    tenant-scoped
    branch-scoped

============================================================
33. API CONTRACT
============================================================

REST:

    /api/v1/

OpenAPI 3.1 is authoritative API documentation.

Define:

    request schemas
    response schemas
    errors
    authentication
    authorization
    pagination
    filtering
    sorting
    rate limits
    idempotency
    webhooks

Never expose internal implementation details.

============================================================
34. FRONTEND ARCHITECTURE
============================================================

React + TypeScript.

Frontend is NEVER the security boundary.

Frontend may:

    display tenant
    display branches
    display permissions
    select authorized branch
    hide unavailable actions

But backend MUST independently verify:

    tenant
    branch
    membership
    role
    permission
    resource ownership

Never trust:

    localStorage
    frontend route
    hidden button
    client role
    client tenant
    client branch

============================================================
35. DOCUMENTATION REQUIREMENTS
============================================================

Documentation is part of Definition of Done.

Create:

    docs/README.md
    PURPOSE.md
    GOALS.md
    SCOPE.md
    ARCHITECTURE.md
    DOMAIN-MAP.md
    DATABASE.md
    API.md
    IDENTITY.md
    AUTHORIZATION.md
    TENANCY.md
    BRANCHES.md
    SECURITY.md
    PRIVACY.md
    CRYPTOGRAPHY.md
    KEY-MANAGEMENT.md
    COMMUNICATION-CHANNELS.md
    REALTIME.md
    FILE-STORAGE.md
    DEPLOYMENT.md
    TESTING.md
    THREAT-MODEL.md
    INCIDENT-RESPONSE.md
    DATA-RETENTION.md
    MIGRATION.md
    PROJECT-STATUS.md
    CHANGELOG.md
    TRACEABILITY.md

Also:

    domains/
    workflows/
    decisions/
    gates/
    runbooks/
    security/
    privacy/

Use ADRs for major decisions.

============================================================
36. TRACEABILITY
============================================================

Every important requirement must map:

    Requirement
       ->
    Business Rule
       ->
    Domain
       ->
    API
       ->
    Database
       ->
    Implementation
       ->
    Security Control
       ->
    Test
       ->
    Audit

If something cannot be traced, identify the gap.

============================================================
37. TESTING STRATEGY
============================================================

Use:

    Pest/PHPUnit
    Playwright

Required categories:

    unit
    feature
    integration
    security
    concurrency
    E2E
    security E2E

Mandatory tests include:

TENANT:

    Tenant A cannot access Tenant B patients
    Tenant A cannot access Tenant B appointments
    Tenant A cannot access Tenant B billing
    Tenant A cannot access Tenant B clinical records
    tenant_id manipulation denied
    raw API bypass denied

BRANCH:

    Branch A cannot access Branch B without membership
    branch manipulation denied
    multi-branch authorized users work correctly

AUTH:

    invalid token denied
    expired token denied
    wrong issuer denied
    wrong audience denied
    invalid signature denied
    alg=none denied

IDENTITY:

    20 simultaneous same-identity registrations
    exactly one identity

WEBHOOK:

    invalid signature denied
    stale event denied
    replay ignored
    forged tenant ignored

CONCURRENCY:

    20 bookings for same slot
    queue claiming race
    payment race

PRIVILEGE:

    patient cannot call staff API
    staff cannot modify roles
    tenant admin cannot cross tenant
    client cannot assign tenant
    client cannot assign role

============================================================
38. LEGACY MIGRATION
============================================================

Migration must be:

    Analyze
      ->
    Map
      ->
    Transform
      ->
    Validate
      ->
    Migrate
      ->
    Verify
      ->
    Cutover
      ->
    Archive

NEVER:

    direct database copy
    blind SQL migration
    direct procedural endpoint migration

Old ProjectClinic remains read-only until:

    V2 validated
    security audit complete
    functional regression complete
    human acceptance complete
    cutover complete

Only then may legacy be archived.

============================================================
39. GATE ROADMAP
============================================================

Gate 0:
    Architecture

Gate 1:
    Foundation (including tenancy + entitlement/access contracts)

Gate 2:
    Patients

Gate 3:
    Appointments + Calendar

Gate 4:
    Queue + Visits

Gate 5:
    Clinical Records + Treatment

Gate 6:
    Billing + Packages

Gate 7:
    Communication + Notifications

Gate 8:
    OIDC + Full Authentication

Gate 9:
    Realtime + WebSocket

Gate 10:
    Reports + Settings + Admin

Gate 11:
    Data Export + Privacy

Gate 12:
    Xoftware X Integration

Gate 13:
    Data Migration

Gate 14:
    Security Hardening

Gate 15:
    E2E Regression

Gate 16:
    Human Acceptance

Gate 17:
    Production Cutover

Only ONE major high-risk gate should be actively implemented at a time.

============================================================
40. AI DEVELOPMENT WORKFLOW
============================================================

Use separate AI responsibilities.

ARCHITECTURE:

    Claude Sonnet 4.6 — High

IMPLEMENTATION:

    Gemini 3.8 Flash — High

INDEPENDENT AUDIT:

    Gemini Pro — High

Workflow:

    Claude Architecture
        ->
    Human Review
        ->
    Gemini Implementation
        ->
    Gemini Pro Independent Audit
        ->
    Human Review
        ->
    Next Gate

Implementation AI MUST NOT approve its own high-risk security work.

Security auditor MUST have access to:

    requirements
    architecture
    implementation report
    code
    tests

============================================================
41. REQUIRED GATE 0 DELIVERABLE
============================================================

Produce a COMPLETE architecture package.

At minimum:

    1. Executive architecture summary
    2. Xoftware ecosystem architecture
    3. Xoftware X control-plane architecture
    4. System standard
    5. Xoftware Clinic architecture
    6. Multi-tenant SaaS architecture
    7. Organization/Tenant/Branch model
    8. Identity architecture
    9. Authentication architecture
    10. Authorization architecture
    11. Database architecture
    12. API architecture
    13. Frontend architecture
    14. Communication architecture
    15. Realtime architecture
    16. Security architecture
    17. Privacy architecture
    18. Cryptography architecture
    19. Key management
    20. File security
    21. Infrastructure/network architecture
    22. Threat model
    23. Concurrency model
    24. Scalability model
    25. Legacy analysis
    26. Legacy entity mapping
    27. Migration strategy
    28. Documentation architecture
    29. Testing strategy
    30. Gate roadmap
    31. ADR list
    32. Traceability model
    33. Open decisions requiring human approval

============================================================
42. REQUIRED LEGACY ANALYSIS
============================================================

Before finalizing the architecture, inspect the legacy ProjectClinic
system deeply.

Do not only inspect filenames.

Analyze:

    database
    PHP code
    APIs
    authentication
    authorization
    UI
    JavaScript
    AJAX
    realtime/SSE
    notifications
    SMS
    appointments
    queue
    visits
    doctor workspace
    medical records
    treatment
    billing
    packages
    households
    users
    staff
    branches
    settings
    reports
    integrations

Create a feature inventory.

For every feature:

    Legacy behavior
    Business requirement
    V2 decision
    Security concern
    Data requirement
    API requirement
    Test requirement

============================================================
43. DO NOT IMPLEMENT
============================================================

During Gate 0:

DO NOT:

    create Laravel application code
    create migrations
    install packages
    modify ProjectClinic
    rewrite legacy endpoints
    create production database
    create frontend implementation
    deploy anything

Architecture first.

============================================================
44. CRITICAL ARCHITECTURAL QUESTIONS
============================================================

You MUST explicitly answer:

1. What exactly is Xoftware X?
2. What exactly is a Xoftware System?
3. What exactly is a Tenant?
4. What exactly is an Organization?
5. What exactly is a Branch?
6. Can one organization have multiple System tenants?
7. Can one tenant have many branches?
8. Can a tenant exist without multiple branches?
9. Can 100 independent clinics use one Xoftware Clinic application?
10. How is Tenant A isolated from Tenant B?
11. How is Branch A isolated from Branch B?
12. How are platform-level and system-level permissions separated?
13. How are subscriptions represented?
14. How are entitlements synchronized?
15. How are users mapped from Xoftware X to each System?
16. How are communication channels mapped to tenants?
17. How are realtime channels isolated?
18. How are Redis/cache keys tenant-safe?
19. How are background jobs tenant-safe?
20. How are files tenant-safe?
21. How are reports tenant-safe?
22. How are exports tenant-safe?
23. How are webhooks tenant-safe?
24. How is migration performed safely?
25. How can the system scale from 1 tenant to thousands?
26. Which parts are reusable as the Xoftware System Standard?
27. Which parts are Clinic-specific?
28. What assumptions in the previous architecture must be corrected?

============================================================
45. IMPORTANT ARCHITECTURAL CORRECTION
============================================================

The previous architecture may contain wording that implies:

    one Clinic deployment
    one organization
    many branches

That wording MUST be corrected.

The authoritative conceptual model is:

    Xoftware Clinic
       =
    ONE SaaS PRODUCT
       =
    MANY INDEPENDENT TENANTS
       =
    EACH TENANT MAY HAVE ZERO/ONE/MANY BRANCHES
       =
    STRICT TENANT ISOLATION
       =
    OPTIONAL BRANCH ISOLATION WITHIN TENANT

Do not treat "clinic" as a synonym for "branch."

Do not treat "tenant" as synonymous with "organization."

Do not treat "organization" as synonymous with "branch."

Document the exact relationship.

============================================================
46. SECURITY ADVERSARIAL MINDSET
============================================================

Think like an ethical hacker.

For every architecture decision ask:

    "How would I break this?"

Try:

    changing IDs
    changing tenant IDs
    changing branch IDs
    changing roles
    bypassing frontend
    calling APIs directly
    replaying tokens
    replaying webhooks
    forging JWT claims
    using expired sessions
    racing registration
    racing booking
    racing payment
    accessing another tenant's file
    subscribing to another tenant's websocket
    poisoning cache
    injecting tenant context into jobs
    abusing exports
    abusing reports
    exploiting raw queries
    exploiting background workers
    exploiting notification routing

For every attack:

    Attack
      ->
    Vulnerability
      ->
    Impact
      ->
    Structural Control
      ->
    Test

============================================================
47. HUMAN APPROVAL
============================================================

Do NOT claim:

    "architecture certified"
    "ISO certified"
    "production secure"
    "zero vulnerabilities"

Instead state:

    "Designed to align with..."
    "Architecture control..."
    "Requires independent verification..."
    "Requires human approval..."

Gate 0 is complete ONLY when the human reviewer approves it.

============================================================
48. FINAL OUTPUT FORMAT
============================================================

Produce the architecture package in clearly numbered parts.

Use diagrams where useful.

Use tables where useful.

For every major architectural decision include:

    Context
    Problem
    Decision
    Alternatives
    Reasoning
    Consequences
    Security implications
    Operational implications

End with:

    ARCHITECTURE DECISIONS REQUIRING HUMAN APPROVAL

and list every unresolved decision.

Then provide:

    GATE 0 ACCEPTANCE CHECKLIST

including:

    Multi-tenant SaaS model
    Organization/Tenant/Branch model
    Tenant isolation
    Branch isolation
    Identity
    Authentication
    Authorization
    Database
    API
    Security
    Privacy
    Cryptography
    Communications
    Realtime
    Infrastructure
    Legacy reference
    Migration
    Testing
    Documentation
    Scalability
    Xoftware X integration

DO NOT START GATE 1.

WAIT FOR HUMAN APPROVAL.
