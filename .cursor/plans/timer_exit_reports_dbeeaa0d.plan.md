---
name: Timer exit reports
overview: Lock the participant timer to the server deadline, add an exit behavior for quizzes and assessment rounds, and make report download and marks import use the same paper the participant actually received.
todos:
  - id: timer-anchor
    content: Anchor participant remaining time to serverNow and deadlineAt, including resume and tab focus, without restarting the deadline.
    status: completed
  - id: exit-behavior
    content: Add onExit keep_timer | discard_attempt for quizzes and assessment rounds; warn on Exit and Back; refresh and close keep the timer; abandoned attempts count toward the limit.
    status: completed
  - id: report-paper
    content: Export each row’s questions in attempt questionOrder with final Qn Marks, Attempt ID, and a hidden ImportKeys sheet.
    status: completed
  - id: marks-import
    content: Import the same workbook’s Qn Marks onto awardedPoints, recompute the result, and reject a file that does not match ImportKeys.
    status: completed
isProject: false
---

# Timer, exit behavior, and marks round-trip

## 1. Timer shows more than the duration that was set

The server duration is exact. [`attemptDurationMs`](api/src/modules/attempts/service.ts) uses `minutes * 60_000` for an overall timer, or `perQuestionSeconds * 1000` for the current question. `deadlineAt` is `now + duration`, shortened only when the activity end time is sooner. Resume does not restart that deadline (a reattempt grant that says “continue” still does, on purpose).

The participant page is what drifts. [`attempt.tsx`](participant/src/pages/attempt.tsx) sets remaining with `Math.ceil((deadlineAt - Date.now()) / 1000)`, then subtracts 1 every second and does not read `deadlineAt` again on the 8s resume poll. A client clock behind the server, or a background tab whose `setInterval` is throttled, leaves the on-screen value higher than the configured 60 minutes. One extra minute on screen is that drift, not the stored duration.

Fix, for overall and per-question timers:

- Return `serverNow` with the attempt payload.
- On load, on every resume poll, and when the tab becomes visible, set remaining from the server clock: `floor((deadlineAt - serverNow) / 1000)`, and never above the configured duration.
- Keep the local 1s tick only between those syncs.
- Do not move `deadlineAt` on ordinary resume.

At the start of a 60 minute paper the display is `60:00` and it counts down. It does not open at `61:00`.

## 2. Exit behavior (quiz and each assessment round)

New setting `onExit`: `keep_timer` (default, today’s behavior) or `discard_attempt`. Stored in quiz settings ([`quiz-settings.ts`](api/src/lib/quiz-settings.ts)) and round behaviour ([`round-settings.ts`](api/src/lib/round-settings.ts)). Admin control on the quiz behavior step and on each assessment round in [`activity-wizard.tsx`](admin/src/pages/activity-wizard.tsx): “If the participant exits or goes back”, with short help text.

```mermaid
flowchart TD
  leave[Participant leaves the attempt]
  explicit[Exit button or in-app Back]
  passive[Refresh or tab or browser close]
  warn[Warning dialog first]
  keep[Flush answers and leave; server timer keeps running]
  discard[Void the open attempt]
  resume[Same attempt on return]
  fresh[Next Start is a new paper if attempts remain]
  leave --> explicit
  leave --> passive
  explicit --> warn
  warn -->|keep_timer| keep
  warn -->|discard_attempt| discard
  passive --> keep
  keep --> resume
  discard --> fresh
```

Rules:

- **Exit (X) and in-app Back**, including browser Back that stays inside the app, always show the warning first, then follow `onExit`. The attempt page already has an exit confirm; the router blocker in [`use-leave-guard.ts`](participant/src/hooks/use-leave-guard.ts) currently uses `window.confirm` and will use that same dialog.
- **Refresh, tab close, and browser close** always keep the server timer. `pagehide` only flushes answers, as it does now. Those events cannot show a reliable warning, and a refresh must not wipe a paper.
- **Keep timer:** leave the `in_progress` attempt. Coming back continues it until `deadlineAt`.
- **Discard:** `POST` abandon on the open attempt only. New attempt status `abandoned` (migration). It is not resumed, not exported, and `isAuthoritative` is false. It **counts toward the attempt limit**, together with `submitted` and `auto_submitted`, for that quiz or that round. Otherwise Exit would mint a new timer and a new shuffled paper for free. The warning says it uses one attempt, and if none remain, that they cannot start again.
- Activity detail copy in [`activity-detail.tsx`](participant/src/pages/activity-detail.tsx) matches the setting. Existing quizzes stay on “timer keeps running” until an admin changes them.

## 3 and 4. Report download and importing the same file

Today [`writeReportWorkbook`](api/src/lib/report-workbook.ts) builds one Q1..Qn set for the **union** of every question id on the sheet, sorted by bank `sortOrder`, not by the paper order. A round with 40 bank questions and a limit of 20 can still grow toward 40 columns when different participants drew different questions, and Q1 is not “the first question this participant got.” Marks are computed again at export time. There is no import. [`AttemptResponse`](api/prisma/schema.prisma) has no stored mark, so a later score would overwrite a manual edit.

Change the quiz and assessment workbooks so each row is that participant’s submitted paper:

- Question groups follow that attempt’s `questionOrder` (the 20 they were given, including skipped). Questions never drawn are omitted. Column count is the longest paper on that sheet. Q1 on a row is that participant’s first question, not a shared bank question.
- `Qn Marks` is the final points for that question: auto score, with negative marking already applied, or a blank when the question has no reference answer and was not manually marked.
- Add an **Attempt ID** column so a row still matches after the sheet is sorted.
- Add a hidden `ImportKeys` sheet: attempt id, Q index, question version id. Import refuses a file whose question text or keys no longer match that map, so a shifted column cannot grade the wrong question.

Import (admin, quiz reports and assessment reports), same workbook after `Qn Marks` is edited:

- New nullable `awardedPoints` on `AttemptResponse`. A filled marks cell stores that final value and is what scoring uses. A blank cell clears the override and leaves the auto score (so downloading and importing an unchanged file does not change totals).
- A manual mark on a previously unscored text or numeric question counts toward `maxScore`. The result total is the sum of each question’s final mark, clamped, then percent and pass are recalculated. Negative marking is not applied a second time.
- Write a `ResultRevision` with reason `manual_import`.
- Marks must be numeric. Reject a value above the question’s points, or below zero except a negative that the round’s penalty already allows.
- Only the attempt id on the row is updated, and only questions on that paper.
