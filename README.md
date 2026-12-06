# BrainPulses v2.0

Multi-tenant platform for running quizzes and multi-round assessments. Administrators build registration forms, question banks, and activities; participants register, sign in, take timed attempts, and see published results. All apps share one API, Postgres, and Redis.

| Package                        | Role                                                                                  | Local URL             | LAN URL                |
| ------------------------------ | ------------------------------------------------------------------------------------- | --------------------- | ---------------------- |
| [`admin/`](admin/)             | Administrator workspace (forms, contests, quizzes, assessments, reports, mail, users) | http://localhost:5173 | `http://<lan-ip>:5173` |
| [`participant/`](participant/) | Participant portal (registration, sign-in, attempts, results)                         | http://localhost:5174 | `http://<lan-ip>:5174` |
| [`api/`](api/)                 | Express 5 API, Prisma (Postgres), JWT cookie auth, BullMQ jobs and worker             | http://127.0.0.1:3002 | `http://<lan-ip>:3002` |

Production runs **API + BullMQ worker + Admin + Participant**. The old `client/` app has been removed; `participant/` replaces it.

## Features

### Admin (`admin/`)

- **Dashboard** with activity, registration, and attempt summaries.
- **Registration forms** per contest: build the form, share a public link (`/register/:slug`) or a preview link, view who registered, add registrants manually, and choose which activities each registrant receives.
- **Sponsors and contests**: each contest belongs to a sponsor; both carry an uploaded image used by quizzes and forms.
- **Quizzes**: create/edit/view through a wizard with schedule, duration (overall or per question), passing percent, image, sponsor/contest, and one or more question banks. Behaviour settings include shuffled questions and options, forward-only navigation, question panel, compulsory answers, negative marking, attempt limits, question limits, and whether answers are shown to participants.
- **Assessments**: same wizard with multiple **rounds**, per-round settings, and round unlocking.
- **Question banks**: questions managed inside the quiz/assessment flow, with type filters, image questions, Excel import/export, and hard delete.
- **Exit behaviour** per quiz or round: leaving either keeps the timer running, or discards the attempt — and a discarded attempt can either count against the limit or be given back.
- **Registrations** per quiz and per assessment, with view/edit pages, manual registration, and attempt status.
- **Reports & Results**: one row per participant per quiz or round (best attempt), result detail with answer review, reattempt grants (continue or restart), disqualify/requalify, publish/unpublish results, import marks, and Excel report download.
- **Email**: connect Microsoft, Google, or Zoho mailboxes (OAuth) under **Settings → Email accounts**, maintain an organization-level HTML **template library** with variables, and send registration emails through a hardened mail queue.
- **Settings**: organization details, participant login image, users (super admin / admin, full or view-only access per activity kind), and a super-admin **Design System** page.
- Light/dark theme, responsive layout, view-only users blocked in both UI and API.

### Participant (`participant/`)

- Sign in with a **Unique ID**, or with **phone OTP** when enabled. One active session per participant, with an option to replace an existing session.
- Public **registration** from a contest form link.
- **Library** of assigned quizzes and assessments, activity detail with instructions, and per-round access for assessments.
- **Attempts** with server-tracked timers, autosave, resume after reload, forward-only or free navigation, and the exit behaviour the admin chose (timer keeps running, or the attempt is discarded).
- **Results** once an admin publishes them; answer visibility follows the activity settings.

### API (`api/`)

Modules: `auth`, `users`, `participants`, `participant-portal`, `contest-forms`, `registrations`, `sponsors`, `contests`, `activities`, `banks`, `attempts`, `results`, `quiz-reports`, `assessment-reports`, `mail`, `files`, `jobs`, `settings`, `dashboard`, `audit`.

- Every query is scoped to the caller's organization.
- Background jobs (BullMQ on Redis): participant and bank-question imports, registration mail, and SMS OTP (Twilio). In development, jobs run inline in the API process; production uses `QUEUE_INLINE=false` and the separate worker (`npm run start:worker`).
- Rate limiting per login token and per IP, file uploads to disk (`UPLOAD_DIR`), and signed download tokens.
- HTTP contract: [`api/openapi.yaml`](api/openapi.yaml).

