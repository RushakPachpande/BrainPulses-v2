---
name: Exit attempt return
overview: When an admin chooses to discard the attempt on Exit or Back, a second switch decides whether that leave uses an attempt or gives it back as if it never started.
todos:
  - id: exit-switch
    content: Add the discardUsesAttempt switch under Discard the attempt, and persist it on quiz and round settings.
    status: completed
  - id: exit-leave
    content: Delete the open attempt when the switch is off; keep abandoned counting when it is on.
    status: completed
  - id: exit-copy
    content: Tell the participant whether leaving uses the attempt or gives it back.
    status: completed
  - id: exit-tests
    content: Test the default, the give-back setting, and that an abandoned attempt still counts.
    status: completed
isProject: false
---

# Give the attempt back when they leave

Today, **Discard the attempt and start a new one** in [exit-behavior-field.tsx](admin/src/components/exit-behavior-field.tsx) always marks the open attempt `abandoned`. That status is counted in the quiz start check, the portal `attemptsUsed` numbers, and [roundAttemptCount](api/src/lib/round-unlock.ts). One allowed attempt, then Exit, means none left.

Add `discardUsesAttempt` (boolean, default `true`) on quiz settings and each assessment round. Missing values stay `true`, so quizzes already set to discard keep using an attempt.

## Admin switch

Show it inside `ExitBehaviorField` only while the select is **Discard the attempt and start a new one**. Use the existing `ToggleRow` switch.

- On: **Use an attempt when they leave.** One allowed attempt leaves none. Two allowed leaves one. This is today’s behavior.
- Off: **Give the attempt back.** Answers are discarded and that attempt number never counts.

Keep the timer option unchanged, and hide the switch for it. Refresh and closing the tab still never discard. Wire the value through the quiz block and each round block in [activity-wizard.tsx](admin/src/pages/activity-wizard.tsx), the admin settings types, and the fixture default.

## What leave does

[abandonAttempt](api/src/modules/attempts/service.ts) reads the same setting it already uses for `onExit`.

- `discardUsesAttempt: true`: set `abandoned`, as now. The attempt still counts.
- `discardUsesAttempt: false`: delete that in-progress attempt. Responses and a result row cascade from the Attempt relation, so the answers are gone and no `abandoned` row remains to count. The next Start draws a new paper, and the used count is unchanged. Write the existing `attempt.abandon` audit before the delete, with `discardUsesAttempt: false`.

Send `discardUsesAttempt` with `onExit` on the attempt payload and on the participant activity and round payloads. The leave dialog and the activity guidelines say the attempt is used only when the switch is on. When it is off, they say the answers are discarded and the attempt is not used.

Persist the field in both strict Zod settings schemas (default `true`), [parseQuizSettings](api/src/lib/quiz-settings.ts), [parseBehaviour](api/src/lib/round-settings.ts), `behaviourToJson`, and the round settings object returned by the activities service.

## Tests

In `api/test/`, cover the setting: omitted means use the attempt, `false` means give it back, and `true` still counts an `abandoned` attempt. The existing discarded-exit limit test stays.
