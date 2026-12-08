---
name: Audit admin role
overview: Give audit logs their own hidden staff role, seed the first audit admin, and restyle the log as a scannable activity feed that only that role can open.
todos:
  - id: role-seed
    content: Add audit_admin, seed and insert auditadmin@brainpulses.com in both orgs
    status: completed
  - id: hide-api
    content: Hide the role from admin and super admin; audit-admin-only account API
    status: completed
  - id: shell
    content: Restrict nav and routes so only audit admins see the log and audit-admin accounts
    status: completed
  - id: log-ui
    content: Restyle the log as a day-grouped activity feed with inline field changes
    status: completed
isProject: false
---

# Audit admin and a clearer audit log

Audit logs move off the admin and super-admin menus onto a hidden **audit admin** role. The first account is seeded and inserted into the current database. The log itself stays on the existing admin tokens and list chrome, with a tighter activity-feed layout.

## Role

Add `audit_admin` to `MembershipRole` in [api/prisma/schema.prisma](api/prisma/schema.prisma), with a migration.

- Seed and live database: `auditadmin@brainpulses.com` / `Password123!`, name **Audit Admin**, active membership in **both** NextGenInnov8 and GreyCaps (same orgs as the other staff accounts), access `none` for assessments and quizzes.
- Update [api/prisma/seed.ts](api/prisma/seed.ts) so a reseed recreates that user. Also upsert the same user into the database now, without wiping other data.
- They sign in through the existing admin login. After sign-in they land on the audit log, not the dashboard. The org switcher still works, because each log is stored per organization.
- JWT and `requireRole` accept the new role. Every other API route returns 403 for this role. Allowed routes: session, sign-out, change own password, staff audit, and audit-admin account management.

## Who can see them

Admins and super admins never see this role.

- [api/src/modules/users/service.ts](api/src/modules/users/service.ts) excludes `audit_admin` from list, get, update, delete, and password reset for `admin` and `super_admin`. A direct id returns 404.
- Invite and membership update schemas stay `super_admin | admin` only, so neither role can create or promote someone into this role.
- User-page counts and any staff pickers use the same exclusion.
- A new `/api/audit-admins` router, `requireRole('audit_admin')` only, lists and manages **only** audit-admin memberships in the current organization: create, edit name/email/active, delete, and password reset. Creating one also adds the same user to the actor’s other organizations, so a second audit admin can audit both orgs. They cannot edit admins or super admins.

## Shell

In [admin/src/layouts/admin-layout.tsx](admin/src/layouts/admin-layout.tsx) and [admin/src/routes/app-routes.tsx](admin/src/routes/app-routes.tsx):

- Remove **Audit log** from Settings for admin and super admin. Those routes redirect away.
- Audit admin nav is only **Audit log** and **Audit admins**. Any other admin path redirects to the log.
- Role label in the sidebar is **Audit Admin**.
- Audit admins page reuses the users list chrome (search, table, pagination, editor dialog) with create, edit, delete, and password reset limited to this role.

## Log UI

Keep the current data, export menu, date-range picker, reversible filter, and row click. Restyle only [admin/src/pages/audit-log.tsx](admin/src/pages/audit-log.tsx) and [admin/src/pages/audit-log-detail.tsx](admin/src/pages/audit-log-detail.tsx) with existing tokens (`primary`, `muted`, `success`, `destructive`) and shadcn. No new palette.

What the research supports and this app can actually show:

- Group rows by day. Each row leads with the actor, a plain-language action, the target, and a relative time plus the exact timestamp.
- Show the first changed fields on the row (`name: before → after`) so the list answers who/what/when without opening the event. Long text stays truncated with the full value on the detail page.
- Detail page: before/after pairs use text labels as well as color (added, removed, changed). The ghost **Back to audit log** link stays content-sized.
- Empty, loading, and error states stay on the existing skeleton and alert patterns.
- Do not add IP, device, or a second visual system. Those are not stored, and the admin chrome already defines the look.

Staff-audit API gate changes from `super_admin` to `audit_admin` in [api/src/modules/staff-audit/routes.ts](api/src/modules/staff-audit/routes.ts). Rollback stays password-confirmed and snapshot-checked.

## Tests

- API: admin and super admin get 403 on the log and 404 if they request an audit-admin membership. An audit admin can list the log, create another audit admin, and cannot invite a normal admin.
- Admin: nav hides the log for super admin, the audit-admin shell only shows the two items, and a row still opens the review page.
