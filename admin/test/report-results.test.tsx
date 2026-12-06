import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { PageHeaderProvider } from '@/contexts/page-header';
import { renderWithAdminQuery } from '@/test/render-with-query';
import { ScoreReleasePanel } from '@/components/score-release-panel';
import { AssessmentRoundResultsPage } from '@/pages/assessment-reports';
import { ReportIndexPage } from '@/pages/report-index';
import { RegistrationsPage } from '@/pages/registrations';

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'u1', email: 'admin@brainpulses.com', name: 'Admin', mustChangePassword: false },
    organization: { id: 'o1', name: 'NextGenInnov8', slug: 'nextgeninnov8' },
    membership: { id: 'm1', role: 'super_admin', assessmentAccess: 'full', quizAccess: 'full' },
    signIn: vi.fn(),
    selectOrganization: vi.fn(),
    signOut: vi.fn(),
    acceptSession: vi.fn(),
  }),
}));

vi.mock('@/services/assessment-reports', () => ({
  getAssessmentReportOverview: vi.fn(async () => ({
    activities: [
      {
        id: 'assessment-1',
        name: 'Finals',
        activityStatus: 'active',
        displayStatus: 'Active',
        roundCount: 2,
        registered: 4,
        completed: 1,
        notStarted: 3,
        averageScore: 80,
        passRate: 100,
        release: { label: 'Held', tone: 'wn', targetId: 'round-1' },
        rounds: [
          {
            id: 'round-1',
            name: 'Written',
            sortOrder: 1,
            scoreRelease: 'after_publish',
            resultsPublishedAt: null,
            withheldCount: 0,
            registered: 2,
            completed: 1,
            notStarted: 1,
            averageScore: 80,
            passRate: 100,
          },
          {
            id: 'round-2',
            name: 'Oral',
            sortOrder: 2,
            scoreRelease: 'after_submit',
            resultsPublishedAt: null,
            withheldCount: 0,
            registered: 2,
            completed: 0,
            notStarted: 2,
            averageScore: null,
            passRate: null,
          },
        ],
      },
    ],
    summary: { total: 1, active: 1, waitingToPublish: 1 },
    page: { page: 1, pageSize: 10, total: 1, pageCount: 1 },
  })),
  getAssessmentReport: vi.fn(async () => ({
    rows: [
      {
        id: 'reg-1:round-1',
        registrationId: 'reg-1',
        roundId: 'round-1',
        roundName: 'Written',
        roundOrder: 1,
        registeredAt: '2026-12-01T00:00:00.000Z',
        code: 'BP-1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: null,
        activityId: 'assessment-1',
        assessmentName: 'Finals',
        activityStatus: 'active',
        displayStatus: 'Active',
        passMode: 'percent',
        passingPercent: 40,
        passingScore: null,
        passLinePercent: 40,
        scoreRelease: 'after_publish',
        resultsPublishedAt: null,
        attemptStatus: 'completed',
        attemptsStarted: 2,
        attemptsAllowed: 3,
        bestAttemptId: 'attempt-2',
        resultId: 'result-1',
        score: 8,
        maxScore: 10,
        percent: 80,
        result: 'pass',
        questionCount: 5,
        correct: 4,
        skipped: 0,
        negative: 0,
        timeTakenSeconds: 60,
        submittedAt: '2026-12-01T00:10:00.000Z',
        autoSubmitted: false,
        autoSubmitReason: null,
      },
    ],
    summary: { registered: 1, completed: 1, notStarted: 0, averageScore: 80, passRate: 100 },
    page: { page: 1, pageSize: 10, total: 1, pageCount: 1 },
    options: { assessments: [], rounds: [] },
  })),
  getAssessmentReportDetail: vi.fn(async () => ({
    registrationId: 'reg-1',
    registeredAt: '2026-12-01T00:00:00.000Z',
    code: 'BP-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: null,
    quizName: 'Finals',
    contestName: null,
    roundName: 'Written',
    passingPercent: 40,
    attemptStatus: 'completed',
    attemptsStarted: 2,
    attemptsAllowed: 3,
    countedAttemptId: 'attempt-2',
    resultId: 'result-1',
    note: null,
    attempts: [
      {
        id: 'attempt-1',
        number: 1,
        counted: false,
        score: 4,
        maxScore: 10,
        percent: 40,
        result: 'pass',
        timeTakenSeconds: 30,
        submittedAt: '2026-12-01T00:05:00.000Z',
        autoSubmitted: false,
        autoSubmitReason: null,
        attemptStatus: 'completed',
        selectable: true,
        disqualified: false,
      },
      {
        id: 'attempt-2',
        number: 2,
        counted: true,
        score: 8,
        maxScore: 10,
        percent: 80,
        result: 'pass',
        timeTakenSeconds: 60,
        submittedAt: '2026-12-01T00:10:00.000Z',
        autoSubmitted: false,
        autoSubmitReason: null,
        attemptStatus: 'completed',
        selectable: true,
        disqualified: false,
      },
    ],
    answers: null,
    selectedAttemptId: 'attempt-2',
    showSelectPrompt: false,
  })),
  importAssessmentMarks: vi.fn(),
  downloadAssessmentReport: vi.fn(),
  publishRoundResults: vi.fn(),
  unpublishRoundResults: vi.fn(),
}));

