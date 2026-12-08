import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { prisma } from '../src/lib/prisma.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { getTestApp, request } from './helpers.js';

const run = Date.now().toString(36);
const created: {
  userId?: string;
  formIds: string[];
  activityIds: string[];
  contestId?: string;
  sponsorId?: string;
} = {
  formIds: [],
  activityIds: [],
};

describe('contest form kind access', () => {
  after(async () => {
    if (created.formIds.length) {
      await prisma.contestRegistrationForm.deleteMany({ where: { id: { in: created.formIds } } });
    }
    if (created.activityIds.length) {
      await prisma.activity.deleteMany({ where: { id: { in: created.activityIds } } });
    }
    if (created.contestId) await prisma.contest.delete({ where: { id: created.contestId } });
    if (created.sponsorId) await prisma.sponsor.delete({ where: { id: created.sponsorId } });
    if (created.userId) await prisma.user.delete({ where: { id: created.userId } });
  });

  it('rejects an update when the form includes a kind the actor cannot edit', async () => {
    const app = await getTestApp();
    const org = await prisma.organization.findUniqueOrThrow({ where: { slug: 'nextgeninnov8' } });
    const superAdmin = await prisma.user.findUniqueOrThrow({
      where: { email: 'superadmin@brainpulses.com' },
    });
    const superMembership = await prisma.membership.findFirstOrThrow({
      where: { userId: superAdmin.id, organizationId: org.id },
    });
    const superHeaders = {
      authorization: `Bearer ${signAccessToken({
        sub: superAdmin.id,
        organizationId: org.id,
        membershipId: superMembership.id,
        role: superMembership.role,
        assessmentAccess: superMembership.assessmentAccess,
        quizAccess: superMembership.quizAccess,
      })}`,
    };

    const email = `kind-${run}@brainpulses.com`;
    const invited = await request(app, 'POST', '/api/users/invite', {
      headers: superHeaders,
      body: {
        name: 'Assessment Only',
        email,
        password: 'Password123!',
        role: 'admin',
        assessmentAccess: 'edit',
        quizAccess: 'none',
      },
    });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { memberships: true },
    });
    created.userId = user.id;
    const membership = user.memberships.find((row) => row.organizationId === org.id);
    assert.ok(membership);
    const limitedHeaders = {
      authorization: `Bearer ${signAccessToken({
        sub: user.id,
        organizationId: org.id,
        membershipId: membership.id,
        role: membership.role,
        assessmentAccess: membership.assessmentAccess,
        quizAccess: membership.quizAccess,
      })}`,
    };

    const image = await prisma.fileObject.findFirstOrThrow({
      where: { organizationId: org.id, mimeType: { startsWith: 'image/' } },
    });
    const sponsor = await prisma.sponsor.create({
      data: { organizationId: org.id, name: `Kind sponsor ${run}`, imageFileId: image.id },
    });
    created.sponsorId = sponsor.id;
    const contest = await prisma.contest.create({
      data: {
        organizationId: org.id,
        sponsorId: sponsor.id,
        name: `Kind contest ${run}`,
        imageFileId: image.id,
      },
    });
    created.contestId = contest.id;
    const quiz = await prisma.activity.create({
      data: {
        organizationId: org.id,
        kind: 'quiz',
        code: `KQ-${run}`,
        name: `Kind quiz ${run}`,
        status: 'active',
        sponsorId: sponsor.id,
        contestId: contest.id,
      },
    });
    created.activityIds.push(quiz.id);

    const createdForm = await request(app, 'POST', '/api/contest-forms', {
      headers: superHeaders,
      body: {
        mode: 'save',
        sponsorId: sponsor.id,
        contestId: contest.id,
        opensAt: new Date(Date.now() - 3_600_000).toISOString(),
        closesAt: new Date(Date.now() + 86_400_000).toISOString(),
        assignmentMode: 'all',
        quizIds: [quiz.id],
      },
    });
    assert.equal(createdForm.status, 201, JSON.stringify(createdForm.body));
    const formId = (createdForm.body as { data: { id: string } }).data.id;
    created.formIds.push(formId);

    const blocked = await request(app, 'PATCH', `/api/contest-forms/${formId}`, {
      headers: limitedHeaders,
      body: {
        mode: 'save',
        sponsorId: sponsor.id,
        contestId: contest.id,
        opensAt: new Date(Date.now() - 3_600_000).toISOString(),
        closesAt: new Date(Date.now() + 86_400_000).toISOString(),
        assignmentMode: 'all',
        quizIds: [quiz.id],
        welcomeMessage: 'Should not save',
      },
    });
    assert.equal(blocked.status, 403);
  });
});
