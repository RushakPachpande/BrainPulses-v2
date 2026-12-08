---
name: Staff audit log
overview: Add a super-admin-only, append-only staff audit log with before/after detail, search, seven export formats, and password-confirmed rollback only when the stored snapshot still matches the database.
todos:
  - id: skeleton
    content: Append-only staff_audit_logs, redaction, after-commit writer, super-admin list and detail for sponsor update
    status: completed
  - id: coverage
    content: Classify and record every staff mutation plus login, logout, and failed login
    status: completed
  - id: export
    content: Export the active filter to CSV, Excel, PDF, JSON, XML, HTML, and Markdown
    status: completed
  - id: rollback
    content: Password-confirmed rollback when the snapshot still matches, with refusal reasons and a new log row
    status: completed
isProject: false
---

# Staff audit log

Super admins get a searchable, exportable history of **admin and super-admin** actions, stored in a new append-only table. Rollback is offered only when a stored snapshot can still be applied exactly. Participant actions stay out of this log.

## What already exists

- [`api/src/lib/audit.ts`](api/src/lib/audit.ts) writes `audit_events` ([`AuditEvent`](api/prisma/schema.prisma)) with an action name and a small metadata blob. It does **not** store before/after values, so nothing already logged can be undone.
- [`api/src/modules/audit/routes.ts`](api/src/modules/audit/routes.ts) lists those rows for `super_admin` only and hides metadata on the list. There is **no admin page**.
- That table is not isolated: deleting an organization cascades into it, and deleting a user sets `actor_user_id` to null. There is no delete API, but the database can still remove rows.
- About 70 staff mutations already call `writeAudit` (users, participants, banks, activities, contests, mail, settings, attempts, results, registrations). Login and logout are not logged. Several writes fan out across many rows (imports, publish, cascade deletes).

The thin `audit_events` writer stays so current behavior does not change. The new log is a separate table and the only one the screen reads.

## What will be stored

New `staff_audit_logs` table, **no foreign keys** and no Prisma relations. Actor id, name, email, and role are copied onto the row so deleting a user or organization cannot blank or remove the log.

Each row records: time, actor, action, target type and id, a short summary, and each changed field’s before and after value (including question text and answers). Passwords, hashes, tokens, secrets, and session cookies are redacted and those actions are never reversible. A denormalized `search_text` column supports search without scanning JSON.

The business change commits first. The log insert runs after that, in its own write. If the insert fails, the admin action still stands and the error is logged on the server. A failed action writes no success row. The log insert does not update any other table.

A database trigger rejects `UPDATE` and `DELETE` on `staff_audit_logs`. There is no delete or edit API. A database superuser can still drop the table; the app cannot.

## Rollback rules

Rollback is a new log row. It never edits or deletes the original row. The super admin must type their **current** password. The field uses `autoComplete="off"`, a non-password name, and stays read-only until focused so the browser does not suggest or fill it. Wrong or empty password changes nothing and writes a non-reversible “rollback denied” row (no password stored).

Apply runs in one transaction. It re-reads the target and compares it to the stored “after” snapshot. Any mismatch aborts the whole rollback.

```mermaid
flowchart TD
  start[Rollback requested] --> pwd{Password matches current super admin}
  pwd -->|no| deny[Write rollback_denied and stop]
  pwd -->|yes| kind{Action class}
  kind -->|secret bulk email file cascade schema| refuse[Write rollback_refused with reason]
  kind -->|single update create or delete| later{Later staff log on same target}
  later -->|yes| refuse
  later -->|no| match{Current rows equal stored after snapshot}
  match -->|no| refuse
  match -->|yes| apply[Restore update reinsert delete or remove created row]
  apply --> ok[Write rollback row that can itself be undone]
```

**Reversible when the snapshot still matches**

- One-row update (user profile except password, settings fields that are not secrets, sponsor, contest, bank, question, template, participant, activity fields, registration assign/unassign of one row).
- One-row create, if no child rows were added later. Rollback deletes that row.
- One-row delete that did not cascade, if the parent still exists and unique keys are free. Rollback inserts the saved row back.
- A successful rollback, while its restored state is still intact. Undoing it reapplies the previous values.

**Refused, with a reason on the row**

- A later staff action touched the same target.
- Current row does not match the stored after-image (edited outside this log, or a race).
- Create gained child rows afterward.
- Reinsert hits a unique conflict or a missing parent.
- Bulk and fan-out: imports, bulk question delete, publish/unpublish (they update many result rows), give-quiz batches.
- Cascade deletes: activity, round, user-complete, contest form, attempt delete that removes answers and results.
- Secrets and credentials: password change, password reset, mail OAuth connect, anything whose values were redacted.
- Side effects already outside the database: email sent, file bytes uploaded or removed. Changing an image **id** on a row is reversible only while that file row still exists; the file bytes are not restored.
- Reads and exports, login, logout, and failed login (logged, nothing to restore).
- Schema migrations (not application actions).
- Two super admins rolling back the same row: one transaction wins; the other is refused because the snapshot no longer matches.

Participant attempts, answers, and logins are not written to this table.

## UI

Super-admin-only item in Settings in [`admin/src/layouts/admin-layout.tsx`](admin/src/layouts/admin-layout.tsx). Admins do not see the route. List page follows the existing list chrome (search, filters, table, pagination). Detail page shows actor, time, target, field-by-field before/after, and either **Rollback** or the reason it cannot be rolled back.

Filters: user, action, target type, date range, reversible yes/no, and free text (name, email, action, target id, field names and values).

## Export

Same filter as the list, generated by the API, super admin only. Formats: CSV (existing cell sanitizer), Excel via `exceljs` already in `api/`, JSON, XML, HTML, Markdown, and PDF via `pdfkit` added in `api/`. Exports include the field diff. Cap at 10,000 rows; the response says when the cap is hit. Formula-looking cells are neutralized in CSV, Excel, and HTML.

## Slices

1. **See one real change.** Append-only table, redaction, after-commit writer, and super-admin list plus detail for sponsor update (before/after, search by that user and action). Trigger blocks update/delete. Tests: success row, secret redaction, failed sponsor save writes nothing, admin gets 403.
2. **Cover staff mutations.** Every admin and super-admin mutation, plus login, logout, and failed login, writes a classified row (reversible or reason). Old `audit_events` writes stay. Tests for one update, one single create, one single delete, one bulk, and one secret action.
3. **Export the current filter** in all seven formats, including the cap and CSV injection cases.
4. **Rollback.** Password gate, match check, restore update/create/delete, refusal reasons, rollback-of-rollback, and concurrent refusal. UI button and typed password dialog.