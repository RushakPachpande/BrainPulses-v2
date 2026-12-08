import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api-client', () => ({
  apiGetBlob: vi.fn(),
}));

import { apiGetBlob } from '@/lib/api-client';
import { prepareEmailPreviewHtml } from '@/lib/email-preview';

const fileId = '11111111-1111-4111-8111-111111111111';

describe('email preview images', () => {
  beforeEach(() => {
    vi.mocked(apiGetBlob).mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  });

  it('inlines a stored image when alt comes first and src is empty', async () => {
    const html = `<img alt="Logo" src="" width="120" data-file-id="${fileId}">`;
    const prepared = await prepareEmailPreviewHtml(html);

    expect(apiGetBlob).toHaveBeenCalledWith(`/api/files/${fileId}`);
    expect(prepared).toContain('src="data:image/png;base64,');
    expect(prepared).toContain('alt="Logo"');
    expect(prepared).toContain('width="120"');
    expect(prepared).not.toContain('data-file-id');
    expect(prepared).not.toContain('src=""');
  });
});
