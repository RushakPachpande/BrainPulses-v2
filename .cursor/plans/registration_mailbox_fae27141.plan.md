---
name: Registration mailbox
overview: Add a Settings email-accounts page and registration emails that send through Microsoft 365, Gmail, or Zoho using OAuth refresh tokens, with a formatted template (placeholders and logos) chosen per form or rule. Registration still succeeds if mail fails; expired tokens are refreshed in the worker and never take the process down.
todos:
  - id: ms-accounts
    content: EmailAccount storage, encryption, Settings page, Microsoft OAuth connect, and test send
    status: completed
  - id: google-zoho
    content: Gmail and Zoho OAuth adapters on the same accounts page
    status: completed
  - id: templates
    content: Form and rule email editor with placeholders, images, preview, and send-test-to-me
    status: completed
  - id: auto-send
    content: Queue registration mail after public and manual registration, with email log and success-card note
    status: completed
  - id: people-resend
    content: People-tab email status, Resend, and the send switch on form add registration
    status: completed
isProject: false
---

# Registration mailbox

The attached developer plan is the right product: every new registration can email the participant their Registration ID, admins keep several sending accounts, a form or rule picks the account and the text, and a background job sends after the registration is saved. Two choices replace what that plan and the SMTP / client-secret dialogs drew.

- **Sign-in:** Microsoft 365, Gmail, and Zoho only. Each account stores its own client id and client secret, then an admin clicks Connect and completes that provider’s consent screen. The API stores the refresh token and gets a new access token whenever the current one is expired or rejected. No SMTP and no app-only Microsoft client-credentials send.
- **Body:** formatted HTML (bold, italic, lists, links) plus logos, on top of the subject, placeholder chips, Preview, and Send test already in the form-editor mock.

This repo already has the places to hang that on: BullMQ in [api/src/lib/queue/types.ts](api/src/lib/queue/types.ts), public `register()` in [api/src/modules/contest-forms/service.ts](api/src/modules/contest-forms/service.ts), manual add at `POST /api/registrations/manual`, TipTap in [admin/src/components/rich-text-editor.tsx](admin/src/components/rich-text-editor.tsx), private uploads in [api/src/modules/files](api/src/modules/files), Settings nav in [admin/src/layouts/admin-layout.tsx](admin/src/layouts/admin-layout.tsx), and the success card in [participant/src/components/register-success.tsx](participant/src/components/register-success.tsx). Nothing sends mail today. `emailOnQuiz` on `ContestRegistrationForm` is unused and stays unused.

## What the admin can do

Settings → **Email accounts** follows the list mock (cards, default, Send test, Edit, Delete, “used by N forms”). The add dialog is not the SMTP dialog. It asks for account name, provider (Microsoft 365, Gmail, or Zoho), client id, client secret, sender name, optional secret-expiry date, and default. Microsoft also asks for tenant id. Zoho also asks for data center (`.com`, `.in`, `.eu`, and the other Zoho accounts hosts). Save stores the secret encrypted and leaves the account **Not connected**. Connect opens the provider, then returns to this page as **Connected** with the mailbox address taken from the provider, not typed. Send test is enabled only after that. A failed refresh later shows **Needs reconnect** and the provider’s error in plain words.

The form editor (Contest & Quiz Mapping) and the form page keep the mocks: form-level Registration email, optional per-rule email, Send from (empty means the default connected account), subject, body, placeholder chips, Preview, and Send test to me. The body uses a new email editor, not the quiz-instruction editor, so instruction sanitizing stays as it is. Placeholders, rejected if unknown on save:

`{name}` `{first_name}` `{registration_id}` `{login_link}` `{quiz_names}` `{form_name}`

People on the form page get an Email column (Queued, Sent, Failed, Skipped) and Resend. The existing form **Add registration** dialog gains the “Send registration email” switch from the mock, on by default. The separate add dialog on the Registrations list is left as it is. The public success card adds the “We’ve also emailed your Registration ID” note when the API returns `emailStatus: queued`.

One registration produces one email. If several rules match, the first matching rule’s subject and body are used, and `{quiz_names}` lists every assigned activity. A rule with no text uses the form email. No second account is tried when a send fails.

## How a send stays up

```mermaid
sequenceDiagram
  participant Admin
  participant Api
  participant Provider
  participant Worker
  Admin->>Api: Connect account
  Api->>Provider: Authorization code
  Provider-->>Api: Refresh token
  Api->>Api: Encrypt and store
  Note over Api: Registration commits first
  Api->>Worker: mail.registration job ids only
  Worker->>Api: Load account and current participant
  Worker->>Provider: Send with access token
  alt Token expired
    Worker->>Provider: Refresh
    Provider-->>Worker: New access token
    Worker->>Provider: Send again
  else Refresh revoked
    Worker->>Api: Mark needs reconnect, log failed
  end
```

