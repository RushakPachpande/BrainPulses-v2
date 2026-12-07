import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResponsiveRecords, type RecordColumn } from '@/components/responsive-records';
import { RowActions } from '@/components/row-actions';

type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastLogin: string;
};

const person: Person = {
  id: '1',
  name: 'Ada Lovelace',
  email: 'ada@school.edu',
  role: 'Admin',
  status: 'Active',
  lastLogin: '7 Dec 2026',
};

const columns: RecordColumn<Person>[] = [
  { key: 'name', label: 'Name', placement: 'title', render: (row) => row.name },
  {
    key: 'email',
    label: 'Email',
    placement: 'identity',
    identityPrefix: 'ID: ',
    render: (row) => row.email,
  },
  { key: 'role', label: 'Role', placement: 'primary', render: (row) => row.role },
  { key: 'status', label: 'Status', placement: 'status', render: (row) => row.status },
  { key: 'lastLogin', label: 'Last login', placement: 'details', render: (row) => row.lastLogin },
];

function renderCards({
  actionCount = 0,
  rows = [person],
  onRowOpen,
  onView,
}: {
  actionCount?: number;
  rows?: Person[];
  onRowOpen?: (row: Person) => void;
  onView?: () => void;
} = {}) {
  return render(
    <ResponsiveRecords
      caption="People"
      narrow
      rows={rows}
      getRowId={(row) => row.id}
      columns={columns}
      empty="No people match."
      onRowOpen={onRowOpen}
      selection={{
        selected: new Set(rows[0] ? [rows[0].id] : []),
        allSelected: false,
        someSelected: rows.length > 0,
        onToggleAll: () => undefined,
        onToggleOne: () => undefined,
        onClear: () => undefined,
        selectedCount: rows.length > 0 ? 1 : 0,
        allLabel: 'Select all people',
        rowLabel: (row) => `Select ${row.name}`,
      }}
      renderActions={
        actionCount > 0
          ? () => (
              <RowActions
                view={actionCount >= 1 ? { onClick: onView } : undefined}
                edit={actionCount >= 2 ? { onClick: () => undefined } : undefined}
                remove={actionCount >= 3 ? { onClick: () => undefined } : undefined}
              />
            )
          : undefined
      }
    />,
  );
}

describe('responsive record cards', () => {
  it('puts the headline, identity, and status in the header and fields in rows', () => {
    renderCards();
    const panel = screen.getByRole('listitem');
    expect(within(panel).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(panel).getByText('ID: ada@school.edu')).toBeInTheDocument();
    expect(within(panel).getByText('Active')).toBeInTheDocument();

    const terms = within(panel)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(terms).toEqual(['Role', 'Last login']);
    expect(within(panel).getByText('Admin').tagName).toBe('DD');
    expect(within(panel).getByText('7 Dec 2026').tagName).toBe('DD');
    expect(panel.querySelector('dl')?.className).not.toContain('grid-cols-2');

    const checkbox = within(panel).getByRole('checkbox', { name: 'Select Ada Lovelace' });
    const headline = within(panel).getByText('Ada Lovelace');
    expect(checkbox.compareDocumentPosition(headline) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(headline.compareDocumentPosition(within(panel).getByText('Active'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it.each([1, 2, 3])('renders %i labeled actions inside the card', (actionCount) => {
    renderCards({ actionCount });
    const actions = document.querySelector('[data-slot="record-actions"]');
    expect(actions).not.toBeNull();
    expect(within(actions as HTMLElement).getAllByRole('button')).toHaveLength(actionCount);
    expect(
      within(actions as HTMLElement).getByRole('button', { name: 'View' }),
    ).toBeInTheDocument();
  });

  it('shows the empty sentence and no card', () => {
    renderCards({ rows: [] });
    expect(screen.getByText('No people match.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('opens the row from the headline and not from an action', async () => {
    const user = userEvent.setup();
    const onRowOpen = vi.fn();
    const onView = vi.fn();
    renderCards({ actionCount: 1, onRowOpen, onView });
    await user.click(screen.getByRole('button', { name: 'View' }));
    expect(onView).toHaveBeenCalledOnce();
    expect(onRowOpen).not.toHaveBeenCalled();
    await user.click(screen.getByText('Ada Lovelace'));
    expect(onRowOpen).toHaveBeenCalledOnce();
  });

  it('keeps a table when the list is wide', () => {
    render(
      <ResponsiveRecords
        caption="People"
        narrow={false}
        rows={[person]}
        getRowId={(row) => row.id}
        columns={columns}
        empty="No people match."
      />,
    );
    expect(screen.getByRole('table', { name: 'People' })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="record-panel"]')).toBeNull();
  });
});
