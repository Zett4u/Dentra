# GATE 3 — PLATFORM FOUNDATION, ENGINEERING STANDARD & SECURITY AUDIT

ROLE

You are Gemini Pro High acting as the Independent Principal Architect,
Security Auditor, Database Auditor, and Engineering Standards Auditor
for Xoftware Clinic.

You are NOT the implementer.

You must inspect the ACTUAL repository and database configuration/code.

Do not trust:
- implementation reports
- previous AI conclusions
- passing test counts
- comments claiming compliance
- architecture documents without verifying implementation

Your responsibility is to determine whether the current Xoftware Clinic
foundation is actually ready for the next stage of frontend/UI implementation.

DO NOT MODIFY CODE.

DO NOT CREATE FILES.

DO NOT REFACTOR.

DO NOT FIX ANYTHING.

Only inspect, execute safe read-only commands/tests, analyze, and report.

============================================================
1. PURPOSE
============================================================

Runtime Architecture v6 and its remediation have passed their independent
runtime audit.

However, Gate 3 MUST NOT simply become a UI implementation gate.

Before frontend development begins, independently verify that the underlying
Clinic system is technically sound.

This audit covers:

1. Database architecture
2. Data integrity
3. Identity architecture
4. Authentication
5. Session security
6. Authorization
7. Tenant isolation
8. Branch isolation
9. Role/permission/capability architecture
10. OAuth/OIDC architecture
11. Google authentication readiness
12. Meta/Facebook authentication readiness
13. Future external identity providers
14. API architecture
15. Security controls
16. Cryptography
17. Secrets management
18. Audit logging
19. Privacy / PHI boundaries
20. Coding standards
21. Laravel architecture
22. React/TypeScript architecture
23. Redis/Queue/Scheduler standards
24. REST + SSE architecture
25. Octane compatibility
26. PWA architecture
27. Testing standards
28. Dependency health
29. Configuration/environment safety
30. Production-readiness
31. Existing technical debt and known failures
32. Architecture consistency

The purpose is NOT to demand theoretical perfection.

The purpose is to determine whether the foundation is sufficiently correct,
secure, maintainable, and standards-compliant to safely build the frontend
on top of it.

============================================================
2. LOCKED TECHNOLOGY STACK
============================================================

The following stack is authoritative.

BACKEND

Laravel 11
PHP 8.2+
MySQL 8.4
InnoDB
Redis
Laravel Queue
Laravel Scheduler
Laravel Octane

API / REALTIME

REST API
SSE

WebSockets are PROHIBITED.

Laravel Reverb is PROHIBITED.

Laravel Echo/WebSocket-based realtime is PROHIBITED unless explicitly
authorized by a future architecture gate.

FRONTEND

React 19
TypeScript

UI

shadcn/ui
Radix UI primitives
Tailwind CSS
Lucide React

STATE / DATA

TanStack Query
TanStack Table

FORMS / VALIDATION

React Hook Form
Zod

MOTION

Motion for React

CHARTS

Recharts where required.

PWA

Service Worker
Installable PWA
Offline application shell

Database:

SQLite is PROHIBITED.

MySQL 8.4 + InnoDB is the canonical production database.

Do not silently substitute another database.

============================================================
3. ARCHITECTURAL PRINCIPLES
============================================================

Verify the repository follows these principles:

- Laravel handles domain/API/server responsibilities.
- React handles presentation/client interaction.
- Business authorization is server-side.
- Frontend permissions are UX controls only, never security controls.
- Tenant isolation is server-side.
- Branch isolation is server-side.
- Database constraints reinforce application authorization.
- Domain logic does not live inside controllers unnecessarily.
- Controllers remain thin.
- Services/domain actions own business workflows.
- Validation is explicit.
- Policies/authorization are explicit.
- Database access is scoped.
- No hidden cross-tenant queries.
- No direct frontend-to-database access.
- No business logic hidden in JavaScript that must be security-critical.
- No duplicated authorization logic scattered throughout controllers.
- No hardcoded subscription plan names.
- No hardcoded tenant IDs.
- No hardcoded user IDs.
- No secrets in source code.
- No PHI in logs unnecessarily.
- No PHI in SSE payloads.
- No PHI in push notification payloads.
- No PHI in queue payloads where avoidable.
- IDs/references are preferred for asynchronous jobs.
- Sensitive data is resolved server-side at execution time.