## Requirements

- Node.js **22** or newer (`engines` in root and package manifests)
- npm 10 or newer
- Docker Desktop (for Postgres and Redis)

## Quick start

From the repo root (PowerShell):

```powershell
if (-not (Test-Path api\.env.dev)) { Copy-Item api\.env.dev.example api\.env.dev }
if (-not (Test-Path admin\.env.dev)) { Copy-Item admin\.env.dev.example admin\.env.dev }
if (-not (Test-Path participant\.env.dev)) { Copy-Item participant\.env.dev.example participant\.env.dev }

npm run cleaninstall   # npm ci in api, admin, participant
npm run db:up
npm run db:migrate
npm run db:seed
```

Confirm:

- `admin/.env.dev` has `VITE_USE_FIXTURES=false`
- `api/.env.dev` has `HOST=0.0.0.0` and `CORS_ORIGIN=http://localhost:5173,http://localhost:5174` (LAN origins are allowed automatically outside production)

Start all three apps in one terminal:

```powershell
npm run dev
```

Or start each app in its own terminal:

```powershell
npm run dev:api
npm run dev:admin
npm run dev:participant
```

Health checks:

```powershell
Invoke-RestMethod http://127.0.0.1:3002/health
Invoke-RestMethod http://127.0.0.1:3002/health/ready
```

Full local UAT notes: [`docs/handoff/LOCAL_PRODUCTION.md`](docs/handoff/LOCAL_PRODUCTION.md).

### Networking

Data plane (Docker): Postgres `127.0.0.1:5434`, Redis `127.0.0.1:6381` (host-only; not exposed to the LAN). `npm run db:up:tools` also starts RedisInsight on `127.0.0.1:5540` and CloudBeaver on `127.0.0.1:8977`.

Dev servers bind `0.0.0.0`. Vite proxies `/api` to the API on the host, so other devices on your network can use the Network URLs Vite prints. Allow Node/Vite through Windows Firewall if peers cannot connect.

## Seed logins

`npm run db:seed` wipes organization content and loads demo data. All admin accounts use the password `Password123!` and belong to both organizations.

| Role              | Credentials                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Super admin       | `superadmin@brainpulses.com`                                                                                    |
| Admin             | `admin@brainpulses.com`                                                                                         |
| View-only admin   | `viewer@brainpulses.com` (UI and API block writes)                                                              |
| Participant       | Unique ID `BP-24101` (through `BP-24112`) on http://localhost:5174/login                                        |
| Participant (OTP) | `+91` / `9876510000` when phone login is enabled; with `TWILIO_ENABLED=false` the OTP prints in the API console |

Organizations: **NextGenInnov8** (`nextgeninnov8`, holds the demo data) and **GreyCaps** (`greycaps`, empty). Demo data: 12 participants, sponsor **NextGenInnov8**, contest **Launch Cup**, quiz **QZ-26001 Launch Quiz** (20 minutes), and question bank **QB-26001** with 20 questions. Every participant is registered for the quiz.

Optional Postgres BI role (not the API user): see [`docs/ops/postgres-readonly-role.sql`](docs/ops/postgres-readonly-role.sql).

## Useful scripts (root)

| Script                                                              | Purpose                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------- |
| `npm run dev`                                                       | Run API, admin, and participant together                |
| `npm run dev:api` / `dev:admin` / `dev:participant`                 | Run one app in development                              |
| `npm run build` / `build:api` / `build:admin` / `build:participant` | Production builds                                       |
| `npm run start:api` / `start:worker`                                | Run the built API or the BullMQ worker                  |
| `npm run start:admin` / `start:participant`                         | Preview a built SPA                                     |
| `npm run db:up` / `db:up:tools` / `db:down`                         | Start or stop Docker data services                      |
| `npm run db:migrate` / `db:seed` / `db:reset`                       | Apply migrations, load demo data, or reset the DB       |
| `npm run test` / `lint` / `typecheck` / `format:check`              | Run that check across all three packages                |
| `npm run check`                                                     | Full gate: checks and tests for API, admin, participant |
| `npm run cleaninstall` / `install`                                  | `npm ci` or `npm install` in every package              |

