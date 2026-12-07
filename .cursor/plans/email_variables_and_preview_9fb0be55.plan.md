---
name: Email variables and preview
overview: Split email tokens into globals, this form’s inputs, and the registration id; add image tokens; open styled previews in a new tab; and fix the email editor’s link and image buttons.
todos:
  - id: variable-groups
    content: Split globals, form fields, and registration id in the menu, sample, and server fill
    status: completed
  - id: image-tokens
    content: Add sponsor, contest, and assigned quiz/assessment image tokens that render as email images
    status: completed
  - id: preview-tab
    content: Open styled or image templates in a new tab with sample values and loaded images
    status: completed
  - id: link-dialog
    content: Replace the broken prompt link button with a dialog that inserts a visible link
    status: completed
  - id: image-source
    content: Ask Library or Upload on the email image button and the thank-you image
    status: completed
isProject: false
---

# Email variables, images, and preview

## Variables

The insert menu and the sample HTML both come from [`admin/src/lib/email-variables.ts`](admin/src/lib/email-variables.ts). Today **Participant** always lists `name`, `first_name`, `last_name`, `email`, `mobile`, and `registration_id`, then **This form** lists the same contact keys again because those are form fields. The sample prose also hardcodes `name`, `first_name`, `email`, `form_name`, and `quiz_link`.

Replace that with three groups:

- **Globals** — always available: `login_link` (participant portal login), `contest_name`, `sponsor_name`, plus the activity name for what this form can assign. If the linked activities are quizzes, show `quiz_names`. If they are assessments, show `assessment_names`. If both, show both. The settings template editor has no form, so it shows both. Drop `form_name` and `quiz_link` from the menu (`form_name` is the same value as `contest_name`).
- **This form** — only non-deleted answer fields on the selected form (text, email, phone, choices, and so on). No second copy of a global. Content blocks (heading, image, divider) stay out. With no form selected, this group is absent, so name, email, and mobile are not offered.
- **Registration** — `registration_id` only. It is created after submit (`participant.code`), not typed on the form.

`name` is not a form field and is not a global. Existing saved templates that still use `{{name}}`, `{{first_name}}`, `{{email}}`, `{{mobile}}`, `{{quiz_link}}`, `{{form_name}}`, or `{{quiz_names}}` keep working: those keys stay allowed and are still filled, but they are not in the menu or the sample.

Sample HTML in `buildSampleTemplateHtml` uses only the groups above. The welcome line uses `contest_name`, not `first_name` or `name`. The variable table is one row per token.

Server catalog in [`api/src/modules/mail/placeholders.ts`](api/src/modules/mail/placeholders.ts) and the fill in [`api/src/modules/mail/deliver.ts`](api/src/modules/mail/deliver.ts) match this:

- Form answers stay the source for form keys. Do not overwrite a form answer with the participant profile. If the form has no email or mobile field, those tokens stay empty rather than borrowing the account phone.
- `registration_id`, `login_link`, `contest_name`, and `sponsor_name` stay filled as they are now. `form_name` remains an alias of `contest_name`.
- Activity names come from **this form’s assignment** (`resolveAssignment` on the submission answers), not every quiz that participant has ever been given. Split the result by `activity.kind` into `quiz_names` and `assessment_names`. Load `name` and `imageFileId` on those activities.

## Image variables

Add global image tokens, shown with the same quiz/assessment rule:

- `sponsor_image` — sponsor `imageFileId`
- `contest_image` — contest `imageFileId`
- `quiz_image` / `assessment_image` — cover images of the activities assigned for this submission

[`fillPlaceholders`](api/src/modules/mail/placeholders.ts) escapes HTML, so these tokens are not put in that map. After the text fill, a second pass replaces them with trusted markup the mailer already understands: `<img data-file-id="…" alt="…">`. [`htmlWithCid`](api/src/modules/mail/send.ts) then attaches them. Several activities become several images. A missing file becomes an empty string.

## Preview in a new tab

Settings preview in [`admin/src/pages/settings-email-templates.tsx`](admin/src/pages/settings-email-templates.tsx) is an inline iframe with `sandbox=""` and the raw HTML, so styles and images do not render as a real message.

When the HTML has a `<style>`, a full document, or an image, **Preview** opens a new tab (`window.open` / blob URL, equivalent to `target="_blank"`) with sample values filled in and `data-file-id` images rewritten to blob or data URLs from the existing file API. A plain text body keeps the current inline preview. The registration email preview (the card and the form view) uses the same new-tab path for designed HTML.

## Insert link

In [`admin/src/components/email-body-editor.tsx`](admin/src/components/email-body-editor.tsx) the link button calls `window.prompt` and then `setLink` on the current selection. A blocked prompt or a collapsed caret does nothing visible.

Replace that with a small dialog: address (required) and link text. If text is selected, apply the link to the selection. If the caret is empty, insert the link text as a link. Editing an existing link prefills the address. No `window.prompt`.

## Insert image: library or upload

The image button opens the file picker immediately. Clicking it opens a choice dialog: **Library** or **Upload**.

- Upload keeps the current email upload (`purpose: 'email'`) and inserts `data-file-id`.
- Library reuses [`ImageLibraryDialog`](admin/src/components/image-library-dialog.tsx) with `purpose="catalog"` and inserts that file id the same way. Catalog files already pass through `loadImages` / `htmlWithCid`.

The same choice is used on the thank-you image control, which is upload-only today ([`contest-form-thank-you-panel.tsx`](admin/src/components/contest-form-thank-you-panel.tsx)). Contest, sponsor, quiz, round, and question images already show Upload and Library as two buttons; those stay as they are.

## Tests

Add [`api/test/email-placeholders.test.ts`](api/test/email-placeholders.test.ts): form keys are not duplicated as globals, image tokens become `data-file-id` images and are not escaped, and quiz vs assessment names follow the assigned activities only. Add a small admin test for `variableGroupsForFields` (no form → no contact tokens; a form with email → email once, under This form).