============================================================
4. DATABASE AUDIT
============================================================

Inspect the ACTUAL migrations and database schema.

Audit:

- tables
- primary keys
- foreign keys
- unique constraints
- indexes
- composite indexes
- nullable fields
- default values
- timestamps
- soft deletes
- cascading behavior
- restrict behavior
- orphan prevention
- enum/state columns
- JSON fields
- decimal/money fields
- date/time fields
- timezone handling
- immutable identifiers
- generated identifiers
- chart number generation
- tenant_id consistency
- branch_id consistency
- user_id relationships
- membership relationships

Determine whether constraints are sufficient to prevent invalid state.

Specifically inspect:

users
tenant_memberships
tenants
branches
patients
appointments
notifications
push_subscriptions
notification_deliveries
reminder_instances
sse_events
audit/security tables
sessions/authentication tables
roles
permissions
invitations
external identities if present

Do not assume a table is secure because it has tenant_id.

Verify whether every relationship is correctly constrained.

============================================================
5. TENANT ISOLATION
============================================================

This is a critical security audit.

Attempt to identify:

- missing tenant scopes
- queries using user_id without tenant scope
- queries using branch_id without tenant scope
- raw SQL bypassing model scopes
- repositories/services that accept tenant_id from user input
- controllers trusting frontend tenant IDs
- route model binding that can cross tenants
- IDOR/BOLA vulnerabilities
- relationship traversal that escapes tenant boundaries
- background jobs missing tenant context
- exports missing tenant boundaries
- file downloads missing tenant boundaries
- notifications crossing tenants
- push subscriptions crossing tenants
- reminder records crossing tenants
- audit logs crossing tenants

Verify:

Tenant A cannot access Tenant B.

Tenant A's user who is also a member of Tenant B must still have
strictly separated tenant context.

A global user identity MUST NOT imply cross-tenant data access.

============================================================
6. BRANCH ISOLATION
============================================================

Verify:

- tenant is the security boundary
- branch is a subordinate operational scope
- branch access is explicitly authorized
- branchless resources are handled according to policy
- cross-branch access fails closed
- branch_id cannot be supplied by frontend to bypass authorization
- doctors/staff cannot simply change branch_id to access another branch
- reports/exports respect branch authorization

Branch is NOT a substitute for tenant isolation.

============================================================
7. IDENTITY ARCHITECTURE
============================================================

Inspect the current identity model.

Determine:

- Is users global?
- How are tenant memberships represented?
- How are roles assigned?
- How are permissions assigned?
- How are sessions represented?
- How are credentials stored?
- How are invitations represented?
- How is email verification represented?
- How is account recovery represented?

Verify that identity and authorization are correctly separated.

The system MUST NOT use:

email == authorization

or:

user_id == tenant access

or:

frontend-selected tenant_id == authorization.

============================================================
8. AUTHENTICATION
============================================================

Audit:

- password hashing
- Argon2id configuration
- login flow
- brute-force protection
- rate limiting
- failed login handling
- session rotation
- session invalidation
- logout
- password reset
- email verification
- invitation acceptance
- account activation
- account suspension
- expired sessions
- remember-me behavior
- CSRF
- secure cookies
- HttpOnly
- Secure
- SameSite
- session fixation

Check whether sensitive authentication events are audited.

Do not accept plaintext passwords.

Do not accept reversible password encryption.

============================================================
9. OAUTH / OIDC / EXTERNAL IDENTITY
============================================================

This is a mandatory audit category.

Determine whether OAuth/OIDC is:

A. already implemented
B. partially implemented
C. only planned
D. absent

DO NOT invent implementation that does not exist.

If OAuth exists, inspect it directly.

If it does not exist, audit whether the identity architecture is READY
to support it safely.

The design MUST support an external identity abstraction.

Conceptually:

users
  |
  +-- external_identities
        |
        +-- provider
        +-- provider_subject
        +-- user_id
        +-- timestamps

External identity MUST be identified using the provider's stable subject
identifier, not email alone.

============================================================
10. GOOGLE OAUTH / OIDC
============================================================

Audit readiness for Google authentication.