Package-level scripts (`lint`, `typecheck`, `format`, `test`) live in each app's `package.json`. Tests live in each package's `test/` directory.

## Documentation

| Doc                                                                      | Use it for                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| [`docs/handoff/LOCAL_PRODUCTION.md`](docs/handoff/LOCAL_PRODUCTION.md)   | Boot order, ports, reset DB, known limits                    |
| [`docs/handoff/CUSTOMER_TEST.md`](docs/handoff/CUSTOMER_TEST.md)         | End-to-end manual test script                                |
| [`docs/design/DESIGN.md`](docs/design/DESIGN.md)                         | Admin UI design contract                                     |
| [`docs/COLOR_PALETTE.md`](docs/COLOR_PALETTE.md)                         | Brand and semantic colors                                    |
| [`docs/ENVIRONMENT_CONFIGURATION.md`](docs/ENVIRONMENT_CONFIGURATION.md) | Environment variables for each package                       |
| [`docs/QUEUE_SYSTEM.md`](docs/QUEUE_SYSTEM.md)                           | BullMQ jobs, worker, and inline mode                         |
| [`docs/ops/EMAIL_ACCOUNTS_OAUTH.md`](docs/ops/EMAIL_ACCOUNTS_OAUTH.md)   | Microsoft / Google / Zoho mailbox setup                      |
| [`docs/FILE_UPLOADS.md`](docs/FILE_UPLOADS.md)                           | Upload storage layout                                        |
| [`docs/architecture/`](docs/architecture/)                               | API structure, database structure, dependency map            |
| [`api/openapi.yaml`](api/openapi.yaml)                                   | HTTP API contract                                            |
| [`docs/README.md`](docs/README.md)                                       | Broader product and engineering doc index                    |
| [`DEPLOY.md`](DEPLOY.md)                                                 | VPS deploy quick reference (`setup.sh` / `update-deploy.sh`) |
| [`docs/ops/DEPLOY.md`](docs/ops/DEPLOY.md)                               | VPS production deploy (detailed)                             |
| [`docs/PM2_CONFIGURATION.md`](docs/PM2_CONFIGURATION.md)                 | PM2 processes for API and worker                             |

## Scope

The local stack is for development and UAT with synthetic seed data. Admin and participant talk to the live API when fixtures are off. For VPS hosting of API, worker, Admin, and Participant, see [`DEPLOY.md`](DEPLOY.md) (`sudo -E bash setup.sh`). Cloud IdP / MFA remain open gates.

## Design system (independent frontends)

The master logo is `assets/brainpulses.svg`. **Admin** and **Participant** each own their styles; neither app imports the other or a shared root package. The API is the source of truth for application data.

Admin loads its tokens from `admin/src/styles/tokens.css`. Participant's live styling comes from `participant/src/styles.css` and `participant/src/styles/*.css` (`portal.css`, `login.css`, `register.css`); its `tokens.css` and `DateTimePicker` are kept for parity but are not imported by the app today.

| Application | Design tokens                                                            | Component files                                 | Handoff & standalone preview                                         |
| ----------- | ------------------------------------------------------------------------ | ----------------------------------------------- | -------------------------------------------------------------------- |
| Admin       | [`admin/src/styles/tokens.css`](admin/src/styles/tokens.css)             | `admin/src/components/date-time-picker.*`       | [`admin/docs/design-system/`](admin/docs/design-system/)             |
| Participant | [`participant/src/styles/tokens.css`](participant/src/styles/tokens.css) | `participant/src/components/date-time-picker.*` | [`participant/docs/design-system/`](participant/docs/design-system/) |

Admin also has an interactive **Settings → Design System** page (`/settings/design-system`, super admin only). Regenerate a design-token JSON export with `npm run design:tokens:admin` or `npm run design:tokens:participant`. See [`docs/design/INDEPENDENT_APPS_MIGRATION.md`](docs/design/INDEPENDENT_APPS_MIGRATION.md) for background.

For standalone startup, run `npm ci && npm run dev` inside the chosen app directory. Keep `node_modules`, generated builds, and secrets out of source archives.
