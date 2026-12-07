---
name: Desktop table actions
overview: Replace the wrapping labeled action buttons in wide tables with one actions menu, so each row is only as tall as its text. Mobile cards keep the labeled two-column buttons.
todos:
  - id: menu-presentation
    content: Add a menu presentation to RowActions and use it on wide tables
    status: completed
  - id: extra-actions
    content: Fold participant Copy link and Assign activity into the same menu
    status: completed
  - id: docs-tests-check
    content: Update DESIGN.md, test the menu, and check Users at 1280px and 375px
    status: completed
isProject: false
---

# Desktop table row actions

Wide tables are tall because [`RowActions`](admin/src/components/row-actions.tsx) renders every action as a 44px outline button with an icon and a label (`View`, `Edit`, `Reset password`, `Delete`). Those buttons wrap inside the actions cell, so one row becomes two or three control-heights. The data itself is one line.

Keep the mobile cards as they are: labeled buttons, two columns, last button full width when the count is odd.

## Desktop treatment

Use one menu per row. This matches the list-table rule already written for admin chrome (kebab View/Edit) and is the usual pattern for a table with more than one row action.

- Trigger: one 44px icon button, `Ellipsis` from `lucide-react`, accessible name `Actions`. It sits in the actions cell and does not wrap.
- Menu: existing `DropdownMenu` from [`admin/src/components/ui/dropdown-menu.tsx`](admin/src/components/ui/dropdown-menu.tsx), aligned to the end. Each item keeps its current icon and label.
- Destructive items (`Delete`, `Delete registration`, `Delete attempt`, `Deactivate`) stay visually distinct and sit after a separator. Confirmations on the pages stay as they are.
- A row with only one action stays a single quiet control, not a menu. [`admin/src/pages/reports.tsx`](admin/src/pages/reports.tsx) already does this with `View result`.
- Clicking the row still opens the record. The menu trigger is a button, so it does not also fire that click.

Icon-only buttons in the cell would also shorten the row, but the labels would be hidden again. The menu keeps the labels without paying for them in row height.

## Where it changes

[`RowActions`](admin/src/components/row-actions.tsx) gains `presentation: 'buttons' | 'menu'`.

- `buttons` is what the narrow cards use today.
- `menu` is the wide table.
- Each list page passes `presentation={narrow ? 'buttons' : 'menu'}`.

Registration forms add Copy link and Assign activity beside `RowActions` in [`admin/src/pages/participants.tsx`](admin/src/pages/participants.tsx). Those become optional items on `RowActions` so the desktop cell is still one menu, and the mobile card still lays them out in the same button grid.

The actions cell in [`admin/src/components/responsive-records.tsx`](admin/src/components/responsive-records.tsx) stays on one line (`whitespace-nowrap`) so the menu cannot wrap under the other columns.

Update the wide-table sentences in [`docs/design/DESIGN.md`](docs/design/DESIGN.md): at 720px and wider, row actions are a menu; below that, the card button grid stays.

## Check

Extend [`admin/test/responsive-records.test.tsx`](admin/test/responsive-records.test.tsx) or add `admin/test/row-actions.test.tsx`: menu presentation exposes one `Actions` button; opening it shows the labels; a destructive item is present; `buttons` presentation still renders each label. Run only that file.

Reuse the admin server on port 5173. On Users at about 1280px, rows should be one text line plus the menu, and View, Edit, Reset password, and Delete should appear from that menu. At about 375px the cards should look as they do now.