vi.mock('@/services', () => ({
  getRegistrations: vi.fn(async () => [
    {
      registrationId: 'reg-1',
      participantId: 'p-1',
      id: 'BP-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '—',
      registered: '1 Dec 2026',
      activity: 'Finals',
      assignment: 'Assigned',
      attempt: 'Completed',
      attemptId: 'attempt-1',
      resultId: 'result-1',
      course: '—',
      city: '—',
    },
  ]),
  getActivities: vi.fn(async () => []),
  deleteParticipant: vi.fn(),
  deleteAttempt: vi.fn(),
}));

function shell(ui: ReactNode) {
  return <PageHeaderProvider>{ui}</PageHeaderProvider>;
}

describe('reports and results', () => {
  it('lists assessments instead of every participant', async () => {
    renderWithAdminQuery(
      shell(
        <MemoryRouter initialEntries={['/assessments/reports']}>
          <ReportIndexPage kind="assessment" />
        </MemoryRouter>,
      ),
    );
    await waitFor(() => {
      expect(screen.getByText('Finals')).toBeInTheDocument();
    });
    expect(screen.getByText('Held')).toBeInTheDocument();
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
  });

  it('shows one score-release panel and only the open round', async () => {
    renderWithAdminQuery(
      shell(
        <MemoryRouter initialEntries={['/assessments/assessment-1/rounds/round-1/results']}>
          <Routes>
            <Route
              path="/assessments/:activityId/rounds/:roundId/results"
              element={<AssessmentRoundResultsPage />}
            />
          </Routes>
        </MemoryRouter>,
      ),
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Publish results' })).toBeInTheDocument();
    });
    expect(screen.getByText('Scores are held.')).toBeInTheDocument();
    expect(screen.getAllByText('Publish results')).toHaveLength(1);
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unpublish results' })).not.toBeInTheDocument();
  });

  it('asks whether to delete every attempt or one attempt', async () => {
    const user = userEvent.setup();
    renderWithAdminQuery(
      shell(
        <MemoryRouter initialEntries={['/assessments/assessment-1/rounds/round-1/results']}>
          <Routes>
            <Route
              path="/assessments/:activityId/rounds/:roundId/results"
              element={<AssessmentRoundResultsPage />}
            />
          </Routes>
        </MemoryRouter>,
      ),
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete attempts' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Delete attempts' }));
    expect(
      await screen.findByRole('radio', { name: /All attempts on this round/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'One attempt' })).toBeInTheDocument();
  });

  it('shows the other score-release states', () => {
    const common = {
      canPublish: true,
      publishing: false,
      unpublishing: false,
      settingsHref: '/assessments/assessment-1/edit',
      formatWhen: () => '1 Dec 2026',
      onPublish: vi.fn(),
      onUnpublish: vi.fn(),
    };
    const { rerender } = renderWithAdminQuery(
      shell(
        <MemoryRouter>
          <ScoreReleasePanel
            {...common}
            scoreRelease="after_submit"
            resultsPublishedAt={null}
            withheldCount={0}
          />
        </MemoryRouter>,
      ),
    );
    expect(screen.getByText('Students see scores as soon as they submit.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change score release' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish results' })).not.toBeInTheDocument();

    rerender(
      shell(
        <MemoryRouter>
          <ScoreReleasePanel
            {...common}
            scoreRelease="after_publish"
            resultsPublishedAt="2026-12-01T00:00:00.000Z"
            withheldCount={0}
          />
        </MemoryRouter>,
      ),
    );
    expect(screen.getByRole('button', { name: 'Unpublish results' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish results' })).not.toBeInTheDocument();

    rerender(
      shell(
        <MemoryRouter>
          <ScoreReleasePanel
            {...common}
            scoreRelease="after_publish"
            resultsPublishedAt="2026-12-01T00:00:00.000Z"
            withheldCount={2}
          />
        </MemoryRouter>,
      ),
    );
    expect(screen.getByRole('button', { name: 'Publish new results' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unpublish results' })).toBeInTheDocument();
  });

  it('does not offer delete attempt on registrations', async () => {
    renderWithAdminQuery(
      shell(
        <MemoryRouter>
          <RegistrationsPage kind="assessment" />
        </MemoryRouter>,
      ),
    );
    await waitFor(() => {
      expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Delete attempt/i })).not.toBeInTheDocument();
  });
});
