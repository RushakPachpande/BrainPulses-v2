import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RegistrationEmailCard } from '@/components/registration-email-card';

vi.mock('@/hooks/use-org-id', () => ({ useOrgId: () => 'org' }));
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ status: 'authenticated', user: { email: 'admin@example.com' } }),
}));
vi.mock('@/services/email-accounts', () => ({
  listEmailAccounts: () => Promise.resolve([]),
  uploadEmailImage: () => Promise.resolve({ id: 'file', name: 'image' }),
}));
vi.mock('@/services/email-templates', () => ({
  listEmailTemplates: () =>
    Promise.resolve([
      {
        id: 'old',
        name: 'Old greeting',
        html: '<p>Hii {name}</p>',
      },
      {
        id: 'saved',
        name: 'Saved welcome',
        html: '<p>Saved welcome copy</p>',
      },
    ]),
}));

function Harness() {
  const [body, setBody] = useState('<p>Hii {name}</p>');
  return (
    <RegistrationEmailCard
      enabled
      subject="Hello"
      body={body}
      accountId={null}
      onChange={(next) => {
        if (next.emailBody != null) setBody(next.emailBody);
      }}
    />
  );
}

describe('registration email template picker', () => {
  beforeAll(() => {
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.setPointerCapture ??= () => undefined;
    Element.prototype.releasePointerCapture ??= () => undefined;
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  it('shows the chosen template name and copies that template on the first click', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );

    const picker = await screen.findByRole('combobox', { name: 'Apply template' });
    expect(picker).toHaveTextContent('Copy from library…');
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Saved welcome' }));

    expect(screen.getByRole('button', { name: 'Send test' })).toBeInTheDocument();
    expect(picker).toHaveTextContent('Saved welcome');
    expect(await screen.findByLabelText('Email body')).toHaveTextContent('Saved welcome copy');
    expect(screen.getByLabelText('Email body')).not.toHaveTextContent('Hii {name}');
  });
});