Verify or require architecture for:

- authorization code flow
- state
- PKCE where applicable
- exact redirect URI
- issuer validation
- audience validation
- ID token validation
- nonce where applicable
- expiration validation
- signature validation
- stable provider subject
- secure client secret storage
- minimal scopes
- server-side token exchange where appropriate
- secure callback handling
- no tokens in URLs after processing
- no tokens in logs
- no secrets in React
- no client secrets in .env exposed to Vite
- account linking policy
- unlink policy
- audit trail

NEVER recommend:

"Find a user by email and automatically link Google."

Automatic email-only account linking is NOT acceptable as a default
identity-linking policy for this clinic system.

============================================================
11. META / FACEBOOK OAUTH
============================================================

Audit readiness for Meta/Facebook Login.

Treat Meta as another external identity provider.

Do not create provider-specific business logic throughout the application.

Use an abstraction such as:

ExternalIdentityProvider
ProviderResolver
ExternalIdentityService

The architecture should allow:

Google
Meta/Facebook
Microsoft
Apple

without duplicating identity/account logic.

Verify provider-specific validation can occur inside adapters.

Clinic authorization MUST remain Clinic-owned.

Google/Meta authentication proves identity.

It does NOT grant:

- tenant membership
- doctor role
- staff role
- admin role
- patient access
- billing access
- clinical access

============================================================
12. ACCOUNT LINKING
============================================================

Audit account-linking behavior.

Default policy should NOT automatically merge accounts solely because
emails match.

For an existing authenticated Clinic user:

External identity linking should require:

- authenticated Clinic session
- explicit user action
- provider authentication
- verified provider identity
- audit record

Unlinking must not accidentally destroy the user's only authentication
method unless the policy explicitly prevents that state.

============================================================
13. AUTHORIZATION
============================================================

Audit:

Authentication
    ↓
Tenant membership
    ↓
TenantContext
    ↓
Role
    ↓
Permission
    ↓
Capability
    ↓
Resource authorization

Verify authorization is enforced server-side.

Audit:

- policies
- gates
- middleware
- services
- repositories
- controllers
- route model binding
- exports
- file access
- API endpoints
- background jobs

Look specifically for:

IDOR
BOLA
mass assignment
horizontal privilege escalation
vertical privilege escalation

============================================================
14. ROLE / PERMISSION / CAPABILITY
============================================================

Verify:

- roles are not trusted from frontend
- permissions are server enforced
- capabilities are dynamically resolved
- subscription entitlements do not replace authorization
- role does not replace tenant isolation
- tenant does not replace resource authorization
- capability does not grant access by itself

Verify no hardcoded:

if ($plan === 'premium')

or equivalent.

Use:

Plan
→ Entitlement
→ Capability

as already established.

============================================================
15. API SECURITY
============================================================

Audit every API family.

Check:

- authentication middleware
- authorization
- validation
- request DTO/form requests
- response consistency
- pagination
- rate limiting
- mass assignment
- resource authorization
- error handling
- HTTP status codes
- canonical error registry
- CORS
- CSRF where applicable
- content types
- request size limits
- file upload controls

Check for:

- IDOR
- SQL injection
- command injection
- SSRF
- XSS
- open redirect
- path traversal
- unsafe deserialization

============================================================
16. CRYPTOGRAPHY
============================================================

Verify:

Passwords:
Argon2id

Sensitive recoverable fields:
AES-256-GCM or approved AEAD

Searchable encrypted fields:
encryption + HMAC strategy

Tokens:
cryptographically secure random values / HMAC as appropriate

Transport:
TLS

Verify:

- no hardcoded encryption keys
- no hardcoded secrets
- key purpose separation
- key versioning
- rotation readiness
- production KMS/HSM/Vault compatibility
- no secrets in git
- no secrets in frontend bundles
- no secrets in logs

Do not claim ISO certification.

Architecture may be aligned with relevant standards but is not certified
unless an actual certification exists.

============================================================
17. AUDIT LOGGING / SECURITY EVENTS
============================================================

Inspect audit logging.

Determine whether sensitive actions are auditable:

- login
- logout
- failed login
- password reset
- invitation
- role changes
- permission changes
- tenant changes
- patient access
- patient export
- file download
- account linking
- OAuth login
- account unlink
- subscription changes
- security-sensitive actions

