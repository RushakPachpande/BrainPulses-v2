import { describe, expect, it } from 'vitest';
import type { FormField } from '@/lib/contest-form';
import { activityKindsForForm, variableGroupsForFields } from '@/lib/email-variables';

function field(key: string, type: FormField['type'] = 'text'): FormField {
  return {
    id: `id-${key}`,
    key,
    locked: false,
    label: key === 'email' ? 'Email address' : key,
    type,
    required: false,
  };
}

function keys(groups: { id: string; items: { key: string }[] }[]) {
  return groups.flatMap((group) => group.items.map((item) => `${group.id}:${item.key}`));
}

describe('email variable groups', () => {
  it('offers no contact tokens when no form is selected', () => {
    const listed = keys(variableGroupsForFields([]));
    expect(listed).toContain('global:login_link');
    expect(listed).toContain('global:contest_name');
    expect(listed).toContain('global:sponsor_name');
    expect(listed).toContain('global:quiz_names');
    expect(listed).toContain('global:assessment_names');
    expect(listed).toContain('registration:registration_id');
    expect(listed.some((item) => item.endsWith(':email'))).toBe(false);
    expect(listed.some((item) => item.endsWith(':first_name'))).toBe(false);
    expect(listed.some((item) => item.endsWith(':name'))).toBe(false);
  });

  it('lists a form email once, under this form', () => {
    const listed = keys(variableGroupsForFields([field('email', 'email'), field('city')]));
    expect(listed.filter((item) => item.endsWith(':email'))).toEqual(['form:email']);
    expect(listed).toContain('form:city');
    expect(listed).not.toContain('global:email');
  });

  it('shows only the activity kind this form can assign', () => {
    const kinds = activityKindsForForm({
      assignmentMode: 'all',
      quizzes: [{ id: 'a1', kind: 'assessment' }],
      rules: [],
      fallbackActivityIds: [],
    });
    const listed = keys(variableGroupsForFields([], kinds));
    expect(listed).toContain('global:assessment_names');
    expect(listed).toContain('global:assessment_image');
    expect(listed.some((item) => item.includes('quiz_'))).toBe(false);
  });
});
