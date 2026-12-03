---
name: Mailbox delete harden
overview: Keep automatic OAuth token refresh as it works today. Harden email-account delete so history stays visible, the deleted account cannot send again, forms/rules fall back cleanly, and the admin must pass a detailed warning plus password confirm. Re-adding the same mailbox later remains a new Connect flow.
todos:
  - id: delete-api
    content: "Password-gated deleteAccount: fail pending/queued logs, null form account, scrub rule JSON, delete row"
    status: completed
  - id: delete-ui
    content: confirmSensitiveDelete warning + password; pass password on DELETE; brief auto-refresh copy
    status: completed
  - id: delete-tests
    content: Cover scrub + pending-fail behavior; run typecheck/lint on touched packages
    status: completed
isProject: false
---

# Mailbox one-time setup and safe delete

## Already true (no refresh redesign)

[`accessTokenFor`](api/src/modules/mail/accounts.ts) already refreshes expired access tokens under a row lock before send, and stores a rotated refresh token when the provider returns one. A revoked grant marks **Needs reconnect**; that is the only admin re-setup path. No background refresh job and no change to that behavior.

Optional copy tweak on [`admin/src/pages/settings-email-accounts.tsx`](admin/src/pages/settings-email-accounts.tsx): one short note that tokens renew automatically after Connect, and reconnect is only needed if the provider revokes access. Leave **Secret expires on** as an optional reminder (client secrets cannot auto-renew).

## Delete behavior

```mermaid
sequenceDiagram
    participant Admin
    participant Api
    participant Db

    Admin->>Admin: Show warning dialog and request password
    Admin->>Api: DELETE request with password
    Api->>Api: verifyActingUserPassword
    Api->>Db: Fail pending or queued logs for account
    Api->>Db: Set form emailAccountId to null
    Api->>Db: Scrub accountId from rule JSON
    Api->>Db: Delete EmailAccount row
    Note over Db: OAuth states cascade
    Note over Db: Log accountId is set to null
    Note over Db: Sent history is retained
```

Implement in [`deleteAccount`](api/src/modules/mail/accounts.ts) inside one transaction:

1. Verify the signed-in admin password (same pattern as sponsors/participants: `verifyActingUserPassword`).
2. Mark this account’s `ContestEmailLog` rows in `pending` / `queued` as `failed` with reason `Sending account was deleted.` so workers cannot still deliver them (including via a default-account fallback after `accountId` is cleared).
3. Set `ContestRegistrationForm.emailAccountId` to null for forms that pointed at this account.
4. Scrub assignment `rules` JSON: for every org form whose rules contain `email.accountId` equal to this id, set that field to `null` (keep rule subject/body/enabled). Rules live on [`ContestRegistrationForm.rules`](api/prisma/schema.prisma).
5. Delete the `EmailAccount` row. Existing FKs already cascade `EmailOAuthState` and set `ContestEmailLog.accountId` / form FKs null. Sent / failed / skipped log rows remain; people-tab status via [`latestEmailBySubmission`](api/src/modules/mail/deliver.ts) keeps working.
6. Write the existing `email_account.delete` audit event.

Re-adding the same Microsoft/Gmail/Zoho mailbox later is unchanged: create a new account, Connect, send again. Old log rows stay historical and are not tied to the new id.

## API and admin UI

- [`api/src/modules/mail/routes.ts`](api/src/modules/mail/routes.ts) / schema: `DELETE /api/settings/email-accounts/:id` accepts `{ password }` and rejects without a valid password.
- [`admin/src/services/email-accounts.ts`](admin/src/services/email-accounts.ts): pass `password` on delete.
- [`admin/src/pages/settings-email-accounts.tsx`](admin/src/pages/settings-email-accounts.tsx): replace the single confirm with [`confirmSensitiveDelete`](admin/src/components/use-confirm.ts) (warning → password), with details such as:
  - forms and rules using this account fall back to the default account
  - past Sent / Failed / Skipped status stays on the form’s people list
  - pending or queued sends for this account are cancelled
  - tokens and secrets are removed; Connect again only if you add a new account

## Checks

- API unit/service coverage for scrubbing rule JSON and failing pending logs before delete (extend [`api/test/mail.test.ts`](api/test/mail.test.ts) or a focused accounts test).
- Admin typecheck/lint on the touched files.