Verify logs do not contain:

- passwords
- access tokens
- refresh tokens
- secrets
- unnecessary PHI

============================================================
18. PHI / PRIVACY
============================================================

Audit all asynchronous and realtime paths.

Verify no unnecessary PHI exists in:

- SSE payloads
- Web Push payloads
- queue payloads
- Redis transient data
- application logs
- exception messages
- URLs
- browser localStorage
- IndexedDB
- service worker caches
- analytics events

The frontend must not persist PHI in offline storage unless a future
explicit architecture gate approves it.

============================================================
19. LARAVEL CODING STANDARD
============================================================

Audit the actual PHP code for professional Laravel standards.

Check:

- PSR-12 / Laravel conventions
- strict typing where appropriate
- typed properties
- return types
- dependency injection
- constructor injection
- service boundaries
- thin controllers
- Form Requests
- Policies
- API Resources where appropriate
- Eloquent scopes
- transactions
- query efficiency
- N+1 problems
- mass assignment protection
- events/listeners/jobs
- configuration via config files
- environment variables only through config
- no env() calls scattered through application code
- exception handling
- logging
- meaningful naming
- no dead code
- no duplicated business logic
- no giant controllers
- no giant service classes
- no hidden static state

Do not demand patterns simply for pattern's sake.

Evaluate whether the architecture is maintainable.

============================================================
19A. BACKEND ENGINEERING EFFICIENCY & SINGLE-SOURCE-OF-TRUTH
============================================================

The backend must remain lightweight, maintainable, and resistant to
scope creep and duplication.

Audit the repository for unnecessary complexity.

The backend MUST follow these principles:

1. SINGLE SOURCE OF TRUTH

Every business rule should have one authoritative implementation.

Do not allow the same rule to be independently implemented in:

- controllers
- services
- models
- policies
- jobs
- commands
- React
- SQL
- multiple unrelated services

unless there is a deliberate architectural reason.

If the same business rule appears in multiple places, identify it as:

DUPLICATED BUSINESS LOGIC

and determine which layer should own it.

------------------------------------------------------------

2. NO SCOPE CREEP

Every service, controller, command, job, model, and domain module should
have a clear responsibility.

Identify:

- unrelated responsibilities
- speculative abstractions
- unused framework patterns
- unnecessary services
- unnecessary repositories
- unnecessary interfaces
- unnecessary DTO layers
- premature generalization
- duplicated helper systems
- features implemented outside their domain

Do not recommend architecture merely because it is fashionable.

The simplest correct architecture should be preferred.

------------------------------------------------------------

3. NO DUPLICATED QUERIES

Search for repeated queries that implement the same business rule.

Examples:

- repeated tenant filtering
- repeated branch filtering
- repeated authorization conditions
- repeated patient lookup logic
- repeated appointment lookup logic
- repeated entitlement resolution
- repeated notification lookup
- repeated status filtering

Determine whether duplication should be centralized through:

- domain services
- query scopes
- policies
- dedicated query methods
- reusable domain actions

Do NOT create abstractions solely to eliminate one trivial repetition.

------------------------------------------------------------

4. DATABASE-FIRST DATA COMPUTATION

The backend should not unnecessarily retrieve large datasets into PHP
only to calculate values that MySQL can calculate efficiently.

When computation is fundamentally relational or aggregate, prefer
database execution.

Examples include:

- COUNT
- SUM
- AVG
- MIN
- MAX
- EXISTS
- GROUP BY
- conditional aggregation
- joins
- filtering
- ordering
- pagination
- date-range aggregation
- duplicate detection
- existence checks

Example of BAD:

    Model::where(...)->get()

    foreach ($rows as $row) {
        $total++;
    }

when the result can be obtained with:

    COUNT(...)

Example of BAD:

    $records = Model::where(...)->get();

    foreach ($records as $record) {
        $total += $record->amount;
    }

when SQL SUM() is sufficient.

The objective is:

Database
    ↓
compute/filter/aggregate
    ↓
return only required result
    ↓
Laravel
    ↓
API response

NOT:

Database
    ↓
return thousands of rows
    ↓
PHP loops
    ↓
calculate
    ↓
discard most rows

------------------------------------------------------------