- Secrets (client secret, refresh token, cached access token) use AES-256-GCM with `SETTINGS_ENCRYPTION_KEY`. List and edit responses never include them; the UI shows “saved” and Replace.
- OAuth `state` is server-side, short-lived, and tied to the admin, org, and account. The callback is `GET /api/settings/email-accounts/oauth/callback`, then a redirect back to `/settings/email-accounts`. Redirect URI is `{API_PUBLIC_URL}/api/settings/email-accounts/oauth/callback`. Each provider app must register that exact URI.
- Refresh runs inside a row lock so two jobs cannot rotate the same refresh token at once. Microsoft and Google replace the refresh token on use.
- The registration HTTP handler never waits on the provider. After the transaction commits it enqueues `mail.registration` with ids only. If Redis is down, the registration still succeeds and a `ContestEmailLog` row stays `pending`.
- The worker loads the participant’s current name and email from the database. It returns a result for permanent failures (bad address, mail off, account disabled, already sent, reconnect required) and throws only for temporary provider failures (429, 5xx, network) so BullMQ retries those. The process does not exit. A revoked refresh token marks that account **Needs reconnect**, fails that log row, and the next job for a healthy account still runs.
- Logos are uploaded through the existing file flow with a new `email` purpose. The editor stores `data-file-id` on each image. At send time those files are attached inline (`cid:`) and the HTML `src` is rewritten. Recipients do not need a public uploads URL, and today’s download route stays authenticated. Preview in the admin uses the existing authenticated file URL.
- HTML is sanitized on save and again before send. Allowed tags extend the current instruction set with `a` and `img` only. `img` must point at an org file id. Link hrefs must be `http` or `https`. Placeholder values are HTML-escaped. A plain-text part is generated from the same HTML.
- Dev: `EMAIL_TRANSPORT=log` records the subject and skips the provider. Bodies and full addresses are not written to logs.

Provider calls are small `fetch` adapters behind one sender interface, not a new mail framework.

- **Microsoft:** tenant authorize URL, delegated `offline_access`, `Mail.Send`, `User.Read`. Send with `POST /v1.0/me/sendMail`.
- **Gmail:** `access_type=offline` and `prompt=consent`, scope `gmail.send`. Send with the Gmail API raw message.
- **Zoho:** data-center accounts host, scopes to read the mailbox id and create a message. Store the Zoho account id from the connect response.

Google treats `gmail.send` as a restricted scope. In Testing mode, refresh tokens die after 7 days and mail only goes to listed test users. A published, verified Google app is an operations step before a real contest, not extra product UI. Microsoft needs a mailbox license on the signed-in user and admin consent for `Mail.Send`. Zoho needs the matching data center. The VPS needs outbound HTTPS (443). Port 587 is not required.

## Data and API

One migration:

- `EmailAccount`: org, name, provider (`microsoft` | `google` | `zoho`), client id, encrypted client secret, tenant id, Zoho data center and mailbox id, sender name, connected address, encrypted refresh and access tokens, access-token expiry, default, enabled, connection status, secret expiry, last test time and error.
- `ContestRegistrationForm`: `emailEnabled`, `emailSubject` (160), `emailBody` (text HTML), nullable `emailAccountId`.
- Rule JSON `email: { enabled, subject?, body?, accountId? }`, validated in [api/src/modules/contest-forms/schema.ts](api/src/modules/contest-forms/schema.ts). No extra table.
- `ContestEmailLog`: form, submission, rule, account, masked status (`pending` | `queued` | `sent` | `skipped` | `failed`), reason, attempts, sent time. Initial send is idempotent per submission. Resend writes a new row.

`activitiesFor` in [api/src/modules/contest-forms/rules.ts](api/src/modules/contest-forms/rules.ts) also returns the matched rule ids so the job knows which text to use. Public `register()` and `createManual` in [api/src/modules/registrations/service.ts](api/src/modules/registrations/service.ts) both enqueue after commit. Manual add keeps today’s matching behavior and only gains `sendEmail` (default true) plus `emailStatus`. It is not rewritten onto the public `register()` path.

New routes, all admin writes audited:

- `GET/POST /api/settings/email-accounts`, `PUT/DELETE /api/settings/email-accounts/:id`
- `POST /api/settings/email-accounts/:id/connect` and the OAuth callback
- `POST /api/settings/email-accounts/:id/test`
- `POST /api/contest-forms/:id/email-preview` and `.../email-test`
- `POST /api/contest-forms/:id/submissions/:submissionId/resend-email`
- `GET /api/contest-forms/:id/email-log`

Public register keeps its current response and adds `emailStatus`: `queued`, `skipped_no_address`, or `skipped_disabled`.

## Build order

Each slice is usable on its own. Later slices need the earlier ones.

1. Encrypted `EmailAccount`, Settings page, Microsoft connect, and Send test (`EMAIL_TRANSPORT=log` included).
2. Gmail and Zoho on that same page.
3. Form and rule templates: email editor, placeholders, image upload, preview, send test to the signed-in admin. No automatic participant mail yet.
4. `mail.registration` job, log, enqueue from public register and manual add, success-card note.
5. People-tab status, Resend, and the send switch on the form add dialog.
