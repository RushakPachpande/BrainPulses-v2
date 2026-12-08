---
name: Kind access and users
overview: Hide quiz or assessment surfaces when that access is none, keep registration forms that include the hidden kind view-only, rename remaining invite copy to Add User, and lock the existing super-admin visibility rules with a test.
todos:
  - id: kind-gates
    content: Add canViewKind and canEditForm; hide nav, routes, and dashboard for a kind set to none
    status: completed
  - id: forms
    content: View-only registration forms that include a kind the user cannot edit; filter wizard activities; enforce on the API
    status: completed
  - id: add-user-copy
    content: Replace remaining Invite User copy with Add User
    status: completed
  - id: super-admin-test
    content: Lock existing super-admin list and create rules with an API test
    status: completed
isProject: false
---

# Kind-scoped access, Add User, super admins

Access levels stay `none | view | edit | full` on each membership ([`admin/src/lib/access.ts`](admin/src/lib/access.ts), [`api/src/middleware/auth.ts`](api/src/middleware/auth.ts)). Super admins keep both kinds. A level still means what it means today: view can open, edit can change, full can publish and archive.

## 1. Hide a kind set to none, and lock forms that use it

**Rule.** A kind at `none` is absent from that login: sidebar group, direct URLs, dashboard cards, and form fields for that kind. A registration form that assigns any activity of that kind stays on the forms list and can be opened, but every mutation is off (edit, assign, add registration, link on/off, regenerate, registrant edit). A form is editable only when every kind it assigns is `edit` or `full` for this user. An empty form stays editable when the higher of the two levels is `edit` or `full` (`canMutateOrg`). Both kinds at `view` or above show both areas, and each area still follows its own level.

```mermaid
flowchart TD
  login[Signed-in admin]
  login --> quizNone{quizAccess is none}
  quizNone -->|yes| hideQuiz[Hide Quizzes nav routes and quiz fields]
  quizNone -->|no| showQuiz[Show Quizzes at view edit or full]
  hideQuiz --> formCheck{Form assigns a quiz}
  formCheck -->|yes| viewOnly[Form is view only]
  formCheck -->|no| byAssessment[Follow assessment level]
```

**Admin**

- Add `canViewKind` next to `canEditKind` in [`admin/src/lib/access.ts`](admin/src/lib/access.ts). Add `canEditForm(membership, { quizCount, assessmentCount })`: each count above zero requires `canEditKind` for that kind; both zero uses `canMutateOrg`.
- [`admin/src/layouts/admin-layout.tsx`](admin/src/layouts/admin-layout.tsx): drop the Quizzes or Assessments group when that access is `none`. Drop “Create Quiz” / “Create Assessment” / “Create New Form” unless that action’s edit check passes. “Create New Form” stays when `canMutateOrg` is true.
- [`admin/src/contexts/require-access.tsx`](admin/src/contexts/require-access.tsx) and [`admin/src/routes/app-routes.tsx`](admin/src/routes/app-routes.tsx): a `viewKind` gate on every `/quizzes` and `/assessments` route. `none` redirects to `/dashboard`. Edit routes keep the existing `editKind` gate.
- [`admin/src/pages/dashboard.tsx`](admin/src/pages/dashboard.tsx) and [`api/src/modules/dashboard/service.ts`](api/src/modules/dashboard/service.ts): omit Active Quizzes, the quiz performance chart, and quiz audit lines when quiz access is `none` (same for assessments). Quick actions already use `canEditKind`. Leave Total Participants and Completed Attempts.
- Registration forms in [`admin/src/pages/participants.tsx`](admin/src/pages/participants.tsx) and [`admin/src/pages/contest-form-view.tsx`](admin/src/pages/contest-form-view.tsx): hide the Quizzes column and quiz activity group when quiz access is `none` (and the assessment equivalents). Replace `canMutate` on edit, assign, add registration, share-link controls, and registrant edit with `canEditForm`. The edit route redirects to the view page when the form fails that check.
- [`admin/src/pages/contest-form-wizard.tsx`](admin/src/pages/contest-form-wizard.tsx): the activity picker lists only kinds the user can edit.

**API.** Contest-form create, update, registrant patch, link changes, and give-activity reject with forbidden when the saved form or the incoming activity ids include a kind below `edit`. Reuse [`assertActivityAccess`](api/src/modules/activities/service.ts). List and get stay available so the form can still be viewed. Activity, registration, report, and result routes already enforce kind access.

## 2. Say Add User

Visible copy only. Keep `POST /api/users/invite`, `inviteUser`, and the stored audit action `user.invite`.

- [`admin/src/pages/user-editor-dialog.tsx`](admin/src/pages/user-editor-dialog.tsx): title “Add User”, submit “Add user”, toasts “User added.” / “Could not add user.” The Users page and dashboard already say Add User.
- User-facing API and audit phrases: “Only a super admin can add another super admin.” in [`api/src/modules/users/service.ts`](api/src/modules/users/service.ts); dashboard phrase “added a user”; staff-audit description in [`api/src/lib/staff-audit-core.ts`](api/src/lib/staff-audit-core.ts).

## 3. Super admin create and list

This is already enforced. Do not rebuild it.

- List and get omit `super_admin` unless the actor is a super admin ([`listUsers`](api/src/modules/users/service.ts) / [`getMembership`](api/src/modules/users/service.ts)). [`admin/src/pages/users.tsx`](admin/src/pages/users.tsx) filters `Super Admin` the same way.
- Create allows Super Admin only when the actor is a super admin ([`user-editor-dialog.tsx`](admin/src/pages/user-editor-dialog.tsx)). Invite and update reject a non-super-admin who sets `role: super_admin`.

Add [`api/test/users-roles.test.ts`](api/test/users-roles.test.ts) for the list filter and the forbidden create. No UI change unless that test shows a hole.

## Tests

- [`admin/test/kind-access.test.ts`](admin/test/kind-access.test.ts): `none` is not viewable; a form with a quiz is not editable when quiz access is `none` or `view`; an assessment-only form is editable at assessment `edit`; both `full` can edit a mixed form.
- API: contest-form update forbidden when the form includes a kind the actor cannot edit; users-role cases above.

After code changes, run `graphify update .` from the repo root.
