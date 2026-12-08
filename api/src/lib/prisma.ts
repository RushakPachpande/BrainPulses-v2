import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '#prisma';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool } from 'pg';
import { env } from '../config/env.js';
import { withTenantOrganization } from './tenant-scope.js';

export type TenantContext = {
  organizationId: string;
  /** Cross-organization work, such as copying an audit admin into every org they audit. */
  unbound?: boolean;
};

function activeTenant() {
  const ctx = tenantStore.getStore();
  if (!ctx || ctx.unbound) return undefined;
  return ctx;
}

/** Runs queries without the request organization filter. The callback stays async so the store follows Prisma awaits. */
export function withoutTenant<T>(fn: () => Promise<T>): Promise<T> {
  return tenantStore.run({ organizationId: '', unbound: true }, async () => fn());
}

export const tenantStore = new AsyncLocalStorage<TenantContext>();

const TENANT_MODELS = new Set([
  'participant',
  'questionBank',
  'passage',
  'question',
  'questionVersion',
  'activity',
  'activityBank',
  'registration',
  'attempt',
  'attemptResponse',
  'result',
  'resultRevision',
  'setting',
  'notification',
  'auditEvent',
  'fileObject',
  'membership',
  'contestRegistrationForm',
  'contestFormQuiz',
  'contestFormSubmission',
  'emailAccount',
  'emailOAuthState',
  'contestEmailLog',
]);

/** Operations whose where clause accepts non-unique filters. */
const FILTER_OPS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'updateMany',
  'deleteMany',
]);

function ensureOrgInWhere(model: string, args: { where?: Record<string, unknown> }) {
  const ctx = activeTenant();
  if (!ctx) return;
  if (!TENANT_MODELS.has(model)) return;

  const where = { ...(args.where ?? {}) };
  if (!('organizationId' in where)) {
    where.organizationId = ctx.organizationId;
  } else if (where.organizationId !== ctx.organizationId) {
    throw new Error(`Tenant scope mismatch: ${model} query org does not match request context`);
  }
  args.where = where;
}

function injectOrgOnCreate(
  model: string,
  args: { data?: Record<string, unknown> | Record<string, unknown>[] },
) {
  const ctx = activeTenant();
  if (!ctx) return;
  if (!TENANT_MODELS.has(model)) return;
  if (!args.data) return;

  const organizationId = ctx.organizationId;
  if (Array.isArray(args.data)) {
    args.data = args.data.map((row) => withTenantOrganization(model, row, organizationId));
  } else {
    args.data = withTenantOrganization(model, args.data, organizationId);
  }
}

/** Flatten Prisma compound unique selectors (e.g. organizationId_activityId_participantId) for findFirst. */
function flattenCompoundUniqueWhere(where: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(where)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      key.includes('_') &&
      !('equals' in (value as object)) &&
      !('in' in (value as object))
    ) {
      Object.assign(out, value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function assertResultOrg(model: string, result: unknown) {
  const ctx = activeTenant();
  if (!ctx || !TENANT_MODELS.has(model) || result == null) return result;
  if (typeof result === 'object' && 'organizationId' in result) {
    const orgId = (result as { organizationId: string }).organizationId;
    if (orgId !== ctx.organizationId) {
      return null;
    }
  }
  return result;
}

/** Query budget just under the HTTP timeout so a slow statement returns its connection. */
export function sessionTimeoutMs(requestTimeoutMs: number): number {
  return Math.max(1_000, requestTimeoutMs - 2_000);
}

/** Apply session limits on the connection string so they are set before the first query. */
export function databaseUrlWithTimeouts(connectionString: string, timeoutMs: number): string {
  const url = new URL(connectionString);
  const extra = `-c statement_timeout=${timeoutMs} -c idle_in_transaction_session_timeout=${timeoutMs}`;
  const existing = url.searchParams.get('options');
  url.searchParams.set('options', existing ? `${existing} ${extra}` : extra);
  return url.toString();
}

/** Idle client errors must not become an uncaught 'error' event. */
export function onPoolError(err: Error): void {
  console.error('[db] idle client error', err.message);
}

const pool = new Pool({
  connectionString: databaseUrlWithTimeouts(
    env.DATABASE_URL,
    sessionTimeoutMs(env.REQUEST_TIMEOUT_MS),
  ),
  max: env.DATABASE_POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', onPoolError);

export function getPoolStats(): { total: number; idle: number; waiting: number } {
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  };
}

const adapter = new PrismaPg(pool);

const basePrisma = new PrismaClient({
  adapter,
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export const prisma = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const modelName = model.charAt(0).toLowerCase() + model.slice(1);
        const ctx = activeTenant();

        if (FILTER_OPS.has(operation)) {
          ensureOrgInWhere(modelName, args as { where?: Record<string, unknown> });
        }

        if (operation === 'create' || operation === 'createMany') {
          injectOrgOnCreate(modelName, args as { data?: Record<string, unknown> });
        }

        if (operation === 'upsert') {
          const upsertArgs = args as { create?: Record<string, unknown> };
          if (upsertArgs.create) {
            injectOrgOnCreate(modelName, { data: upsertArgs.create });
          }
        }

        if (
          ctx &&
          TENANT_MODELS.has(modelName) &&
          (operation === 'update' || operation === 'delete')
        ) {
          const where = (args as { where: Record<string, unknown> }).where;
          const flattened = flattenCompoundUniqueWhere(where);
          if (!('organizationId' in flattened)) {
            const existing = await (
              basePrisma as unknown as Record<
                string,
                { findFirst: (a: unknown) => Promise<{ organizationId: string } | null> }
              >
            )[modelName]!.findFirst({
              where: { ...flattened, organizationId: ctx.organizationId },
              select: { organizationId: true },
            });
            if (!existing) {
              const err = new Error('Record to update/delete not found in tenant scope');
              (err as { code?: string }).code = 'P2025';
              throw err;
            }
          } else if (flattened.organizationId !== ctx.organizationId) {
            throw new Error(`Tenant scope mismatch on ${modelName} ${operation}`);
          }
        }

        const result = await query(args);

        if (
          operation === 'findUnique' ||
          operation === 'findUniqueOrThrow' ||
          operation === 'findFirst' ||
          operation === 'findFirstOrThrow'
        ) {
          return assertResultOrg(modelName, result);
        }

        return result;
      },
    },
  },
});

export type Prisma = typeof prisma;

export async function withTenant<T>(organizationId: string, fn: () => Promise<T>): Promise<T> {
  return tenantStore.run({ organizationId }, fn);
}

let prismaDisconnected = false;

export async function disconnectPrisma(): Promise<void> {
  if (prismaDisconnected) return;
  prismaDisconnected = true;
  await basePrisma.$disconnect();
  await pool.end();
}
