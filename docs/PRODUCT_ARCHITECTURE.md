# Product architecture and delivery plan

## Product modes

### Individual
- One personal account and one or more accessible patient profiles (subject to current API permissions).
- Personal medicine plan, dose reminders, dose history, refill tracking and caregiver sharing.
- Android-first experience; the existing responsive web application remains available.

### Enterprise
An organisation is a tenant. A tenant can have one or more sites/departments and paid staff seats.

Initial roles:
- **Owner / organisation admin:** organisation profile, subscription, seat allocation, branches and policy.
- **Manager:** staff, patient assignments, shifts, dashboards and operational reports.
- **Doctor:** assigned patient overview, prescription and care-plan workflows.
- **Nurse:** assigned patient medication rounds and administration records.
- **Caretaker:** assigned patient care tasks and explicitly permitted medication workflows.

Permissions must be enforced by the API on every request. A user can belong to more than one organisation, and active organisation context must be explicit.

## Commercial packaging

Initial packaging proposal (pricing is intentionally not fixed yet):
- Starter: 4 staff seats.
- Growth: 10 staff seats.
- Enterprise: negotiated/custom seat count, multiple departments/sites and support options.

Seat counting should apply to active staff memberships, not patients. Patient count, storage, audit retention, integrations and support can become separate commercial dimensions after customer discovery. Billing provider and tax treatment for India need a separate decision.

## Core domain model

- Organisation
- OrganisationSite / Department
- User
- OrganisationMembership (role, status, invitedAt, acceptedAt)
- Subscription (plan, seatLimit, status, billingPeriod)
- Patient
- PatientAssignment (staff, patient, scope, effective dates)
- MedicineOrder / MedicineSchedule
- DoseOccurrence
- MedicationAdministration (patient, dose, actor, status, administeredAt, notes)
- AuditEvent

Every enterprise-owned record carries an organisation/tenant identifier. The server must validate that patient, staff membership, assignment and dose all belong to the same tenant. Do not rely on a client-supplied tenant ID as proof of access.

## App surface

- Android: individual reminders and staff mobile workflows.
- Tablet: adaptive Android layout for ward/clinic rounds and manager workflows.
- Web: organisation setup, staff and seat management, patient assignment, reports and subscription administration.
- Shared API and identity layer: tenant isolation, RBAC, audit trail, feature entitlements and billing.

## Reminder reliability

- Persist reminder definitions locally before scheduling.
- Use AlarmManager exact alarms only after checking exact-alarm access; explain and request special access where Android requires it.
- Ask for notification permission at a contextual point on Android 13+.
- Recreate pending alarms after reboot and app replacement from the persisted local schedule.
- WorkManager is for deferrable sync only; it is not a replacement for exact alarms.
- Reconcile server changes on sign-in, app resume and explicit refresh; cancel/update obsolete alarms.
- Android OEM battery policies, user force-stop, revoked permissions, DND and notification settings can still affect delivery. Provide diagnostics and setup guidance.
- Alarm notification is a reminder, not proof that a dose was taken. Dose status must be recorded explicitly.

## Delivery phases

1. Native Android shell, build pipeline and mode selection.
2. Individual auth and API integration using verified existing API contracts.
3. Room schedule cache, exact alarm lifecycle, reboot restore, snooze/dismiss and action sync.
4. Enterprise API: tenants, memberships, roles, invitations, seats and audit events.
5. Enterprise patient assignment, medication administration, missed-dose workflow and reports.
6. Web manager console, billing, support tooling and hospital pilot hardening.

## Security and clinical readiness gates

- Tenant isolation tests for every enterprise query and mutation.
- RBAC matrix tests and audit coverage.
- Encryption in transit and at rest; secure token storage; no secrets in source control.
- Consent, data retention, deletion/export and incident response policy.
- Clinical workflow review with qualified hospital staff.
- Clear distinction between prescribed schedule, reminder, and administration record.
- No autonomous clinical recommendations or dosage changes.
