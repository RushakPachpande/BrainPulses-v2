import { Prisma } from '#prisma';
import type { z } from 'zod';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { buildPage, listEnvelope, prismaCursorArgs } from '../../lib/pagination.js';
import { hashPassword } from '../../lib/password.js';
import { bumpPasswordEpoch } from '../../lib/password-epoch.js';
import { prisma, withoutTenant } from '../../lib/prisma.js';
import { recordStaffAudit } from '../../lib/staff-audit.js';
import { revokeAllRefreshForUser } from '../../lib/refresh-tokens.js';
import type { resetPasswordSchema } from '../users/schema.js';
import type {
  auditAdminListQuerySchema,
  createAuditAdminSchema,
  updateAuditAdminSchema,
} from './schema.js';

function mapMembership(m: {
  id: string;
  role: string;
  assessmentAccess: string;
  quizAccess: string;
  isActive: boolean;
  user: { id: string; name: string; email: string; lastLoginAt: Date | null; isActive: boolean };
}) {
  return {
    id: m.id,
    userId: m.user.id,
    name: m.user.name,
    email: m.user.email,
    role: 'Audit Admin',
    roleKey: m.role,
    assessmentAccess: m.assessmentAccess,
    quizAccess: m.quizAccess,
    status: m.isActive && m.user.isActive ? 'Active' : 'Inactive',
    isActive: m.isActive && m.user.isActive,
    lastLoginAt: m.user.lastLoginAt,
  };
}

async function actorOrganizationIds(actorUserId: string) {
  const rows = await withoutTenant(() =>
    prisma.membership.findMany({
      where: { userId: actorUserId, role: 'audit_admin', isActive: true },
      select: { organizationId: true },
    }),
  );
  return [...new Set(rows.map((row) => row.organizationId))];
}

export async function listAuditAdmins(
  organizationId: string,
  query: z.infer<typeof auditAdminListQuerySchema>,
) {
  const and: Prisma.MembershipWhereInput[] = [{ role: 'audit_admin' }];
  if (query.status === 'active') {
    and.push({ isActive: true, user: { isActive: true } });
  } else if (query.status === 'inactive') {
    and.push({ OR: [{ isActive: false }, { user: { isActive: false } }] });
  }
  if (query.q) {
    and.push({
      user: {
        OR: [
          { name: { contains: query.q, mode: 'insensitive' } },
          { email: { contains: query.q, mode: 'insensitive' } },
        ],
      },
    });
  }
  const where: Prisma.MembershipWhereInput = { organizationId, AND: and };
  const [total, rows] = await Promise.all([
    prisma.membership.count({ where }),
    prisma.membership.findMany({
      where,
      include: { user: true },
      ...prismaCursorArgs(query),
    }),
  ]);
  const { items, page } = buildPage(rows, query.limit, total);
  return listEnvelope(items.map(mapMembership), page);
}

export async function createAuditAdmin(
  organizationId: string,
  actorUserId: string,
  input: z.infer<typeof createAuditAdminSchema>,
) {
  const email = input.email.toLowerCase();
  const orgIds = await actorOrganizationIds(actorUserId);
  if (!orgIds.includes(organizationId)) {
    throw forbidden('You do not have permission to perform this action.');
  }

  let user = await prisma.user.findUnique({
    where: { email },
    include: { memberships: { select: { role: true } } },
  });
  if (user?.memberships.some((membership) => membership.role !== 'audit_admin')) {
    throw conflict('That email belongs to a staff account.');
  }

  const passwordHash = await hashPassword(input.password);
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        name: input.name,
        passwordHash,
        isActive: true,
      },
      include: { memberships: { select: { role: true } } },
    });
  } else {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { name: input.name, passwordHash, isActive: true, mustChangePassword: false },
      include: { memberships: { select: { role: true } } },
    });
    await bumpPasswordEpoch(user.id);
    await revokeAllRefreshForUser(user.id);
  }

  let current: Awaited<
    ReturnType<typeof prisma.membership.findFirst<{ include: { user: true } }>>
  > = null;
  for (const orgId of orgIds) {
    const membership = await withoutTenant(() =>
      prisma.membership.upsert({
        where: { organizationId_userId: { organizationId: orgId, userId: user.id } },
        update: {
          role: 'audit_admin',
          assessmentAccess: 'none',
          quizAccess: 'none',
          isActive: input.isActive,
        },
        create: {
          organizationId: orgId,
          userId: user.id,
          role: 'audit_admin',
          assessmentAccess: 'none',
          quizAccess: 'none',
          isActive: input.isActive,
        },
        include: { user: true },
      }),
    );
    if (orgId === organizationId) current = membership;
    await withoutTenant(() =>
      recordStaffAudit({
        organizationId: orgId,
        actorUserId,
        action: 'audit_admin.create',
        targetType: 'membership',
        targetId: membership.id,
        summary: `Created audit admin ${email}.`,
      }),
    );
  }

  if (!current) throw notFound('User membership not found.');
  return mapMembership(current);
}

