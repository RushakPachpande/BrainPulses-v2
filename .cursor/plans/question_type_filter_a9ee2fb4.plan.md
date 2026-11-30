---
name: Question type filter
overview: Add a Type multi-select toolbar filter beside Status on the Questions panel (quiz + assessment rounds) and mirror it on bank-form, using existing typesForKind and selectionMatches.
todos:
  - id: panel-type-filter
    content: Add Type multi-select to quiz-questions-panel filteredQuestions + Toolbar
    status: completed
  - id: bank-form-type-filter
    content: Mirror Type filter on bank-form.tsx
    status: completed
  - id: verify-type-filter
    content: Admin typecheck/lint + graphify update
    status: completed
isProject: false
---

# Question Type filter

## Scope

Client-side only. [`QuizQuestionsPanel`](admin/src/pages/quiz-questions-panel.tsx) already powers quiz Questions and assessment round banks via `kind` (`activity-wizard`). Mirror the same filter on [`bank-form.tsx`](admin/src/pages/bank-form.tsx) so the duplicated toolbar stays aligned.

No API or schema changes.

## Implementation

### [`quiz-questions-panel.tsx`](admin/src/pages/quiz-questions-panel.tsx)

1. Import `typesForKind` from [`bank-question-types.ts`](admin/src/pages/bank-question-types.ts) (already imports `bankQuestionTypeLabel`).
2. Add state: `const [typeFilter, setTypeFilter] = useState<string[]>([]);`
3. In `filteredQuestions`, after the status check: `if (!selectionMatches(typeFilter, item.type)) return false;` and add `typeFilter` to the memo deps.
4. Extend the `filters` array with a second `ToolbarFilter`:

```ts
{
  name: 'Type',
  options: [...typesForKind(kind)],
  values: typeFilter,
  onValuesChange: setTypeFilter,
}
```

Quiz shows MCQ/MSQ; assessment shows the seven authorable types from `typesForKind('assessment')`. Empty selection = All (existing `selectionMatches` / Toolbar Clear Filters).

### [`bank-form.tsx`](admin/src/pages/bank-form.tsx)

Same three steps (`typeFilter` state, `selectionMatches` in the question filter memo, Type entry in `questionFilters`) using that page’s existing `kind`.

## Verification

- `npm run typecheck` / `npm run lint` in `admin/`
- Smoke: quiz Questions — Type filters MCQ vs MSQ; assessment round — Type lists assessment types; Clear Filters resets Type + Status; search and activate/deactivate unchanged
- `graphify update .` after edits