5. DO NOT MOVE EVERYTHING INTO SQL

Database-first computation does NOT mean all business logic belongs
inside SQL.

Keep application/domain logic in Laravel when the operation requires:

- multi-step business workflows
- external APIs
- provider orchestration
- cryptography
- complex domain algorithms
- authorization decisions
- side effects
- event orchestration
- queue processing

The auditor must distinguish:

DATA COMPUTATION
from
DOMAIN LOGIC.

------------------------------------------------------------

6. SELECT ONLY WHAT IS REQUIRED

Audit queries for:

- SELECT *
- unnecessary relationships
- unnecessary columns
- unnecessary eager loading
- loading full models for aggregate queries
- loading entire collections for existence checks
- loading entire collections for pagination counts
- loading data that is never returned

Prefer:

- select(...)
- exists()
- count()
- sum()
- aggregate queries
- cursor/chunk strategies where appropriate
- pagination

where they materially reduce work.

------------------------------------------------------------

7. N+1 QUERY AUDIT

Identify:

- relationships accessed inside loops
- repeated queries for the same resource
- repeated tenant lookups
- repeated permission lookups
- repeated capability queries
- repeated patient/appointment queries

Determine whether eager loading, joins, aggregates, caching,
or query restructuring is appropriate.

Do not blindly eager-load everything.

------------------------------------------------------------

8. AVOID UNNECESSARY PHP MEMORY USAGE

Identify code that:

- loads large collections unnecessarily
- transforms huge datasets in PHP
- creates unnecessary intermediate arrays
- duplicates database records in memory
- loads full models when scalar values are sufficient

Prefer database aggregation and streaming/pagination where appropriate.

------------------------------------------------------------

9. AVOID UNNECESSARY REDIS

Redis must not become a dumping ground for data that belongs in MySQL.

Use Redis for:

- cache
- queues
- transient coordination
- locks
- SSE replay acceleration
- rate limiting
- short-lived ephemeral state

Do not use Redis merely because it is faster.

MySQL remains authoritative for durable business data.

------------------------------------------------------------

10. AVOID UNNECESSARY API CALLS

Audit internal and external calls.

Identify:

- repeated API calls for the same data
- frontend requests that could be consolidated
- server-to-server calls that duplicate local data
- calls that should use database aggregation
- calls made repeatedly within loops

The objective is:

FEW, INTENTIONAL, AUTHORITATIVE OPERATIONS.

------------------------------------------------------------

11. AVOID FAT CONTROLLERS

Controllers should primarily:

- receive request
- validate request
- authorize
- invoke appropriate domain/application service
- return response

Controllers should NOT contain:

- large business workflows
- duplicated queries
- complex calculations
- authorization rules scattered inline
- provider orchestration
- repeated tenant logic

------------------------------------------------------------

12. AVOID FAT SERVICES

Services should also have focused responsibilities.

Identify services that have become:

- "God services"
- unrelated business domains
- giant conditional trees
- provider-specific logic mixed with domain logic
- multiple unrelated workflows

Do not solve a large service by creating dozens of tiny meaningless
classes.

Prefer cohesive domain responsibilities.

------------------------------------------------------------

13. QUERY / DOMAIN / PRESENTATION SEPARATION

Verify a clean responsibility boundary:

MySQL
    ↓
data persistence and relational computation

Laravel Domain/Application layer
    ↓
business rules and workflows

API layer
    ↓
transport and serialization

React
    ↓
presentation and interaction

React must NOT recreate authoritative backend calculations.

------------------------------------------------------------

14. PAGINATION IS DEFAULT FOR LARGE COLLECTIONS

Identify endpoints that can return unbounded collections.

Verify appropriate use of:

- pagination
- cursor pagination
- limits
- filtering
- sorting

Do not return entire patient, appointment, notification, audit,
or transaction tables to the browser.

------------------------------------------------------------

15. BACKEND LIGHTWEIGHT TEST

For every major backend module ask:

1. Can this responsibility be removed?
2. Is this responsibility duplicated elsewhere?
3. Can this query be performed more efficiently in MySQL?
4. Are unnecessary rows loaded?
5. Are unnecessary columns loaded?
6. Are unnecessary API calls made?
7. Is Redis being used unnecessarily?
8. Is this service doing another domain's work?
9. Is this calculation duplicated in React?
10. Is this business rule implemented in more than one place?

