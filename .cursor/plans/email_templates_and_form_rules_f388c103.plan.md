---
name: Email templates and form rules
overview: Add an org-level HTML email template library under Settings, expand registration-email variables (including each form’s answer fields), and adjust the registration-form wizard so contest/sponsor can change with a hard warning, registration rules sit on their own step, and Preview opens the real participant page.
todos:
  - id: template-storage
    content: Add EmailTemplate API, Settings Templates list, HTML upload/edit/preview, and sample download gated on a chosen registration form
    status: completed
  - id: variables
    content: Support {{token}} and legacy {token}, system plus form-field variables, insert-at-caret menu, and CSS-preserving email sanitizer
    status: completed
  - id: wizard-steps
    content: Split Registration Rules into step 3, shift Review to step 4, and allow contest/sponsor change with mapping reset and warning
    status: completed
  - id: live-preview
    content: Open the real participant register page in a new tab from the current draft, including thank-you, with submit disabled
    status: completed
isProject: false
---

# Email templates, variables, and form wizard

## What exists today

- Registration email copy is rich text in [admin/src/components/email-body-editor.tsx](admin/src/components/email-body-editor.tsx). Placeholders are single braces (`{name}`, `{first_name}`, `{registration_id}`, `{login_link}`, `{quiz_names}`, `{form_name}`).
- Sending runs that HTML through [api/src/modules/mail/html.ts](api/src/modules/mail/html.ts), which **deletes `<style>` and every attribute except a few link/image ones**. A designed HTML file cannot survive this path.
- Settings children live in [admin/src/layouts/admin-layout.tsx](admin/src/layouts/admin-layout.tsx) (General, Email accounts, Users).
- The form wizard in [admin/src/pages/contest-form-wizard.tsx](admin/src/pages/contest-form-wizard.tsx) has 3 steps. Email, domains, and Registration ID sit on step 2. Published forms **ignore** a new sponsor or contest in [api/src/modules/contest-forms/service.ts](api/src/modules/contest-forms/service.ts) (`updateForm` keeps the saved ids). One form per contest stays.
- Preview is an admin dialog ([admin/src/components/contest-form-preview.tsx](admin/src/components/contest-form-preview.tsx)), not [participant/src/pages/register.tsx](participant/src/pages/register.tsx).

## 1. HTML templates under Settings

New sidebar item **Templates** at `/settings/templates`, also on the settings module nav. List page follows the existing admin table chrome: title in [admin/src/routes/meta.ts](admin/src/routes/meta.ts), header actions, search toolbar, table in a card, row menu.

Stored per organization (new `EmailTemplate`: name, html, timestamps). The list shows name, when it was updated, and the variables found in the file.

**Upload / edit** keeps the file as HTML. It is not passed through the TipTap editor. A monospace source view plus a sandboxed iframe preview (`srcDoc`, no scripts) shows internal `<style>` and inline `style=""` as written.

**Download sample** is blocked until the org has at least one registration form. The empty state links to Registration Forms and says field variables come from a form. If forms exist, a picker chooses one form, then the download is a small HTML email (internal `<style>` plus inline styles) that lists every variable for that form so they can delete what they do not want.

Applying a template on the registration email **copies** the HTML into that form. Later edits to the library file do not change a live form.

## 2. Variables

Syntax for new inserts and uploads is `{{token}}`. The mailer still accepts the existing `{token}` form so saved emails keep working. `{{token}}` is replaced first so the braces are not parsed twice.

Groups in one **Insert variable** menu (replaces the chip row). Choosing an item inserts `{{token}}` at the caret in the subject, the visual editor, or the HTML source.

- **Participant:** `name`, `first_name`, `last_name`, `email`, `mobile`, `registration_id`
- **Links:** `login_link`, `quiz_link` (participant `/quizzes`)
- **Contest:** `form_name`, `contest_name`, `sponsor_name`, `quiz_names`
- **This form:** one token per answer field (`text`, `email`, `phone`, choices, date, time, number, consent), using the field `key`. Heading, description, image, and divider are not variables. The menu label is the field label; the inserted token is the key.

On Templates, the form picker supplies the “This form” group. Uploaded `{{tokens}}` are listed on the row. Tokens that are not system variables and not fields on the chosen form are marked unknown; save still stores the file, and the form email rejects unknown tokens the same way it does today.

[api/src/modules/mail/placeholders.ts](api/src/modules/mail/placeholders.ts) and `renderEmail` fill system values plus that submission’s answers (choice fields use option labels). HTML values stay escaped.

**CSS on send:** replace the tag stripper with a sanitizer that keeps document structure (`html`, `head`, `body`, `style`, tables, `div`, `span`, headings, links, images) and `style` attributes, and still removes `script`, event handlers, `javascript:` URLs, and CSS expressions. `https` image URLs are allowed in addition to uploaded `data-file-id` images. The registration email card uses HTML source + iframe preview whenever the body contains `<style` or a full document, so TipTap cannot strip it. Simple existing bodies can stay in the visual editor, with the same insert menu.

## 3. Wizard: contest edit and Registration Rules

Steps become four. The step nav uses `sm:grid-cols-2 lg:grid-cols-4`.

1. Build Registration Form
2. Contest & Quiz Mapping — contest card and quiz rules only
3. **Registration Rules** — registration email, who can register, Registration ID / returning participants
4. Review & Publish

Continue/back labels and issue routing follow the split (`rules` stay on step 2; domains and email copy on step 3).

**Change contest** on the contest card (draft and published). Same sponsor-then-contest selects as create, still one form per contest (a contest that already has a form cannot be chosen).

If sponsor or contest actually changes and the form has rules or assigned quizzes, a confirm dialog states, in plain language:

- Quiz and assessment mapping on this form will be cleared. Those activities belong to the current contest.
- They must map quizzes again before the form can be published or saved as live.
- People who already registered **keep** the quizzes they were given. This does not move them.
- New registrations use the new contest only after the new mapping is saved.

Confirm updates sponsor and contest, clears rule activity ids and fallback ids, and drops this form’s contest-quiz links. The API `updateForm` path must accept the new ids for saved forms only when this change is explicit; otherwise it still keeps the saved contest. Target contest uniqueness is unchanged.

## 4. Participant preview

Preview opens a **new tab** on the participant app (existing `registrationUrl` / `VITE_PARTICIPANT_ORIGIN` helper), not the admin dialog.

- Admin posts the current draft to a short-lived preview session (authenticated).
- Participant route renders the same [participant/src/pages/register.tsx](participant/src/pages/register.tsx) (backdrop, register CSS, fields, thank-you). Submit is disabled, with a preview banner. A control on that page switches to the thank-you screen.
- Nothing is stored as a real registration.

```mermaid
flowchart LR
  adminPreview[Admin Preview] --> session[Preview session]
  session --> participantPage[Participant register page]
  templateLib[Settings Templates] --> copyHtml[Copy HTML into form email]
  copyHtml --> sanitizer[Safe HTML plus CSS]
  sanitizer --> mail[Registration email]
```
