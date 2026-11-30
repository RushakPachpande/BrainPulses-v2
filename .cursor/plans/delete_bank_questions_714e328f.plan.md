---
name: Delete bank questions
overview: Add hard-delete for bank questions (row action + bulk toolbar) in the live Questions panel, with matching banks API that refuses delete when attempt responses exist so attempts and reports stay intact.
todos:
  - id: api-delete
    content: Add banks single + bulk-delete routes/service/schema with attempt-response guard + focused test
    status: completed
  - id: admin-client
    content: Add deleteBankQuestion / deleteBankQuestions in admin services with query invalidation
    status: completed
  - id: ui-panel
    content: Wire RowActions remove + toolbar Delete (N) in quiz-questions-panel (and mirror bank-form)
    status: completed
  - id: verify
    content: Run admin typecheck/lint, API focused test, graphify update
    status: completed
isProject: false
---

# Delete question (single + bulk)

## Context

Live question management is [`admin/src/pages/quiz-questions-panel.tsx`](admin/src/pages/quiz-questions-panel.tsx) (wired from the activity wizard). Row actions today are View / Edit / Activate / Deactivate only. Banks API has create / patch / `POST .../bulk-status` but **no** question DELETE. Soft control via `isActive` stays as-is.

`AttemptResponse → QuestionVersion` is `onDelete: Restrict`, so a bare `prisma.question.delete` fails (or would corrupt history) when answers exist. **Policy:** refuse hard delete if any version has attempt responses; return a clear 409. Unused questions delete normally.

```mermaid
flowchart LR
  UI[QuizQuestionsPanel] -->|password confirm| Client[admin services]
  Client -->|DELETE or bulk-delete| BanksAPI[banks module]
  BanksAPI -->|responses exist| Block[409 Conflict]
  BanksAPI -->|no responses| HardDel[question.delete cascade versions/options]
```

## API ([`api/src/modules/banks/`](api/src/modules/banks/))

1. **Schema** ([`schema.ts`](api/src/modules/banks/schema.ts)): reuse id list shape from `bulkQuestionStatusSchema` for bulk-delete body `{ ids: uuid[] (1–500) }`; single delete uses existing `bankQuestionParamsSchema` + `confirmPasswordSchema` (same as round-question delete).
2. **Service** ([`service.ts`](api/src/modules/banks/service.ts)):
   - `deleteBankQuestion` / `deleteBankQuestions`: `assertBankAccess(..., 'edit')`, verify questions belong to bank + org.
   - Pre-check: count `attemptResponse` rows whose `questionVersion.questionId` is in the target set. If count &gt; 0 → throw conflict (list blocked ids or count in message).
   - Else `prisma.question.delete` / `deleteMany` (versions/options cascade).
   - Audit events aligned with existing bank question mutations.
3. **Routes** ([`routes.ts`](api/src/modules/banks/routes.ts)) — `requireOrgAccess('edit')` + password verify on controller (mirror [`deleteRoundQuestion`](api/src/modules/activities/controller.ts)):
   - `DELETE /:id/questions/:questionId`
   - `POST /:id/questions/bulk-delete`
4. **Test** (focused): unused question deletes; answered question returns 409; wrong bank/org denied. Place under `api/test/` next to existing bank tests.

## Admin client ([`admin/src/services/index.ts`](admin/src/services/index.ts))

Add `deleteBankQuestion(bankId, questionId, password)` and `deleteBankQuestions(bankId, ids, password)` beside `setBankQuestionsActive`. Invalidate the same bank/query keys already used after status changes.

## UI ([`quiz-questions-panel.tsx`](admin/src/pages/quiz-questions-panel.tsx))

- When `!readOnly`, add `RowActions` `remove` → `confirmSensitiveDelete` → `deleteBankQuestion` → toast + clear selection for that id + refetch.
- Toolbar (when `selected.size > 0`): keep Activate / Deactivate; add **Delete (N)** using the same password confirm → `deleteBankQuestions`. On partial/409, surface API message; clear only successfully deleted ids if the API reports them, otherwise leave selection and refetch.
- Do **not** change activate/deactivate, import/export, or edit/view flows.

Mirror the same remove + bulk Delete in [`bank-form.tsx`](admin/src/pages/bank-form.tsx) so the duplicated table pattern stays consistent (page is currently unrouted).

## Verification

- `npm run typecheck` / `npm run lint` in `admin/` and the focused API test.
- `graphify update .` after code edits.
- Manual smoke on an existing quiz/assessment Questions step: delete unused question; select several unused and bulk-delete; confirm answered question is blocked with a toast; Activate/Deactivate still works.