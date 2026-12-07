import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormField } from '../src/modules/contest-forms/rules.js';
import {
  activityNameLists,
  applyImagePlaceholders,
  fillPlaceholders,
  formContactValues,
} from '../src/modules/mail/placeholders.js';

const FILE = '11111111-1111-4111-8111-111111111111';

function field(key: string): FormField {
  return {
    id: `id-${key}`,
    key,
    locked: false,
    label: key,
    type: 'text',
    required: false,
  };
}

describe('email placeholders', () => {
  it('keeps contact tokens empty when the form does not ask for them', () => {
    const values = formContactValues([field('city')], { 'id-city': 'Pune' });
    assert.equal(values.city, 'Pune');
    assert.equal(values.email, '');
    assert.equal(values.mobile, '');
    assert.equal(values.first_name, '');
    assert.equal(values.name, '');
  });

  it('reads contact tokens from the form answer, not a later overwrite', () => {
    const values = formContactValues([field('first_name'), field('email')], {
      'id-first_name': 'Asha',
      'id-email': 'asha@example.com',
    });
    assert.equal(values.first_name, 'Asha');
    assert.equal(values.email, 'asha@example.com');
    assert.equal(values.name, 'Asha');
  });

  it('turns image tokens into file images and does not escape them', () => {
    const html = fillPlaceholders(
      applyImagePlaceholders('<p>{{sponsor_image}}</p>', {
        sponsor_image: [{ fileId: FILE, alt: 'Logo' }],
      }),
      { sponsor_image: '<b>nope</b>' },
      true,
    );
    assert.equal(html.includes(`data-file-id="${FILE}"`), true);
    assert.equal(html.includes('&lt;img'), false);
    assert.equal(html.includes('<b>'), false);
    assert.equal(
      applyImagePlaceholders('{{sponsor_image}}', {
        sponsor_image: [{ fileId: 'not-a-file', alt: 'Logo' }],
      }),
      '',
    );
  });

  it('splits names by the activities assigned for this submission', () => {
    const names = activityNameLists([
      { name: 'English', kind: 'quiz' },
      { name: 'Science', kind: 'assessment' },
    ]);
    assert.equal(names.quiz_names, 'English');
    assert.equal(names.assessment_names, 'Science');
  });
});