export async function updateAuditAdmin(
  organizationId: string,
  actorUserId: string,
  membershipId: string,
  input: z.infer<typeof updateAuditAdminSchema>,
) {
  const existing = await prisma.membership.findFirst({
    where: { organizationId, id: membershipId, role: 'audit_admin' },
    include: { user: true },
  });
  if (!existing) throw notFound('User membership not found.');

  const nextEmail = input.email !== undefined ? input.email.trim().toLowerCase() : undefined;
  if (nextEmail && nextEmail !== existing.user.email) {
    const taken = await prisma.user.findFirst({
      where: { email: nextEmail, NOT: { id: existing.userId } },
      select: { id: true },
    });
    if (taken) throw conflict('Another account already uses that email.');
  }

  if (input.name !== undefined || nextEmail !== undefined) {
    await prisma.user.update({
      where: { id: existing.userId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(nextEmail !== undefined ? { email: nextEmail } : {}),
      },
    });
  }

  if (input.isActive !== undefined) {
    await withoutTenant(() =>
      prisma.membership.updateMany({
        where: { userId: existing.userId, role: 'audit_admin' },
        data: { isActive: input.isActive },
      }),
    );
  }

  const membership = await prisma.membership.findFirstOrThrow({
    where: { id: membershipId },
    include: { user: true },
  });

  await recordStaffAudit({
    organizationId,
    actorUserId,
    action: 'audit_admin.update',
    targetType: 'membership',
    targetId: membershipId,
    summary: `Updated audit admin ${membership.user.email}.`,
    changes: {
      ...(input.name !== undefined
        ? { name: { before: existing.user.name, after: membership.user.name } }
        : {}),
      ...(nextEmail !== undefined
        ? { email: { before: existing.user.email, after: membership.user.email } }
        : {}),
      ...(input.isActive !== undefined
        ? { isActive: { before: existing.isActive, after: membership.isActive } }
        : {}),
    },
  });

  return mapMembership(membership);
}

export async function resetAuditAdminPassword(
  organizationId: string,
  actorUserId: string,
  membershipId: string,
  input: z.infer<typeof resetPasswordSchema>,
) {
  const existing = await prisma.membership.findFirst({
    where: { organizationId, id: membershipId, role: 'audit_admin' },
    include: { user: true },
  });
  if (!existing) throw notFound('User membership not found.');
  if (input.password !== input.confirmPassword) {
    throw badRequest('Passwords do not match.', { confirmPassword: 'Passwords do not match.' });
  }

  const mustChangePassword = input.mustChangePassword ?? true;
  await prisma.user.update({
    where: { id: existing.userId },
    data: { passwordHash: await hashPassword(input.password), mustChangePassword },
  });
  await bumpPasswordEpoch(existing.userId);
  await revokeAllRefreshForUser(existing.userId);

  await recordStaffAudit({
    organizationId,
    actorUserId,
    action: 'audit_admin.password_reset',
    targetType: 'user',
    targetId: existing.userId,
    summary: `Reset the password for ${existing.user.email}.`,
  });

  return { ok: true as const, self: existing.userId === actorUserId };
}

export async function deleteAuditAdmin(
  organizationId: string,
  actorUserId: string,
  membershipId: string,
) {
  const existing = await prisma.membership.findFirst({
    where: { organizationId, id: membershipId, role: 'audit_admin' },
    include: { user: { include: { memberships: true } } },
  });
  if (!existing) throw notFound('User membership not found.');
  if (existing.userId === actorUserId) {
    throw forbidden('You cannot delete your own account.');
  }
  if (existing.user.memberships.some((membership) => membership.role !== 'audit_admin')) {
    throw forbidden('You do not have permission to perform this action.');
  }

  for (const membership of existing.user.memberships) {
    if (!membership.isActive) continue;
    const others = await withoutTenant(() =>
      prisma.membership.count({
        where: {
          organizationId: membership.organizationId,
          role: 'audit_admin',
          isActive: true,
          user: { isActive: true },
          NOT: { userId: existing.userId },
        },
      }),
    );
    if (others === 0) {
      throw forbidden('Cannot delete the last active audit admin in this organization.');
    }
  }

  const email = existing.user.email;
  const userId = existing.userId;
  await prisma.$transaction(async (tx) => {
    await tx.reattemptGrant.deleteMany({ where: { grantedByUserId: userId } });
    await tx.user.delete({ where: { id: userId } });
  });

  await recordStaffAudit({
    organizationId,
    actorUserId,
    action: 'audit_admin.delete',
    targetType: 'user',
    targetId: userId,
    summary: `Deleted audit admin ${email}.`,
  });

  return { deleted: true as const, email };
}
