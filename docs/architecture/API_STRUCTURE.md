# API Structure and Service Contracts

**Status: Implemented for local UAT.** Canonical contract: [`api/openapi.yaml`](../../api/openapi.yaml).

## Current state
Express 5 API on port **3002** (`api/`) with Prisma/Postgres, Redis, and BullMQ. Admin and participant call live endpoints when `VITE_USE_FIXTURES=false`. Routers are mounted in [`api/src/app.ts`](../../api/src/app.ts) and live in `api/src/modules/<module>/routes.ts`. Background jobs are described in [`../QUEUE_SYSTEM.md`](../QUEUE_SYSTEM.md).

Outside `/api`: `GET /health` (liveness) and `GET /health/ready` (Postgres + Redis; 503 when either fails).

## Module inventory
| Mount | Module | Caller | Covers |
|---|---|---|---|
| `/api/auth` | `auth` | both | Admin sign-in, organization select, refresh, sign-out, session; participant Unique ID sign-in, phone OTP, login options and login image |
| `/api/public/contest-forms` | `contest-forms` | public | Read a published registration form by slug and submit it |
| `/api/contest-forms` | `contest-forms` | admin | Create, edit, preview, and delete registration forms; registrants, email preview/test, resend registration email |
| `/api/participant` | `participant-portal` | participant | Profile (`/me`), portal pages, assigned activities and results |
| `/api/participants` | `participants` | admin | Participant records, Excel import (queued) and sample sheet |
| `/api/sponsors`, `/api/contests` | `sponsors`, `contests` | admin | Sponsors and contests with images |
| `/api/users` | `users` | admin | Admin users, roles, per-kind access, set another user's password |
| `/api/activities` | `activities` | admin | Quizzes and assessments: wizard data, rounds, banks, question import, publish/archive; reattempt grants under `/:id/reattempts` |
| `/api/banks` | `banks` | admin | Question banks and questions, Excel import (queued) and export, hard delete |
| `/api/registrations` | `registrations` | admin | Registrations per activity, manual registration |
| `/api/attempts` | `attempts` | participant | Start, resume, save, advance, abandon, submit (idempotent) |
| `/api/admin/attempts` | `attempts` | admin | Disqualify, requalify, delete an attempt |
| `/api/results` | `results` | admin | Result list and detail, publish, regrade, delete |
| `/api/quiz-reports`, `/api/assessment-reports` | report modules | admin | Per-quiz and per-round results, publish/unpublish, marks import, Excel export (queued) |
| `/api/dashboard` | `dashboard` | admin | Dashboard summaries |
| `/api/settings/email-accounts` | `mail` | admin | Microsoft / Google / Zoho mailboxes, OAuth connect, test send, delete |
| `/api/settings/email-templates` | `mail` | admin | Organization HTML template library |
| `/api/settings` | `settings` | admin | General settings, participant login image |
| `/api/audit` | `audit` | admin | Audit events |
| `/api/files` | `files` | both | Uploads, image library, signed downloads |
| `/api/jobs` | `jobs` | admin | Job status and download for queued work |

## Conventions in use
- Every admin router uses `requireAuth`, `requireUser`, and `withTenantContext`; the Prisma tenant extension scopes queries to the caller's organization. Participant routers use `requireParticipant` instead of `requireUser`.
- Writes need `full` access for the activity kind (or `super_admin`). View-only users get **403**.
- Request bodies, params, and queries are validated with Zod. Errors use one shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid fields.",
    "requestId": "server-generated-id",
    "fields": { "name": "This field is required." }
  }
}
```

- Long-running work returns **202** with a `jobId`; clients poll `/api/jobs/:jobId`.
- Rate limits apply per login token and per IP; auth routes have their own limiter.

## Principles
Use HTTPS outside local development; enforce server-side auth/tenant scope; validate path/query/body/files; return only authorized fields; use consistent errors and pagination; make retry-sensitive mutations idempotent; document limits; maintain typed service contracts; never expose privileged DB keys in browser code.

## HTTP and list conventions
Use GET for safe reads, POST for creation/operations, PUT for replacement, PATCH for partial updates. Document 200/201/204 and error statuses (400/401/403/404/409/422/429/500). Allowlist sort/filter fields, use stable ordering and cursor pagination for large lists, limit search input and sync URL state where useful.

## Assessment contract
Server validates eligibility and owns start/deadline/submission timestamps. Answer saves return acknowledgment/revision. Submission is idempotent. Concurrent edits have explicit behavior. Answers/results are released only when allowed. State transitions and rate limits are server-enforced.

## Import/export
Define format/encoding/size/schema version; validate server-side; return row-level errors; prevent CSV formula injection; enforce scope and audit exports.

## Required artifacts
OpenAPI/provider contract, auth sequence, endpoint-permission matrix, error catalogue, pagination rules, idempotency/concurrency, rate/upload/export limits, version/deprecation policy and contract tests.
