import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decryptSecret, encryptSecret } from '../src/lib/secret-box.js';
import { sanitizeEmailHtml, emailImageFileIds } from '../src/modules/mail/html.js';
import { htmlWithCid } from '../src/modules/mail/send.js';
import { chooseTemplate } from '../src/modules/mail/deliver.js';
import {
  assertKnownPlaceholders,
  fillPlaceholders,
  SAMPLE_PLACEHOLDERS,
} from '../src/modules/mail/placeholders.js';
import { scrubAccountFromRules } from '../src/modules/mail/accounts.js';
import { buildAuthorizationUrl } from '../src/modules/mail/oauth.js';

describe('mailbox secrets and templates', () => {
  it('round-trips a secret and does not store the plaintext', () => {
    const key = Buffer.alloc(32, 3);
    const stored = encryptSecret('client-secret-value', key);
    assert.equal(stored.includes('client-secret-value'), false);
    assert.equal(decryptSecret(stored, key), 'client-secret-value');
  });

  it('rejects unknown placeholders and escapes values', () => {
    assert.match(assertKnownPlaceholders('Hi {name}', '<p>{nope}</p>') ?? '', /nope/);
    assert.equal(assertKnownPlaceholders('Hi {name}', '<p>{registration_id}</p>'), null);
    assert.equal(assertKnownPlaceholders('Hi {{name}}', '<p>{{registration_id}}</p>'), null);
    assert.equal(
      fillPlaceholders('Hello {{name}}', { ...SAMPLE_PLACEHOLDERS, name: '<b>A</b>' }, true),
      'Hello &lt;b&gt;A&lt;/b&gt;',
    );
    assert.equal(
      fillPlaceholders('Hello {name}', { ...SAMPLE_PLACEHOLDERS, name: '<b>A</b>' }, true),
      'Hello &lt;b&gt;A&lt;/b&gt;',
    );
  });

  it('keeps uploaded file images and https images, drops javascript', () => {
    const html = sanitizeEmailHtml(
      '<p>Hi</p><style>.x{color:red}</style><img data-file-id="11111111-1111-4111-8111-111111111111" alt="Logo"><img src="https://cdn.example/a.png"><img src="javascript:alert(1)">',
    );
    assert.deepEqual(emailImageFileIds(html), ['11111111-1111-4111-8111-111111111111']);
    assert.equal(html.includes('cdn.example'), true);
    assert.equal(html.includes('javascript:'), false);
    assert.equal(html.includes('<style>'), true);
  });

  it('rewrites a stored image to a cid whatever the attribute order', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const altFirst = htmlWithCid(`<img alt="Logo" data-file-id="${id}">`);
    assert.match(altFirst, new RegExp(`src="cid:img-${id}"`));
    assert.equal(altFirst.includes('data-file-id'), false);
    const extraSrc = htmlWithCid(`<img src="" alt="Logo" width="120" data-file-id="${id}">`);
    assert.match(extraSrc, new RegExp(`src="cid:img-${id}"`));
    assert.equal(extraSrc.includes('width="120"'), true);
    assert.equal(extraSrc.includes('src=""'), false);
    assert.deepEqual(emailImageFileIds(`<img alt="Logo" data-file-id="${id}">`), [id]);
  });

  it('uses the first matching rule email, otherwise the form email', () => {
    const rule = chooseTemplate({
      emailEnabled: true,
      emailSubject: 'Form subject',
      emailBody: '<p>Form</p>',
      emailAccountId: 'form-account',
      matchedRuleIds: ['r1', 'r2'],
      rules: [
        { id: 'r1', joins: [], conditions: [], activityIds: [], email: { enabled: false } },
        {
          id: 'r2',
          joins: [],
          conditions: [],
          activityIds: [],
          email: {
            enabled: true,
            subject: 'Rule subject',
            body: '<p>{name}</p>',
            accountId: 'rule-account',
          },
        },
      ],
    });
    assert.notEqual(rule, 'disabled');
    if (rule === 'disabled') return;
    assert.equal(rule.subject, 'Rule subject');
    assert.equal(rule.accountId, 'rule-account');
    assert.equal(
      chooseTemplate({
        emailEnabled: false,
        emailSubject: null,
        emailBody: null,
        emailAccountId: null,
        matchedRuleIds: [],
        rules: [],
      }),
      'disabled',
    );
  });

  it('scrubs a deleted account id from rule email overrides', () => {
    const accountId = '11111111-1111-4111-8111-111111111111';
    const other = '22222222-2222-4222-8222-222222222222';
    const { rules, changed } = scrubAccountFromRules(
      [
        {
          id: 'r1',
          joins: [],
          conditions: [],
          activityIds: [],
          email: { enabled: true, subject: 'Keep', body: '<p>Hi</p>', accountId },
        },
        {
          id: 'r2',
          joins: [],
          conditions: [],
          activityIds: [],
          email: { enabled: true, accountId: other },
        },
      ],
      accountId,
    );
    assert.equal(changed, true);
    const list = rules as Array<{ email?: { accountId?: string | null; subject?: string } }>;
    assert.equal(list[0]?.email?.accountId, null);
    assert.equal(list[0]?.email?.subject, 'Keep');
    assert.equal(list[1]?.email?.accountId, other);
    assert.equal(scrubAccountFromRules(list, accountId).changed, false);
  });

  it('builds a Microsoft authorize URL with PKCE and offline access', async () => {
    const url = await buildAuthorizationUrl({
      provider: 'microsoft',
      tenantId: 'tenant-id',
      zohoDataCenter: null,
      clientId: 'client-id',
      redirectUri: 'http://localhost:3002/api/settings/email-accounts/oauth/callback',
      state: 'state-value',
      codeVerifier: 'verifier-value-verifier-value-verifier',
    });
    assert.equal(url.origin, 'https://login.microsoftonline.com');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('state'), 'state-value');
    assert.match(url.searchParams.get('scope') ?? '', /offline_access/);
    assert.equal(url.searchParams.has('code_verifier'), false);
  });
});