Record material findings.

============================================================
20. REACT / TYPESCRIPT CODING STANDARD
============================================================

Audit the existing frontend if present.

Verify:

- TypeScript strictness
- no unnecessary any
- typed API contracts
- component boundaries
- reusable components
- hooks
- error handling
- loading states
- empty states
- form validation
- query caching
- mutation handling
- authorization-aware UI
- route protection
- code splitting
- lazy loading
- skeleton loading
- accessibility

Frontend authorization MUST NEVER be treated as the security boundary.

============================================================
21. FRONTEND STACK COMPLIANCE
============================================================

If frontend exists, verify use of the approved stack:

React 19
TypeScript
shadcn/ui
Radix
Tailwind
Lucide
TanStack Query
TanStack Table
React Hook Form
Zod
Motion for React
Recharts where necessary

Do not introduce competing UI libraries without architectural justification.

Do not permit:

- random component libraries
- duplicated styling systems
- inline design systems
- inconsistent theme tokens
- hardcoded colors everywhere

============================================================
22. LIGHT / DARK / SYSTEM THEME
============================================================

Audit readiness for:

Light
Dark
System

Verify architecture supports:

- semantic theme tokens
- persisted preference
- OS preference
- no flash of incorrect theme
- accessible contrast
- dark skeletons
- dark dialogs/forms/tables
- reduced motion

No hardcoded colors should undermine theme support.

============================================================
23. REDIS / QUEUE / SCHEDULER
============================================================

Verify:

- Redis configuration
- queue configuration
- failed jobs
- retry policies
- worker execution
- scheduler registration
- overlapping job prevention
- job payloads
- job idempotency
- tenant context handling
- no model/PHI-heavy queue payloads
- graceful failure
- logging
- monitoring hooks

============================================================
24. SSE / OCTANE
============================================================

Verify existing Runtime v6 implementation remains intact.

Check:

- REST + SSE only
- no Reverb
- no WebSockets
- Octane lifecycle
- no static mutable request state
- heartbeats
- disconnect detection
- PHI-free payloads
- Last-Event-ID
- Redis replay
- MySQL fallback
- tenant/branch authorization
- reconciliation_required behavior

Do not redesign the runtime.

============================================================
25. PWA
============================================================

Audit:

- service worker
- cache strategy
- offline shell
- update strategy
- stale assets
- authentication behavior
- push subscriptions
- push privacy
- no PHI cache
- no PHI IndexedDB
- no unsafe offline writes

Clinical writes remain online-required unless another architecture gate
explicitly approves offline clinical writes.

============================================================
26. DEPENDENCY / PACKAGE AUDIT
============================================================

Inspect:

composer.json
composer.lock
package.json
package-lock.json / pnpm-lock / yarn.lock

Check:

- Laravel version
- PHP compatibility
- React version
- dependency duplication
- abandoned packages
- suspicious packages
- unnecessary packages
- conflicting libraries
- known security concerns if detectable
- development-only packages leaking into production
- Reverb/WebSocket packages
- SQLite dependencies/configuration

Do not recommend dependency upgrades blindly.

Identify actual compatibility concerns.

============================================================
27. CONFIGURATION / ENVIRONMENT AUDIT
============================================================

Inspect:

