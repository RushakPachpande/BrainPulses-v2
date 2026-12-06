# BrainPulses Documentation Hub

**Audience:** Product, design, engineering, QA, operations and AI coding agents.  
**Status:** Initial baseline. Current implementation is distinguished from proposals.

| Document | Purpose | Status |
|---|---|---|
| [BRD](product/BRD.md) | Business goals, stakeholders, scope, value, risks | Draft for validation |
| [PRD](product/PRD.md) | Product requirements, features and acceptance criteria | Initial baseline |
| [TRD](engineering/TRD.md) | Stack, architecture and technical requirements | Admin, participant, and API current; VPS deploy current |
| [DESIGN](design/DESIGN.md) | Mandatory UI/UX contract for the current admin theme | Normative |
| [Color palette](COLOR_PALETTE.md) | Brand and semantic colors for that theme | Canonical |
| [Stitch extraction](../.stitch/DESIGN.md) | Same visual system, formatted for Stitch | Current |
| [Agent notes](../AGENT.md) | Workspace and reference rules for AI agents (plus `.cursor/rules/`) | Normative |
| [Local stack](handoff/LOCAL_PRODUCTION.md) | Boot order, ports, seed logins, reset | Current |
| [Customer test](handoff/CUSTOMER_TEST.md) | End-to-end manual test script | Current |
| [DB Structure](architecture/DB_STRUCTURE.md) | Data model overview | Current summary; live schema is `api/prisma/schema.prisma` |
| [API Structure](architecture/API_STRUCTURE.md) | API modules and conventions | Current summary; contract is `api/openapi.yaml` |
| [Dependency map](architecture/DEPENDENCY_MAP.md) | Critical-flow traces from the 2026-10-23 audit | Baseline snapshot |
| [Baseline audit](engineering/BASELINE_AUDIT.md) | Command results and inventory | Historical (2026-10-24; predates `client/` removal) |
| [Refactoring register](engineering/REFACTORING_REGISTER.md) | Ordered engineering backlog | Historical backlog |
| [Progress](engineering/PROGRESS.md) | Resume point for the excellence mission | Historical (2026-11-07) |
| [Quality gates](engineering/QUALITY_GATES.md) | What each check covered at the time | Historical |
| [UAT 2026-11-13](handoff/UAT_2026-11-13.md) | UAT run record | Historical |
| [Implementation plan](engineering/IMPLEMENTATION_PLAN.md) | Phased delivery | Proposed |
| [Security & privacy](engineering/SECURITY_PRIVACY.md) | Security baseline | Requirements |
| [Testing & QA](engineering/TESTING_QA.md) | Test strategy | Requirements |
| [Release checklist](engineering/RELEASE_CHECKLIST.md) | Release gate | Template |
| [VPS deploy (short)](../DEPLOY.md) | Root quick reference: `setup.sh` / `update-deploy.sh` | Current |
| [VPS deploy (detailed)](ops/DEPLOY.md) | Production bootstrap, PM2, nginx, update runbook | Current |
| [Email accounts OAuth](ops/EMAIL_ACCOUNTS_OAUTH.md) | Microsoft / Gmail / Zoho credentials, redirect URI, Connect for registration mail | Current |
| [Repository audit](REPOSITORY_AUDIT.md) | Architecture + mission decisions | Historical (predates `client/` removal) |
| [Queue system](QUEUE_SYSTEM.md) | BullMQ jobs, handshake, backpressure | Current |
| [PM2](PM2_CONFIGURATION.md) | API + worker ecosystem | Current |
| [Load balancing](LOAD_BALANCING.md) | Single-instance API; scale prerequisites | Current |
| [File uploads](FILE_UPLOADS.md) | Upload layout and controls | Current |
| [Environment](ENVIRONMENT_CONFIGURATION.md) | Env file resolution per app | Current |
| [GitHub Actions](GITHUB_ACTIONS.md) | Check CI + manual deploy | Current |
| [Dependencies & security](DEPENDENCIES_AND_SECURITY.md) | Audit results and deferred majors | Current |
| [Final engineering report](FINAL_ENGINEERING_REPORT.md) | Mission verification evidence | Historical (hardening run) |
| [ADR template](templates/ADR-TEMPLATE.md) | Architecture decisions | Ready to use |

## Verified current-state facts
- The repo has three apps: `admin/`, `participant/`, and `api/`. The legacy `client/` app has been removed.
- `admin/` and `participant/` are React 19 + TypeScript + Vite with Tailwind CSS v4. Admin uses shadcn/ui (`radix-nova`), Radix UI, `lucide-react`, React Router, TanStack Query, Recharts and Sonner.
- The live theme is Royal Violet `#45058F` on a porcelain canvas in light mode, and Vivid Violet `#7E22CE` on night navy in dark mode. Each app owns its tokens in `src/styles/tokens.css`.
- Admin routes cover dashboard, registration forms, sponsors, contests, quizzes, assessments (with rounds), registrations, reports & results, and settings (general, email accounts, templates, users, design system). Question banks are managed inside the quiz/assessment wizard.
- Participant routes cover login, public registration (`/register/:slug`), dashboard, quiz/assessment library, activity detail, attempts, and results.
- `admin/src/services/index.ts` calls the API. `VITE_USE_FIXTURES=true` is honored only in DEV builds.
- `api/` is an Express 5 service with Prisma, PostgreSQL, Redis, BullMQ, and server-side auth. Critical flows are traced in [architecture/DEPENDENCY_MAP.md](architecture/DEPENDENCY_MAP.md).
- Settings saves that are still local-only are called out in the page that owns them. Do not treat every settings control as a confirmed persistent write.

**Status vocabulary:** Implemented = present and verified; Prototype = local UI/state; Proposed = not implemented; Decision required = owner must choose; Deferred = out of scope for now.

Update docs when decisions change. Use ADRs for architectural, security, data, deployment and maintenance decisions. Never describe proposed infrastructure as implemented.
