---
name: Mobile record cards
overview: "Restyle the shared mobile record card so each row reads like the reference: a name headline with status on the right, full-width label/value rows, and labeled action buttons in a two-column grid (the last button spans the row when the count is odd). Desktop tables stay as they are."
todos:
  - id: card-layout
    content: "Restyle RecordPanel: headline, left checkbox, status on the right, full-width label/value rows"
    status: completed
  - id: actions-grid
    content: Labeled card actions in a 2-column grid; last button full width when the count is odd; drop iconsOnly on narrow lists
    status: completed
  - id: skeleton-docs-tests
    content: Match the loading skeleton, update DESIGN.md, add responsive-records tests, then check 375/768/1280
    status: completed
isProject: false
---

# Mobile record card revamp

The reference is a structure, not a new palette. Keep BrainPulses tokens, `StatusPill`, 12px flat cards, and the 44px control height. Do not copy the purple backdrop, drop shadow, or one-off status colors.

All narrow lists go through [`admin/src/components/responsive-records.tsx`](admin/src/components/responsive-records.tsx) (`RecordPanel`). One layout change covers Users, Participants, activities, banks, registrations, reports, and the other `ResponsiveRecords` pages. Tables at 720px and wider are unchanged.

## Card layout

```
[checkbox]  Headline                         [Status]
            identity line (email, ID, …)
-------------------------------------------------
Label                               Value
Label                               Value
-------------------------------------------------
[ Action ] [ Action ]
[ Action spans full width if odd ]
```

- Headline is the `title` column only. No small field label above it. `identity` stays a muted line under the headline, including `identityPrefix`.
- Checkbox moves to the left of the headline (44px hit area) so it does not compete with status.
- `status` and `pill` sit on the right of the headline, top-aligned. Existing pills keep their own colors.
- `primary`, `details`, `half`, and `wide` become one full-width row each, in column order. Label on the left (`text-sm text-muted-foreground`), value on the right (`text-sm`, wraps, `text-right`). Hairline `border-border` between rows. This replaces the current two-column label-over-value grid in `CardFields`.
- `lead` and `media` stay supported on the left of the headline. No page uses them today.
- Selected and hover states stay the rules already on `[data-slot='record-panel']` in [`admin/src/index.css`](admin/src/index.css). Keyboard open (`Enter` / `Space`) and “click the card, not a button” stay as they are.
- Narrow loading skeleton in [`admin/src/components/loading-skeletons.tsx`](admin/src/components/loading-skeletons.tsx) matches this shape: headline, status chip, identity line, three rows, two action blocks.

## Actions

Today every list passes `iconsOnly={narrow}`, so the card shows icon buttons. On the card, show the label and icon.

- Remove `iconsOnly={narrow}` from the nine `RowActions` call sites (users, participants, activity list, question banks, registrations, both report pages, email templates, contest form view). Wide tables already pass `iconsOnly={false}` when the container is not narrow, so their labels stay.
- [`admin/src/pages/reports.tsx`](admin/src/pages/reports.tsx) renders one link button. That single control becomes the full-width outline-style row (it is the only, odd, child).
- In [`admin/src/index.css`](admin/src/index.css), make `[data-slot='record-actions']` a 2-column grid at every card width (drop the 480px gate). The `RowActions` wrapper uses `display: contents` inside that slot so each button is a grid cell. A last child that is also an odd child spans both columns (`grid-column: 1 / -1`). Examples: 1 button = full width; 2 = one row; 3 = a pair plus a full-width last button (often Delete). Buttons stay `width: 100%`, `min-height: var(--control-h)`, outline or destructive as they are now.
- This grid is card-only. The table cell does not use `data-slot="record-actions"`.

## Docs and tests

- Update the table recipe in [`docs/design/DESIGN.md`](docs/design/DESIGN.md) (section 6 and the 720px sentence in section 8): headline and identity, status on the right, label/value rows, labeled actions in the odd/even grid. Remove “icon-only actions” for these cards.
- Add [`admin/test/responsive-records.test.tsx`](admin/test/responsive-records.test.tsx): narrow card shows headline, identity, status in the header, a `dl` row per field, and does not use the old two-column field grid. Cover 1, 2, and 3 actions rendering as separate buttons inside `record-actions`. Cover an empty list. Run only that file from `admin/`.

## Check

Reuse the admin dev server on port 5173 if it is already listening. Otherwise ask before starting it. Check a list with selection and several actions (Users) and a list with one action (report results) at about 375px and 768px, in light and dark. Desktop table at 1280px should look unchanged.

No new dependencies. No commit unless you ask for one. After the code change, run `graphify update .`.
