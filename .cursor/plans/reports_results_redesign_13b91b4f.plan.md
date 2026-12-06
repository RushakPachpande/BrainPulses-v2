---
name: Reports results redesign
overview: Replace the flat participant dump on Reports & Results with an assessment (or quiz) index that opens one round at a time. Publish lives only on that round page. Delete attempt leaves Registrations and asks whether to clear every attempt on that round or one numbered attempt.
todos:
  - id: overview-api
    content: Add assessment and quiz report overview payloads (one row per activity, round release state, counts) without loading every participant.
    status: completed
  - id: index-pages
    content: Rebuild Reports & Results indexes as activity lists and route into a round or quiz results URL, including redirects from old query links.
    status: completed
  - id: round-page
    content: "Build the round and quiz results pages: release panel with four states, round switcher, scoped KPIs, filters, import, and download."
    status: completed
  - id: delete-attempt
    content: Move delete onto the results row and sheet; dialog asks all-on-this-round versus one numbered attempt; add single-attempt API; remove it from registrations.
    status: completed
  - id: tests
    content: Cover index versus round scoping, publish panel states, both delete choices, and that other rounds and the registration stay.
    status: completed
isProject: false
---

# Reports and results redesign

The current Reports pages ([admin/src/pages/assessment-reports.tsx](admin/src/pages/assessment-reports.tsx), [admin/src/pages/quiz-reports.tsx](admin/src/pages/quiz-reports.tsx)) render one row per participant per round, and score release is shown three times (header, a list of every held round, and an alert). Registrations still owns Delete attempt, which today wipes every attempt that person has on that round ([api/src/modules/attempts/wipe.ts](api/src/modules/attempts/wipe.ts)). There is no round page; rounds only exist inside the assessment editor.

Visual language stays the shipped admin list: [docs/design/DESIGN.md](docs/design/DESIGN.md), `PageHeaderActions`, `ModuleNav`, flat KPI cards, `Toolbar`, `ResponsiveRecords`, `StatusPill`. The ui-ux-pro-max script is not in the installed skill folder, so this uses that skill’s interaction rules (one primary action, progressive disclosure, a real URL per screen, status as text plus color, confirm before delete) on top of the existing chrome. No new palette, glass, or tinted KPI cards.

## Navigation

```mermaid
flowchart TD
  index["Reports index: one row per assessment or quiz"]
  round["Round results page"]
  quiz["Quiz results page"]
  sheet["Participant sheet: answers and attempt list"]
  index -->|"Open assessment"| round
  index -->|"Open quiz"| quiz
  round -->|"Round switcher"| round
  round --> sheet
  quiz --> sheet
```

- Assessments: `/assessments/reports` stays the index. A round opens at `/assessments/:activityId/rounds/:roundId/results`. Existing `/assessments/reports/:resultId` stays the single-result page. Old `?activityId=&roundId=` links redirect to the round URL.
- Quizzes have no rounds. `/quizzes/reports` is the index. A quiz opens at `/quizzes/:activityId/results`. Publish for a quiz lives on that page, same panel as a round.
- Breadcrumb: Reports & Results / assessment name / round name. Round switcher (select on small screens, tabs from `md`) changes the URL and reloads only that round’s participants. A one-round assessment opens that round directly.

## Reports index

One row per assessment or quiz. Columns: name, activity status, rounds (assessments only), registered, completed, not started, and a score-release summary such as “Scores visible”, “Held”, or “2 new attempts waiting”. The summary is a link to the round that needs attention. No Publish or Unpublish buttons here.

Search by name, filter by activity status, Clear Filters, same pager as other lists. KPIs on this page count activities in view (total, active, rounds or quizzes waiting to publish), not participants.

This needs a compact overview from the API (one row per activity, including each round’s `scoreRelease`, `resultsPublishedAt`, and `withheldCount`). The index must not download every participant row.

## Round and quiz results page

This is the only place an admin publishes.

Header actions, already scoped because the assessment or quiz is known: Import marks, Download report. The “choose one assessment first” hint goes away.

**Score release panel** (one card, four states, text plus a status pill):

- After submit: “Students see scores as soon as they submit.” No publish button. Short link back to the round or quiz setting in the editor, where the After submit / After publish switch stays.
- After publish, never published: “Scores are held.” Primary button **Publish results**.
- Published, nothing new: “Published on {date}. Students can see their scores.” Outline **Unpublish results**, separated from the primary action.
- Published, new attempts still held: “Published on {date}. {n} new attempts are still hidden.” Primary **Publish new results**, outline Unpublish.

Confirm copy stays specific (everyone on this round, or only the new attempts). Remove the header publish buttons, the multi-round release list, and the extra alert.

Below the panel: the five existing metrics for this round only (registered, completed, not started, average score, pass rate). Then the participant table, one row per person on this round: name, Registration ID, attempts used, marks, percent, result, attempt status, submitted. Column picker, sort, search, attempt-status filter, and auto-submitted filter stay. Assessment, round, and contest filters do not; those choices are the page you are on. Opening a row still uses the existing sheet ([admin/src/pages/assessment-report-sheet.tsx](admin/src/pages/assessment-report-sheet.tsx), [admin/src/pages/quiz-report-sheet.tsx](admin/src/pages/quiz-report-sheet.tsx)) and the result detail link.

## Delete attempt

Remove Delete attempt from the registrations list and from [admin/src/pages/registration-detail.tsx](admin/src/pages/registration-detail.tsx). Delete registration stays.

On a results row, **Delete attempts** shows only when that person has at least one attempt on this round or quiz, and only for admins who can already wipe attempts. The dialog asks first, then still requires the password confirm:

- One attempt stored: confirm deleting that attempt. Show its number, status, and score.
- More than one: choose **All attempts on this round** (for example 2 of 3 used) or **One attempt**, then pick Attempt 1, 2, or n with status and score so they can be told apart.
- Copy states that the registration and any other rounds stay, and that this cannot be undone.

The same choice is available inside the sheet: each attempt row can delete that attempt, and the attempt section can delete all of them on this round. Both paths use the same dialog.

API: keep today’s round-wide wipe for “all”. Add a single-attempt delete that removes only that attempt and its responses, then rebuilds or clears the counted result from whatever attempts remain. Do not delete sibling attempts on the same round.

## Left as they are

- Score release **setting** (After submit / After publish) stays in the assessment round editor and the quiz editor. Only the publish **action** moves.
- Import, download, column visibility, sheet answer review, result detail, permissions (`canFull` to publish or delete, `canEdit` to import), and empty / error / loading states stay.
- Participant registration is unchanged apart from losing Delete attempt.

## Tests

- Admin: index renders activities rather than participant rows; round page shows one release panel and only that round’s rows; delete dialog offers all versus one when attempts are more than one; registrations no longer expose Delete attempt.
- API: single-attempt delete leaves the other attempts on that round and does not touch another round; round-wide delete still clears only that round.