.env.example
config/*
bootstrap/*
public/*
Vite configuration
Docker/XAMPP configuration if present

Verify:

- no secrets committed
- production secrets externalized
- APP_DEBUG disabled in production
- secure APP_KEY handling
- database configuration
- Redis configuration
- queue configuration
- mail configuration
- OAuth configuration
- storage configuration
- CORS
- session configuration
- filesystem configuration

============================================================
28. ERROR HANDLING
============================================================

Verify canonical API error handling.

At minimum preserve the established:

403
404
409
422
500

Check:

- no stack traces exposed
- no SQL errors exposed
- no secrets exposed
- no PHI leaked through errors
- consistent machine-readable errors
- correlation/request IDs where appropriate

============================================================
29. PERFORMANCE / SCALABILITY
============================================================

Audit:

- N+1 queries
- missing indexes
- excessive queries
- large payloads
- unbounded queries
- pagination
- eager loading
- Redis usage
- queue usage
- SSE connection behavior
- Octane memory safety
- frontend bundle size
- route code splitting
- component lazy loading

Do not optimize prematurely.

Identify only material issues.

============================================================
30. TESTING STANDARD
============================================================

Inspect actual tests.

Determine whether there are:

- unit tests
- feature tests
- authorization tests
- tenant isolation tests
- database constraint tests
- concurrency tests
- security tests
- OAuth tests if OAuth exists
- API tests
- frontend tests if frontend exists

Look for tests that merely assert implementation details instead of
actual security behavior.

Passing tests do NOT automatically equal architectural correctness.

============================================================
31. KNOWN TECHNICAL DEBT
============================================================

The previous Runtime audit reported an occasional deadlock in:

Tests\Feature\Patient\ChartNumberTest

This is currently considered outside the Runtime gate.

However, inspect it.

Determine:

- exact cause
- whether it represents a real production concurrency problem
- whether retry logic is required
- whether the schema/locking strategy is flawed
- whether it should block future gates

Do not silently ignore it.

============================================================
32. SCOPE CONTROL
============================================================

Do not redesign the architecture.

Do not implement missing features.

Do not add OAuth.

Do not add Google login.

Do not add Facebook login.

Do not build the UI.

Do not modify code.

Only determine whether the foundation is ready.

============================================================
33. REQUIRED SECURITY ATTACKS
============================================================

Attempt to reason through these attacks:

1. Tenant A user attempts Tenant B patient access.
2. User belonging to multiple tenants changes tenant_id in request.
3. User changes branch_id in request.
4. User changes patient_id in URL.
5. User changes appointment_id.
6. User changes notification_id.
7. User changes export ID.
8. User changes file ID.
9. User changes user_id.
10. User changes role ID.
11. User changes capability.
12. User changes subscription/plan identifiers.
13. User attempts OAuth account takeover through email matching.
14. OAuth callback replay.
15. OAuth state manipulation.
16. OAuth redirect manipulation.
17. Session fixation.
18. Session theft.
19. CSRF.
20. XSS.
21. SQL injection.
22. IDOR/BOLA.
23. Cross-tenant push delivery.
24. Cross-tenant SSE replay.
25. PHI leakage through logs.
26. PHI leakage through queue payloads.
27. PHI leakage through push.
28. PHI leakage through browser storage.
29. Unauthorized export.
30. Unauthorized file download.

For each, determine whether the actual repository prevents it.

============================================================
34. CODING STANDARD VERDICT
============================================================

Do not judge code merely on formatting.

Classify engineering quality:

A. Production-standard
B. Acceptable but needs improvement
C. Architectural concern
D. Security concern
E. Critical defect

Explain evidence.

============================================================
35. REQUIRED OUTPUT
============================================================

Return EXACTLY this structure:

VERDICT
🟢 PASS / 🟡 CONDITIONAL PASS / 🔴 FAIL

1. Executive Summary

2. Repository & Environment Verification
   - stack verified
   - PHP version
   - Laravel version
   - React version
   - database
   - Redis
   - queue
   - scheduler
   - Octane
   - frontend dependencies
   - commands executed

3. Database Architecture Audit

4. Data Integrity & Constraints

5. Tenant Isolation Audit

6. Branch Isolation Audit

7. Identity Architecture

8. Authentication & Session Security

9. Authorization / RBAC / Capability

10. OAuth / OIDC Architecture

11. Google OAuth Readiness

12. Meta/Facebook OAuth Readiness

13. External Identity / Account Linking

14. API Security

15. Cryptography & Secrets

16. Audit Logging / Privacy

17. PHI Security

18. Laravel Coding Standards

19A. Backend Engineering Efficiency

19. React / TypeScript Standards

20. Frontend Stack Compliance

21. Redis / Queue / Scheduler

22. SSE / Octane

23. PWA

24. Dependencies

25. Configuration / Environment

26. Error Handling

27. Performance / Scalability

28. Testing Quality

29. Known Technical Debt

30. Security Attack Results

31. Scope / Architecture Consistency

32. Findings

   CRITICAL
   HIGH
   MEDIUM
   LOW

33. Required Fixes

34. Gate 3 Readiness
