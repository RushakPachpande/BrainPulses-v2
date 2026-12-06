# Local production-like stack — BrainPulses v2.0

Run Admin, Participant, and API against Docker Postgres/Redis with the seeded organizations. This is the supported way to test end-to-end before cloud hosting.

## Ports

| Service            | Loopback              | LAN (same Wi‑Fi / Ethernet) |
| ------------------ | --------------------- | --------------------------- |
| Admin (Vite)       | http://localhost:5173 | `http://<lan-ip>:5173`      |
| Participant (Vite) | http://localhost:5174 | `http://<lan-ip>:5174`      |
| API                | http://127.0.0.1:3002 | `http://<lan-ip>:3002`      |
| Postgres           | 127.0.0.1:5434        | not published for peers     |
| Redis              | 127.0.0.1:6381        | not published for peers     |

Optional tools (`npm run db:up:tools`): RedisInsight on `127.0.0.1:5540`, CloudBeaver on `127.0.0.1:8977`.

Admin, participant, and API listen on `0.0.0.0` in development. Prefer the Vite Network URLs for peers; `/api` is proxied to the API on the host. Outside production, the API also accepts CORS from RFC1918 origins (in addition to `CORS_ORIGIN`). If peers cannot connect, allow inbound TCP 5173 / 5174 / 3002 in Windows Firewall.

## One-time setup

Requirements: Node.js **22+**, Docker Desktop, npm 10+.

```powershell
# From repo root
if (-not (Test-Path api\.env.dev)) { Copy-Item api\.env.dev.example api\.env.dev }
if (-not (Test-Path admin\.env.dev)) { Copy-Item admin\.env.dev.example admin\.env.dev }
if (-not (Test-Path participant\.env.dev)) { Copy-Item participant\.env.dev.example participant\.env.dev }

npm run cleaninstall   # npm ci in api, admin, participant
npm run db:up
npm run db:migrate
npm run db:seed
```

Confirm `admin/.env.dev` has `VITE_USE_FIXTURES=false` and `api/.env.dev` includes:

```text
HOST=0.0.0.0
CORS_ORIGIN=http://localhost:5173,http://localhost:5174
```

## Start

All three in one terminal: `npm run dev`. Or one per terminal:

```powershell
npm run dev:api
npm run dev:admin
npm run dev:participant
```

`npm run dev:api` starts only the HTTP API. Imports, exports, registration mail, and OTP run in-process in development (no local worker). Production uses the separate PM2 worker.

Health checks:

```powershell
Invoke-RestMethod http://127.0.0.1:3002/health
Invoke-RestMethod http://127.0.0.1:3002/health/ready
```

## Seed credentials

Admin (Admin UI at http://localhost:5173):

| Role            | Email                         | Password       |
| --------------- | ----------------------------- | -------------- |
| Super admin     | `superadmin@brainpulses.com`  | `Password123!` |
| Admin           | `admin@brainpulses.com`       | `Password123!` |
| View-only admin | `viewer@brainpulses.com`      | `Password123!` |

Staff accounts belong to both **NextGenInnov8** (`nextgeninnov8`) and **GreyCaps** (`greycaps`).

Participants (Participant app at http://localhost:5174 — Unique ID, or Phone OTP when phone login is enabled). All twelve participants belong to NextGenInnov8:

| Name        | Unique ID  | Phone (E.164)   | National number      |
| ----------- | ---------- | --------------- | -------------------- |
| Priya Patel | `BP-24101` | `+919876510000` | `+91` / `9876510000` |
| Rohan Mehta | `BP-24102` | `+919876510001` | `+91` / `9876510001` |
| Sana Khan   | `BP-24103` | `+919876510002` | `+91` / `9876510002` |

Plus nine more participants (`BP-24104` … `BP-24112`) in cohorts Alpha, Beta, and Gamma. Development OTPs are printed in the API console as `[otp] …` when Twilio is disabled.

Seeded content:

- Question bank `QB-26001` — Foundation Question Bank (20 single-choice questions)
- Sponsor NextGenInnov8 and contest Launch Cup
- Quiz `QZ-26001` — Launch Quiz (active; every NextGenInnov8 participant is assigned)

GreyCaps has the same three staff memberships and no participants, bank, or quiz.

## Production-like preview (built assets)

```powershell
npm run build:api
npm run start:api

npm run build:admin
npm run start:admin

npm run build:participant
npm run start:participant
```

Production builds read `.env.prod` (then `.env`). For a local preview, set `VITE_API_URL=http://localhost:3002` in `admin/.env.prod` and `participant/.env.prod` (copy from the `.env.prod.example` templates). Dev mode uses the Vite proxy instead. See [`../ENVIRONMENT_CONFIGURATION.md`](../ENVIRONMENT_CONFIGURATION.md).

To test the BullMQ worker locally, set `QUEUE_INLINE=false` in `api/.env.dev`, build the API, and run `npm run start:worker` alongside it.

## View-only admin vs Postgres readonly

- **App membership** `viewer@brainpulses.com` has `assessmentAccess` / `quizAccess` = `view`. The admin UI hides create/edit/invite/settings save actions; the API returns **403** on mutations. Do not use this account to test write flows.
- **Postgres** app owner remains `brainpulses` (API `DATABASE_URL`). Optional BI role `brainpulses_readonly` is SELECT-only on schema `public` — see [`docs/ops/postgres-readonly-role.sql`](../ops/postgres-readonly-role.sql).

```powershell
# Apply once (idempotent) after db:up
Get-Content docs/ops/postgres-readonly-role.sql | docker exec -i brainpulses-postgres psql -U brainpulses -d brainpulses

# Validate (SELECT ok; INSERT / CREATE fail)
docker exec brainpulses-postgres psql -U brainpulses_readonly -d brainpulses -c "SELECT COUNT(*) FROM participants;"
```

Local reporting URL (never for the API): `postgresql://brainpulses_readonly:brainpulses_ro@127.0.0.1:5434/brainpulses`

## Reset data

```powershell
npm run db:down
docker volume rm brainpulses-postgres-data
npm run db:up
npm run db:migrate
npm run db:seed
Get-Content docs/ops/postgres-readonly-role.sql | docker exec -i brainpulses-postgres psql -U brainpulses -d brainpulses
```

## Verify gates

```powershell
npm run check   # API, admin, and participant checks plus tests
```

Or per package: `npm run check:api`, `npm run check:admin`, `npm run test:admin`, `npm run check:participant`, `npm run test:participant`.

## Known limitations (not cloud production)

Still open for a public launch:

- No cloud IdP / MFA / self-service password reset (admins can reset another user's password)
- Participant JWT is access-token only (sessionStorage); no refresh-cookie rotation for participants
- Registration email needs a connected Microsoft / Google / Zoho mailbox; in development `EMAIL_TRANSPORT` defaults to `log` (subject logged, nothing sent). See [`../ops/EMAIL_ACCOUNTS_OAUTH.md`](../ops/EMAIL_ACCOUNTS_OAUTH.md)
- CSP, monitoring, and backup drill are not configured in the local stack; VPS hosting is covered by [`../ops/DEPLOY.md`](../ops/DEPLOY.md)

This stack is suitable for stakeholder UAT on a trusted machine with synthetic seed data.
