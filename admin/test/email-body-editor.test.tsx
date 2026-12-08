import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EmailBodyEditor } from '@/components/email-body-editor';

const currentBody = '<p>Hii {name},</p><p>You registration for {quiz_names} is successful.</p>';
const savedTemplate = '<p>Welcome to the saved template.</p>';

describe('email body editor', () => {
  it('replaces the body with an applied template without writing the old text back', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<EmailBodyEditor value={currentBody} onChange={onChange} />);
    await screen.findByLabelText('Email body');
    onChange.mockClear();

    rerender(<EmailBodyEditor value={savedTemplate} onChange={onChange} />);

    await waitFor(() => {
      expect(screen.getByLabelText('Email body').textContent).toContain(
        'Welcome to the saved template.',
      );
    });
    expect(onChange.mock.calls.map((call) => call[0])).not.toContain(currentBody);
  });

  it('keeps a designed template in the source box instead of the old rich text', async () => {
    const onChange = vi.fn();
    const designed = '<!DOCTYPE html><html><body><p>Saved designed template</p></body></html>';
    const { rerender } = render(<EmailBodyEditor value={currentBody} onChange={onChange} />);
    await screen.findByLabelText('Email body');
    onChange.mockClear();

    rerender(<EmailBodyEditor value={designed} onChange={onChange} />);

    const source = await screen.findByLabelText('Email HTML source');
    expect(source).toHaveValue(designed);
    expect(onChange).not.toHaveBeenCalled();
  });
});
