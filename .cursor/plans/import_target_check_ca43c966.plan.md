---
name: Import target check
overview: The Import marks button will ask which quiz or assessment the file belongs to, and the server will reject the whole workbook unless every attempt and round matches that choice.
todos:
  - id: import-dialog
    content: Open a quiz or assessment select before the marks file picker and send the chosen activity id.
    status: completed
  - id: target-check
    content: Reject the whole workbook unless every attempt and sheet matches the chosen quiz or assessment and its rounds.
    status: completed
  - id: stamp-keys
    content: Write Activity ID and Round ID on ImportKeys for new exports and require them when present.
    status: completed
  - id: import-tests
    content: Cover a matching import and the mismatch cases in api/test.
    status: completed
isProject: false
---

# Import marks only into the chosen quiz or assessment

Today [ImportMarksButton](admin/src/pages/quiz-report-download.tsx) opens the file picker immediately, and [importReportMarks](api/src/lib/report-marks-import.ts) updates every attempt id in the file. A workbook from another quiz or assessment still writes those marks. Sheet names are display names, so they cannot be trusted.

## Ask first

Keep the outline **Import marks** button. Clicking it opens a dialog, then the file picker.

- Quiz reports: a select of quizzes from `data.options.quizzes` (`id`, `name`). Label: `Quiz`.
- Assessment reports: a select of assessments from `data.options.assessments`. Label: `Assessment`.
- If the page filter is already one quiz or one assessment, preselect it. The person can still change it.
- **Choose file** stays disabled until one option is selected. Cancel closes the dialog and does not upload.
- Send the chosen id with the existing multipart `file` field.

Use the dialog and select already on this page. Do not add a second picker style.

## Reject the whole file before any write

`importReportMarks` takes `{ kind: 'quiz' | 'assessment', activityId }`. The quiz import route only accepts a quiz; the assessment route only accepts an assessment. If the activity is missing or the wrong kind, return 400 and write nothing.

Then, for every attempt id in the workbook:

- It must belong to the chosen activity in this organization.
- A quiz file must contain only that quiz. Any other quiz, or an assessment attempt, rejects the file.
- An assessment file must contain only that assessment. Each attempt’s round must still be a round of that assessment. A missing, deleted, or foreign round rejects the file.
- One sheet must not mix quizzes or rounds. A sheet of absent rows (no attempt id) is ignored, as it is today.
- A file that covers only some rounds of the chosen assessment is valid. The check is that every included round belongs to it, not that every round is present.

Name the other quiz, assessment, or round in the error so the mismatch is obvious. Do not import the matching rows and skip the rest.

## Stamp identity on new downloads

Add `Activity ID` and `Round ID` to the hidden `ImportKeys` sheet in [report-workbook.ts](api/src/lib/report-workbook.ts). Quiz exports write the quiz id and a blank round id. Assessment exports write the assessment id and that sheet’s round id, from [quiz-reports/export.ts](api/src/modules/quiz-reports/export.ts) and [assessment-reports/export.ts](api/src/modules/assessment-reports/export.ts).

On import, if those columns are present they must agree with the chosen activity and with each attempt’s real activity and round. A blank or shifted id is a reject. Older files that have no identity columns still import when the attempts themselves belong to the chosen activity and its rounds.

## Tests

Extend [api/test/report-workbook.test.ts](api/test/report-workbook.test.ts) for the new key columns, and add a pure target check in `api/test/` that covers: the matching quiz, a second quiz in the same file, a quiz file sent to an assessment, an assessment whose round is not one of its rounds, and one sheet that mixes two rounds. No marks are applied in those failure cases.
