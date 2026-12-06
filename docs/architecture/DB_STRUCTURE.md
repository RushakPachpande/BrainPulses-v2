# Database Structure and Data Model

**Status: Implemented.** The schema of record is [`api/prisma/schema.prisma`](../../api/prisma/schema.prisma); migrations live in `api/prisma/migrations/`. This page summarizes it and keeps the modeling rules.

## Current state
PostgreSQL via Prisma. Multi-tenant with a shared database: tenant-owned rows carry `organizationId`, and the Prisma tenant extension in `api/src/lib/prisma.ts` scopes queries to the caller's organization (see [`DEPENDENCY_MAP.md`](DEPENDENCY_MAP.md)). Admin fixtures (`VITE_USE_FIXTURES=true`) exist only for DEV builds.

| Domain | Models | Notes |
|---|---|---|
| Tenancy and staff | `Organization`, `User`, `Membership` | Membership holds `role` (`super_admin` / `admin`) and `assessmentAccess` / `quizAccess` (`full` / `view`) |
| Participants | `Participant` | Unique ID (`code`), phone, cohort; signs in by code or OTP |
| Sponsors and contests | `Sponsor`, `Contest` | Contest belongs to a sponsor; both reference an image `FileObject` |
| Questions | `QuestionBank`, `Passage`, `Question`, `QuestionVersion`, `QuestionOption` | Versions keep scoring stable after edits; answer keys stay out of participant payloads |
| Activities | `Activity`, `ActivityBank`, `ActivityRound`, `ActivityRoundBank` | One model for quizzes and assessments (`kind`); assessments have rounds, each with its own banks and settings (JSON) |
| Registration forms | `ContestRegistrationForm`, `ContestFormQuiz`, `ContestFormSubmission` | Public form per contest, the activities it assigns, and each submission |
| Registration | `Registration` | Participant ↔ activity assignment |
| Attempts | `Attempt`, `AttemptResponse`, `ReattemptGrant` | Server-owned timing and revision; grants allow continue or restart |
| Results | `Result`, `ResultRevision` | Release state for publish/unpublish; each revision records a score change and its reason |
| Email | `EmailAccount`, `EmailTemplate`, `EmailOAuthState`, `ContestEmailLog` | OAuth mailboxes (Microsoft / Google / Zoho) with encrypted secrets, template library, and a log row per registration email |
| Settings and notices | `Setting`, `Notification` | Grouped key/value settings per organization; organization event notices |
| Audit and files | `AuditEvent`, `FileObject` | Audit trail for admin and participant actions; upload metadata (files on disk under `UPLOAD_DIR`) |

## Modeling rules
Document ownership, lifecycle, uniqueness, relationships and policies. Use stable internal IDs and separate human-readable IDs. Enforce integrity with DB constraints. Define timestamp/timezone semantics. Soft-delete only with a documented need. Index real query patterns. Migrations are the schema source of truth. Keep answer keys out of broad read models.

## Tenancy
Decided: shared database with organization scope enforced in the API (Prisma extension), not Postgres RLS. Every tenant-owned record needs an ownership path and server enforcement for reads, writes, exports and files. Cross-tenant denial is tested in `api/test/tenancy.test.ts` and `api/test/tenant-scope.test.ts`.

## Assessment integrity
Model approved attempt states, server-owned timing, idempotent submission, acknowledged answer saves, reconnect behavior, score versioning and controlled answer/result release. Finalize only after timer, autosave, retake, late-submission, randomization and grading rules are approved.

## Security/privacy
Use approved identity provider; least privilege; server/database policies; private storage; upload validation; restricted audit; retention/deletion/export policy. Legal applicability needs qualified review.

## Migration workflow
Write versioned migration → test from clean DB → test constraints/policies → review destructive/locking impact → backup → controlled deploy → verify integrity → document rollback/forward-fix. Record emergency manual changes as migrations.

Local commands: `npm run db:migrate` (create/apply in development), `npm run db:deploy` (apply only, production), `npm run db:reset` (drop and re-run; development only).

## Still open
Data classification and retention matrix, PII deletion/export policy, and a rehearsed backup/restore procedure.
