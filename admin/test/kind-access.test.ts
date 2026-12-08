import { describe, expect, it } from 'vitest';
import type { AuthMembership } from '@/contexts/auth-context';
import { canEditForm, canViewKind } from '@/lib/access';

const assessmentOnly: AuthMembership = {
  id: 'm1',
  role: 'admin',
  assessmentAccess: 'edit',
  quizAccess: 'none',
};

const quizView: AuthMembership = {
  id: 'm2',
  role: 'admin',
  assessmentAccess: 'edit',
  quizAccess: 'view',
};

const bothFull: AuthMembership = {
  id: 'm3',
  role: 'admin',
  assessmentAccess: 'full',
  quizAccess: 'full',
};

describe('kind access', () => {
  it('treats none as not viewable', () => {
    expect(canViewKind(assessmentOnly, 'quiz')).toBe(false);
    expect(canViewKind(assessmentOnly, 'assessment')).toBe(true);
    expect(canViewKind(quizView, 'quiz')).toBe(true);
  });

  it('locks a form that includes a kind the user cannot edit', () => {
    expect(canEditForm(assessmentOnly, { quizCount: 1, assessmentCount: 0 })).toBe(false);
    expect(canEditForm(assessmentOnly, { quizCount: 1, assessmentCount: 2 })).toBe(false);
    expect(canEditForm(quizView, { quizCount: 1, assessmentCount: 0 })).toBe(false);
  });

  it('allows an assessment-only form when assessment access is edit', () => {
    expect(canEditForm(assessmentOnly, { quizCount: 0, assessmentCount: 1 })).toBe(true);
    expect(canEditForm(assessmentOnly, { quizCount: 0, assessmentCount: 0 })).toBe(true);
  });

  it('allows a mixed form when both kinds are full', () => {
    expect(canEditForm(bothFull, { quizCount: 1, assessmentCount: 1 })).toBe(true);
  });
});
