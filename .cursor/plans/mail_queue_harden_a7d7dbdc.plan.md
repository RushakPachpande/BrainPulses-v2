---
name: Mail queue harden
overview: "Honest assessment: recipient isolation and per-registration queuing already work. Harden only the spike path so pending mail is never stranded when Redis/queue capacity fills, and unexpected worker errors cannot leave a log stuck as queued forever. No queue rewrite."
todos:
  - id: pending-drain
    content: Batch + loop requeuePending; run on a 60s interval in worker.ts
    status: completed
  - id: stuck-queued
    content: Mark ContestEmailLog failed on unexpected mail.registration errors in processors
    status: completed
  - id: mail-priority
    content: Enqueue mail.registration with higher BullMQ priority than default bulk jobs
    status: completed
  - id: docs-env
    content: Short QUEUE_SYSTEM + prod example notes for concurrency and pending overflow
    status: completed
  - id: verify
    content: Tests for requeue/stuck-failed; confirm isolation unchanged
    status: completed
isProject: false
---

# Registration mail queue hardening (spikes, no lost mail)

## What already works (do not rewrite)

These are real, not aspirational. Leave them alone unless a bug is proven:

- **One registration → one initial email log**, job payload is only `{ organizationId, logId }` in [`deliver.ts`](api/src/modules/mail/deliver.ts) / [`types.ts`](api/src/lib/queue/types.ts). Recipient, Registration ID, and placeholders are loaded from **that** submission at send time — A’s content cannot be built from B’s row.
- **Idempotent initial send** via partial unique index on `(submission_id)` for `kind=registration` and status in `pending|queued|sent`.
- **Registration HTTP does not depend on provider success** (`safelyQueueEmail` + enqueue catch leaves `pending`).
- **Token refresh under row lock**; revoked refresh → Needs reconnect / fail that log, worker stays up.
- **BullMQ retries** for temporary provider errors (`RetryableMailError`); production uses Redis + [`brainpulses-worker`](api/src/worker.ts) with `QUEUE_INLINE=false`.

Cross-mailbox mix-ups are not the open issue. **Stranded pending / stuck queued under backlog** is.

```mermaid
flowchart LR
  Reg[Registration commit] --> Log[ContestEmailLog pending]
  Log --> Enq[enqueue mail.registration]
  Enq -->|ok| Queued[status queued]
  Enq -->|Redis down or queue full| StayPending[status pending]
  Queued --> Worker[Worker loads by logId]
  StayPending --> Sweep[Periodic requeue]
  Sweep --> Enq
  Worker --> Sent[sent] 
  Worker --> Fail[failed or skipped]
```

## Target load

~100–200 registrations/min. Above that, **backlog is allowed**; nothing may be dropped. Shared queue with imports/reports stays; do **not** split queues for this rate.

Throughput note (ops, not a code rewrite): default `QUEUE_CONCURRENCY=2` may backlog at the high end if each Graph/Gmail call is ~1s. Prefer documenting a modest prod bump (e.g. concurrency **4**) in [`api/.env.prod.example`](api/.env.prod.example) / queue docs rather than inventing a second system. Provider throttling still applies.

## Necessary code changes only

### 1. Periodic pending drain (required)

Today [`requeuePending`](api/src/modules/mail/deliver.ts) runs **once** on worker start and `take: 20`. After a spike that hits `QUEUE_MAX_WAITING` or a brief Redis blip, hundreds of `pending` rows can sit forever.

- Change `requeuePending` to process in **batches** (e.g. 50) and loop until a batch is empty or enqueue starts failing on capacity (then stop; next tick retries).
- In [`worker.ts`](api/src/worker.ts), call it on an interval (e.g. every **60s**, `unref`), same pattern as the temp-file sweep — in addition to startup.
- Keep enqueue failures soft: log stays `pending` with `Waiting to send.` (already true).

### 2. Never leave a log stuck `queued` on unexpected errors (required)

In [`processors.ts`](api/src/lib/queue/processors.ts), non-retryable throws from `mail.registration` currently return `{ kind: 'mail', status: 'failed' }` **without** updating `ContestEmailLog`, so the people list can show Queued forever.

- On unexpected error (not `RetryableMailError`): mark that log `failed` with a short safe reason (no secrets), then return failed.
- Prefer a small helper next to deliver (e.g. `markMailLogFailed(logId, organizationId, reason)`) so status updates stay in the mail module.

### 3. Prefer mail over heavy jobs during mixed load (small, justified)

Registration spikes often overlap quiz/report exports on the **same** BullMQ queue. When enqueueing `mail.registration`, set a **higher priority** (BullMQ: lower number = higher priority) so mail drains ahead of bulk import/export when both wait. One-line option at the `enqueueJob` call site — not a new queue.

### 4. Docs / env examples only where useful

- Note in [`docs/QUEUE_SYSTEM.md`](docs/QUEUE_SYSTEM.md) (short): mail jobs use pending DB overflow + worker requeue; raise `QUEUE_CONCURRENCY` carefully for ~200/min; worker must stay up.
- Comment suggested prod concurrency in [`api/.env.prod.example`](api/.env.prod.example) if missing — no inventing new env vars.

## Explicitly out of scope (no waste edits)

- No change to placeholder/render isolation or registration transaction shape.
- No separate Redis queue for mail.
- No BrainPulses hourly/daily send caps.
- No provider rate-limiter framework unless we later see sustained 429s after concurrency tuning.
- No admin UI redesign for queue depth (Failed + Resend already cover permanent failures).

## Verification

- Unit/integration: pending rows are requeued when Redis accepts work; capacity rejection leaves `pending` and a later requeue succeeds.
- Processor: forced throw on mail job marks log `failed`.
- Regression: two concurrent deliveries still bind `to` + `{registration_id}` to their own `submissionId` (existing mail tests + a focused assert if cheap).
- Ops check: production `brainpulses-worker` running, `QUEUE_INLINE=false`, `EMAIL_TRANSPORT=live`, stable `SETTINGS_ENCRYPTION_KEY`.
