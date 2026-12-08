import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { PageHeaderProvider } from '@/contexts/page-header';
import { usePageHeader } from '@/contexts/use-page-header';
import { ApiError } from '@/lib/api-client';
import { AuditLogDetailPage } from '@/pages/audit-log-detail';
import { AuditLogPage } from '@/pages/audit-log';
import { AuditRollbackDialog } from '@/pages/audit-rollback-dialog';
import { renderWithAdminQuery } from '@/test/render-with-query';
import { exportStaffAudit, getStaffAudit } from '@/services';

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: 'u1',
      email: 'superadmin@brainpulses.com',
      name: 'Super Admin',
      mustChangePassword: false,
    },
    organization: { id: 'o1', name: 'NextGenInnov8', slug: 'nextgeninnov8' },
    membership: {
      id: 'm1',
      role: 'super_admin',
      assessmentAccess: 'edit',
      quizAccess: 'edit',
    },
    signIn: vi.fn(),
    selectOrganization: vi.fn(),
    signOut: vi.fn(),
    acceptSession: vi.fn(),
  }),
}));

vi.mock('@/services', () => ({
  getStaffAudit: vi.fn(async () => ({
    data: [],
    page: { page: 1, limit: 20, total: 0, pageCount: 1 },
  })),
  exportStaffAudit: vi.fn(async () => undefined),
  getStaffAuditEvent: vi.fn(async () => ({
    id: 'event-1',
    actorUserId: 'u1',
    actorName: 'Super Admin',
    actorEmail: 'superadmin@brainpulses.com',
    actorRole: 'super_admin',
    action: 'sponsor.update',
    targetType: 'sponsor',
    targetId: 's1',
    summary: 'Updated sponsor.',
    changes: {},
    reversible: false,
    reason: 'A later change already touched this record.',
    createdAt: '2026-12-07T10:00:00.000Z',
    rollbackAvailable: false,
    rollbackBlock: 'A later change already touched this record.',
  })),
}));

function HeaderSlot() {
  const { actions } = usePageHeader();
  return <div>{actions}</div>;
}

describe('audit rollback password', () => {
  it('asks the user to type a password and does not offer autofill', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <AuditRollbackDialog
        open
        error=""
        busy={false}
        onOpenChange={() => undefined}
        onConfirm={onConfirm}
      />,
    );
    const field = screen.getByLabelText('Password');
    expect(field).toHaveAttribute('autocomplete', 'off');
    expect(field).toHaveAttribute('name', 'audit-rollback-confirmation');
    expect(field).toHaveProperty('readOnly', true);
    await user.click(field);
    expect(field).not.toHaveProperty('readOnly', true);
    await user.type(field, 'secret-pass');
    await user.click(screen.getByRole('button', { name: 'Roll back' }));
    expect(onConfirm).toHaveBeenCalledWith('secret-pass');
  });
});

describe('audit log filters', () => {
  it('exports from one menu and filters with the date range picker', async () => {
    const user = userEvent.setup();
    renderWithAdminQuery(
      <MemoryRouter>
        <PageHeaderProvider>
          <HeaderSlot />
          <AuditLogPage />
        </PageHeaderProvider>
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('User id')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Action')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Target type')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="date"]')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Export' }));
    for (const label of ['CSV', 'Excel', 'PDF', 'JSON', 'XML', 'HTML', 'Markdown']) {
      expect(screen.getByRole('menuitem', { name: label })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => {
      expect(exportStaffAudit).toHaveBeenCalledWith('csv', expect.any(Object));
    });

    await user.click(screen.getByRole('button', { name: 'Date range' }));
    expect(screen.getByRole('radio', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Last 7 days' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Custom' })).toBeInTheDocument();
  });

  it('reports a failed export next to the menu', async () => {
    const { toast } = await import('sonner');
    vi.mocked(exportStaffAudit).mockRejectedValueOnce(
      new ApiError(500, 'EXPORT_FAILED', 'Export failed.'),
    );
    const user = userEvent.setup();
    renderWithAdminQuery(
      <MemoryRouter>
        <PageHeaderProvider>
          <HeaderSlot />
          <AuditLogPage />
        </PageHeaderProvider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'PDF' }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Export failed.');
    });
  });

  it('opens the review page when a row is clicked', async () => {
    vi.mocked(getStaffAudit).mockResolvedValueOnce({
      data: [
        {
          id: 'event-1',
          actorUserId: 'u1',
          actorName: 'Super Admin',
          actorEmail: 'superadmin@brainpulses.com',
          actorRole: 'super_admin',
          action: 'sponsor.update',
          targetType: 'sponsor',
          targetId: 's1',
          summary: 'Updated sponsor.',
          changes: {},
          reversible: true,
          reason: null,
          createdAt: '2026-12-07T10:00:00.000Z',
        },
      ],
      page: { page: 1, limit: 20, total: 1, pageCount: 1 },
    });
    const user = userEvent.setup();
    renderWithAdminQuery(
      <MemoryRouter initialEntries={['/settings/audit-log']}>
        <PageHeaderProvider>
          <Routes>
            <Route path="/settings/audit-log" element={<AuditLogPage />} />
            <Route path="/settings/audit-log/:auditId" element={<p>Review event</p>} />
          </Routes>
        </PageHeaderProvider>
      </MemoryRouter>,
    );
    await user.click(await screen.findByText('Updated sponsor.'));
    expect(await screen.findByText('Review event')).toBeInTheDocument();
  });

  it('uses the same back link as other detail pages', async () => {
    renderWithAdminQuery(
      <MemoryRouter initialEntries={['/settings/audit-log/event-1']}>
        <Routes>
          <Route path="/settings/audit-log/:auditId" element={<AuditLogDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const back = await screen.findByRole('link', { name: 'Back to audit log' });
    expect(back).toHaveAttribute('data-variant', 'ghost');
    expect(back.className).toContain('w-fit');
    expect(back.className).not.toContain('w-full');
  });
});
