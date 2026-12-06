# Technical Requirements Document (TRD)

**Status:** Admin, participant, and API are implemented for local development and VPS deploy (the legacy `client/` app has been removed). Hosting and some operational choices remain proposals. Critical request flows are in [../architecture/DEPENDENCY_MAP.md](../architecture/DEPENDENCY_MAP.md).

## 1. Current stack
| Area | Current |
|---|---|
| Apps | `admin/` (port 5173), `participant/` (port 5174), `api/` (port 3002) |
| UI/language | React 19, TypeScript 6 |
| Build | Vite 8 |
| CSS | Tailwind CSS v4, CSS variables |
| Components | Admin: shadcn/ui local components, Radix UI. Participant: app-local components and CSS |
| Icons | `lucide-react` |
| Routing / data fetching | `react-router`, TanStack Query |
| Charts/toasts | Recharts / Sonner |
| Utilities | class-variance-authority, `cn` |
| API | Express 5, Prisma, PostgreSQL 18, Redis 8, BullMQ worker, Zod validation |
| Quality | ESLint, Prettier, TypeScript; Vitest (admin, participant), `node:test` (API) |
| Runtime | Node.js >= 22; PM2 + nginx on the VPS |
| Data | Live API. Admin fixtures in `admin/src/services/fixtures.ts` only when `VITE_USE_FIXTURES=true` in DEV |

## 2. Current architecture
```text
Browser → admin / participant React app → Router → pages
                                            └─ services → /api (Vite proxy in dev)
                                                     │
                                  api/ (Express) ── auth, tenant scope, validation, audit
                                       ├─ Prisma → PostgreSQL
                                       ├─ Redis (sessions, OTP, cache)
                                       └─ BullMQ → worker (imports, exports, mail, SMS)
```

`api/` is the server-side auth, tenant, and assessment boundary. Module inventory: [../architecture/API_STRUCTURE.md](../architecture/API_STRUCTURE.md). Data model: [../architecture/DB_STRUCTURE.md](../architecture/DB_STRUCTURE.md).

## 3. Open decisions
Cloud identity provider / MFA, object storage (uploads are on local disk today), monitoring, and backup/restore drills.

## 4. Principles
Keep route components focused; use shared shadcn/domain components; centralize API access in typed services; keep business rules out of presentation; validate at boundaries; use one navigation/permission configuration; avoid duplicate libraries; refactor incrementally; keep fixture mode explicit.

## 5. Suggested growth structure
```text
admin/src/
  components/ui/       # shadcn primitives
  components/layout/   # shell, sidebar, topbar
  components/shared/
  features/             # domain modules when useful
  routes/
  services/api/
  services/fixtures/
  contexts/ hooks/ lib/ types/
```
This is guidance, not a mandatory migration.

## 6. Configuration/data rules
Never commit `.env` or secrets. Vite-exposed variables are public. Separate local/test/staging/production. Add typed request/response contracts and consistent errors when APIs arrive. Never trust client role, tenant ID, score, timing or attempt state. Version all schema changes.

## 7. Non-functional requirements
Accessibility target WCAG 2.2 AA; responsive from 360 px to wide desktop; server-enforced security; recoverable errors; performance baselines measured on realistic data; privacy-safe observability; availability/RPO/RTO defined by business/operations.

## 8. Validation commands
Per package: `npm run check:api`, `npm run check:admin`, `npm run check:participant`, plus `test:*` for each. All at once: `npm run check`. Report only commands actually run.
