import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { PageHeaderProvider } from '@/contexts/page-header';
import { navForRole } from '@/lib/staff-nav';
import { AuditLogPage } from '@/pages/audit-log';
import { renderWithAdminQuery } from '@/test/render-with-query';
import { getStaffAudit } from '@/services';

vi.mock('@/services', () => ({
  getStaffAudit: vi.fn(async () => ({
    data: [
      {
        id: 'event-1',
        actorUserId: 'u1',
        actorName: 'Audit Admin',
        actorEmail: 'auditadmin@brainpulses.com',
        actorRole: 'audit_admin',
        action: 'sponsor.update',
        targetType: 'sponsor',
        targetId: 's1',
        summary: 'Updated sponsor.',
        changes: { name: { before: 'Alpha', after: 'Beta' } },
        reversible: true,
        reason: null,
        createdAt: '2026-12-07T10:00:00.000Z',
      },
    ],
    page: { page: 1, limit: 20, total: 1, pageCount: 1 },
  })),
  exportStaffAudit: vi.fn(),
  getStaffAuditEvent: vi.fn(),
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'u1', email: 'a@b.com', name: 'Audit Admin', mustChangePassword: false },
    organization: { id: 'o1', name: 'NextGenInnov8', slug: 'nextgeninnov8' },
    membership: {
      id: 'm1',
      role: 'audit_admin',
      assessmentAccess: 'none',
      quizAccess: 'none',
    },
    signIn: vi.fn(),
    selectOrganization: vi.fn(),
    signOut: vi.fn(),
    acceptSession: vi.fn(),
  }),
}));

describe('audit admin navigation', () => {
  it('hides the log from super admins and gives audit admins two items', () => {
    const staff = navForRole('super_admin').flatMap((item) => [
      item.label,
      ...(item.children?.map((child) => child.label) ?? []),
    ]);
    expect(staff).not.toContain('Audit log');
    expect(
      navForRole('admin').flatMap((item) => item.children?.map((child) => child.to) ?? []),
    ).not.toContain('/settings/audit-log');
    expect(navForRole('audit_admin').map((item) => item.label)).toEqual([
      'Audit log',
      'Audit admins',
    ]);
  });

  it('opens the review page from a feed row', async () => {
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
    expect(await screen.findByText('name')).toBeInTheDocument();
    expect(screen.getByText(/Alpha/)).toBeInTheDocument();
    await user.click(screen.getByText('Updated sponsor.'));
    expect(await screen.findByText('Review event')).toBeInTheDocument();
    expect(getStaffAudit).toHaveBeenCalled();
  });
});
