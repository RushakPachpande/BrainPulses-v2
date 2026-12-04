---
name: Sidebar nav refactor
overview: Keep all current admin sidebar destinations, restyle the left nav to the mock’s hierarchical look (lavender active, chevrons, indented children), and add Create children for Registration Forms, Assessments, and Quizzes that link to existing routes.
todos:
  - id: update-nav-config
    content: "Rewrite nav array: Registration Forms group + Create children for forms/quizzes/assessments; keep other items"
    status: completed
  - id: refine-navitem-ui
    content: Refine NavItem hierarchy styling, active matching, expand transition; keep icons and permissions filter
    status: completed
  - id: sidebar-css-tweaks
    content: Minimal index.css sidebar submenu spacing/typography/transition if layout utilities are not enough
    status: completed
  - id: verify-sidebar
    content: Manual nav check + admin typecheck/lint/format:check
    status: completed
isProject: false
---

# Admin sidebar navigation refactor

## Decisions (confirmed)

- **1A:** Keep every current destination (Sponsors, Contests, Quizzes, Settings children, Design System gate). Do not add Integrations, Participates, Upload, or top-level Reports/Users.
- **Create links as mock:** Add create children that point at existing routes only. No new pages.
- **Icons:** Keep current parent Lucide icons. Do not add child icons (structure/layout only).
- **Active chrome:** Keep BrainPulses sidebar tokens and the DESIGN.md active rail (`--sidebar-accent` / purple foreground / 3px rail). Align spacing, weight, indent, and expand behavior with the mock.

## Target hierarchy

```text
Dashboard                         → /dashboard
Registration Forms (expandable)
  All Forms                       → /participants
  Create New Form                 → /participants/forms/new
Sponsors                          → /sponsors
Contests                          → /contests
Quizzes (expandable)
  All Quizzes                     → /quizzes
  Create Quiz                     → /quizzes/new
  Registrations                   → /quizzes/registrations
  Reports & Results               → /quizzes/reports
Assessments (expandable)
  All Assessments                 → /assessments
  Create Assessment               → /assessments/new
  Registrations                   → /assessments/registrations
  Reports & Results               → /assessments/reports
Settings (expandable)
  General / Email / Users / Design System  (unchanged; Design System still super_admin-only)
```

`Create New Form` → `/participants/forms/new` is safe: [contest-form-wizard.tsx](admin/src/pages/contest-form-wizard.tsx) already opens `ContestFormCreateDialog` when sponsor/contest query params are missing.

## Implementation (sidebar only)

Primary file: [admin/src/layouts/admin-layout.tsx](admin/src/layouts/admin-layout.tsx)

1. **Update `nav` array** — Convert Registration Forms from a leaf to a group (`end: false`, children above). Insert Create Quiz / Create Assessment after the “All …” children. Leave Sponsors, Contests, Settings as today. Preserve Design System filter in `navItems`.

2. **Refine `NavItem` layout/behavior** (no parallel sidebar):
   - Parent row: icon left, label, chevron far right; whole row toggles expand (already).
   - Auto-expand when any child (or parent path) is active (already); extend child active detection with `useMatch` / path prefix so `/assessments/new`, `/participants/forms/new`, and nested registration/result URLs highlight the right child/group.
   - Expand/collapse: keep chevron rotation; add a short height/opacity transition on the submenu (CSS or simple collapsible classes) instead of hard mount-only if practical without new deps.
   - Child rows: indented, smaller/lighter type than parents; no child icons; active child uses existing `SidebarMenuSubButton` `isActive` + sidebar accent tokens.
   - Rail/collapsed mode: keep `group-data-[collapsible=icon]` behavior; hide chevrons/submenus when collapsed (already).

3. **Supporting styles only if needed** in [admin/src/index.css](admin/src/index.css) under existing `[data-slot='sidebar-*']` rules — submenu indent, child typography weight, expand transition. Do not invent a new palette; do not restyle header/footer/page content.

## Out of scope

- No changes to page layouts, ModuleNav, routes, permissions logic beyond existing Design System filter, or new destinations.
- No icon library change; no wholesale icon swap.

## Verify

- Click every sidebar item (including Create links) and confirm existing pages open.
- Active lavender state on leaf, parent (when child active), and child.
- Parent auto-expands on deep links; chevron reflects state.
- Design System still hidden for non–super admins.
- Collapsed rail + mobile drawer still work.
- `npm run typecheck`, `npm run lint`, `npm run format:check` in `admin/`.

## Skills on execute

Read project [accessibility](d:\Code\BrainPulses v2.0\.agents\skills\accessibility\SKILL.md) before coding (aria-expanded, focus). Skip inventing a new visual direction from `frontend-design`; stay on existing tokens / shadcn sidebar.