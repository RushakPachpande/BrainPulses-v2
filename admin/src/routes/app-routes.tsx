import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, useLocation, useParams } from 'react-router';
import { useAuth } from '@/contexts/auth-context';
import { RouteLoadingSkeleton } from '@/components/loading-skeletons';
import { RequireAccess } from '@/contexts/require-access';
import { RequireAuth } from '@/contexts/require-auth';
import { LoginPage } from '@/pages/login';

const AdminLayout = lazy(() =>
  import('@/layouts/admin-layout').then((m) => ({ default: m.AdminLayout })),
);
const DashboardPage = lazy(() =>
  import('@/pages/dashboard').then((m) => ({ default: m.DashboardPage })),
);
const ParticipantsPage = lazy(() =>
  import('@/pages/participants').then((m) => ({ default: m.ParticipantsPage })),
);
const ContestFormWizardPage = lazy(() =>
  import('@/pages/contest-form-wizard').then((m) => ({ default: m.ContestFormWizardPage })),
);
const ContestFormViewPage = lazy(() =>
  import('@/pages/contest-form-view').then((m) => ({ default: m.ContestFormViewPage })),
);
const SponsorsPage = lazy(() =>
  import('@/pages/sponsors').then((m) => ({ default: m.SponsorsPage })),
);
const ContestsPage = lazy(() =>
  import('@/pages/contests').then((m) => ({ default: m.ContestsPage })),
);
const UsersPage = lazy(() => import('@/pages/users').then((m) => ({ default: m.UsersPage })));
const ChangePasswordPage = lazy(() =>
  import('@/pages/change-password').then((m) => ({ default: m.ChangePasswordPage })),
);
const ActivityListPage = lazy(() =>
  import('@/pages/activity-list').then((m) => ({ default: m.ActivityListPage })),
);
const ActivityWizardPage = lazy(() =>
  import('@/pages/activity-wizard').then((m) => ({ default: m.ActivityWizardPage })),
);
const RegistrationsPage = lazy(() =>
  import('@/pages/registrations').then((m) => ({ default: m.RegistrationsPage })),
);
const RegistrationDetailPage = lazy(() =>
  import('@/pages/registration-detail').then((m) => ({ default: m.RegistrationDetailPage })),
);
const QuizResultsPage = lazy(() =>
  import('@/pages/quiz-reports').then((m) => ({ default: m.QuizResultsPage })),
);
const AssessmentRoundResultsPage = lazy(() =>
  import('@/pages/assessment-reports').then((m) => ({ default: m.AssessmentRoundResultsPage })),
);
const ReportIndexPage = lazy(() =>
  import('@/pages/report-index').then((m) => ({ default: m.ReportIndexPage })),
);
const ResultDetailPage = lazy(() =>
  import('@/pages/result-detail').then((m) => ({ default: m.ResultDetailPage })),
);
const GeneralSettingsPage = lazy(() =>
  import('@/pages/settings-general').then((m) => ({ default: m.GeneralSettingsPage })),
);
const EmailAccountsPage = lazy(() =>
  import('@/pages/settings-email-accounts').then((m) => ({ default: m.EmailAccountsPage })),
);
const EmailTemplatesPage = lazy(() =>
  import('@/pages/settings-email-templates').then((m) => ({ default: m.EmailTemplatesPage })),
);
const AuditLogPage = lazy(() =>
  import('@/pages/audit-log').then((m) => ({ default: m.AuditLogPage })),
);
const AuditLogDetailPage = lazy(() =>
  import('@/pages/audit-log-detail').then((m) => ({ default: m.AuditLogDetailPage })),
);
const AuditAdminsPage = lazy(() =>
  import('@/pages/audit-admins').then((m) => ({ default: m.AuditAdminsPage })),
);

function HomeRedirect() {
  const auth = useAuth();
  if (auth.status === 'authenticated' && auth.membership.role === 'audit_admin') {
    return <Navigate to="/settings/audit-log" replace />;
  }
  return <Navigate to="/dashboard" replace />;
}

function StaffRoleBoundary() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status !== 'authenticated') return <Outlet />;
  const path = location.pathname;
  const audit = auth.membership.role === 'audit_admin';
  const auditPath =
    path === '/change-password' ||
    path.startsWith('/settings/audit-log') ||
    path.startsWith('/settings/audit-admins');
  if (audit && !auditPath) return <Navigate to="/settings/audit-log" replace />;
  if (
    !audit &&
    (path.startsWith('/settings/audit-log') || path.startsWith('/settings/audit-admins'))
  ) {
    return <Navigate to="/dashboard" replace />;
  }
  return <Outlet />;
}

function SuspenseOutlet() {
  return (
    <Suspense fallback={<RouteLoadingSkeleton />}>
      <Outlet />
    </Suspense>
  );
}

function LegacyUserRoute({ edit }: { edit?: boolean }) {
  const { userId = '' } = useParams();
  const target = edit ? `/users?edit=${userId}` : `/users?view=${userId}`;
  return <Navigate to={target} replace />;
}

function LegacySponsorRoute({ edit }: { edit?: boolean }) {
  const { sponsorId = '' } = useParams();
  const target = edit ? `/sponsors?edit=${sponsorId}` : `/sponsors?view=${sponsorId}`;
  return <Navigate to={target} replace />;
}

function LegacyContestRoute({ edit }: { edit?: boolean }) {
  const { contestId = '' } = useParams();
  const target = edit ? `/contests?edit=${contestId}` : `/contests?view=${contestId}`;
  return <Navigate to={target} replace />;
}

export function AppRoutes() {
  return (
    <Route element={<SuspenseOutlet />}>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AdminLayout />}>
          <Route element={<StaffRoleBoundary />}>
            <Route index element={<HomeRedirect />} />
            <Route path="change-password" element={<ChangePasswordPage />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="participants" element={<ParticipantsPage />} />
            <Route path="participants/forms/:formId" element={<ContestFormViewPage />} />
            <Route path="students" element={<Navigate to="/participants" replace />} />
            <Route path="students/*" element={<Navigate to="/participants" replace />} />
            <Route element={<RequireAccess gate={{ type: 'mutateOrg' }} />}>
              <Route
                path="participants/forms/new"
                element={<ContestFormWizardPage mode="create" />}
              />
              <Route
                path="participants/forms/:formId/edit"
                element={<ContestFormWizardPage mode="edit" />}
              />
              <Route
                path="participants/new"
                element={<Navigate to="/participants/forms/new" replace />}
              />
              <Route
                path="participants/:participantId/edit"
                element={<Navigate to="/participants" replace />}
              />
            </Route>
            <Route
              path="participants/:participantId"
              element={<Navigate to="/participants" replace />}
            />
            <Route path="sponsors" element={<SponsorsPage />} />
            <Route element={<RequireAccess gate={{ type: 'mutateOrg' }} />}>
              <Route path="sponsors/new" element={<Navigate to="/sponsors?create=1" replace />} />
              <Route path="sponsors/:sponsorId/edit" element={<LegacySponsorRoute edit />} />
            </Route>
            <Route path="sponsors/:sponsorId" element={<LegacySponsorRoute />} />
            <Route path="contests" element={<ContestsPage />} />
            <Route element={<RequireAccess gate={{ type: 'mutateOrg' }} />}>
              <Route path="contests/new" element={<Navigate to="/contests?create=1" replace />} />
              <Route path="contests/:contestId/edit" element={<LegacyContestRoute edit />} />
            </Route>
            <Route path="contests/:contestId" element={<LegacyContestRoute />} />
            <Route path="users" element={<UsersPage />} />
            <Route element={<RequireAccess gate={{ type: 'manageUsersOrSettings' }} />}>
              <Route path="users/new" element={<Navigate to="/users?create=1" replace />} />
              <Route path="users/:userId/edit" element={<LegacyUserRoute edit />} />
            </Route>
            <Route path="users/:userId" element={<LegacyUserRoute />} />

            <Route element={<RequireAccess gate={{ type: 'viewKind', kind: 'assessment' }} />}>
              <Route path="assessments" element={<ActivityListPage kind="assessment" />} />
              <Route
                path="assessments/registrations"
                element={<RegistrationsPage kind="assessment" />}
              />
              <Route
                path="assessments/registrations/:registrationId"
                element={<RegistrationDetailPage kind="assessment" mode="view" />}
              />
              <Route path="assessments/reports" element={<ReportIndexPage kind="assessment" />} />
              <Route
                path="assessments/:activityId/rounds/:roundId/results"
                element={<AssessmentRoundResultsPage />}
              />
              <Route
                path="assessments/reports/:resultId"
                element={<ResultDetailPage kind="assessment" />}
              />
              <Route
                path="assessments/:activityId"
                element={<ActivityWizardPage kind="assessment" mode="view" />}
              />
              <Route element={<RequireAccess gate={{ type: 'editKind', kind: 'assessment' }} />}>
                <Route
                  path="assessments/new"
                  element={<ActivityWizardPage kind="assessment" mode="create" />}
                />
                <Route
                  path="assessments/:activityId/edit"
                  element={<ActivityWizardPage kind="assessment" mode="edit" />}
                />
                <Route
                  path="assessments/registrations/:registrationId/edit"
                  element={<RegistrationDetailPage kind="assessment" mode="edit" />}
                />
              </Route>
            </Route>

            <Route element={<RequireAccess gate={{ type: 'viewKind', kind: 'quiz' }} />}>
              <Route path="quizzes" element={<ActivityListPage kind="quiz" />} />
              <Route path="quizzes/registrations" element={<RegistrationsPage kind="quiz" />} />
              <Route
                path="quizzes/registrations/:registrationId"
                element={<RegistrationDetailPage kind="quiz" mode="view" />}
              />
              <Route path="quizzes/reports" element={<ReportIndexPage kind="quiz" />} />
              <Route path="quizzes/:activityId/results" element={<QuizResultsPage />} />
              <Route path="quizzes/reports/:resultId" element={<ResultDetailPage kind="quiz" />} />
              <Route
                path="quizzes/:activityId"
                element={<ActivityWizardPage kind="quiz" mode="view" />}
              />
              <Route element={<RequireAccess gate={{ type: 'editKind', kind: 'quiz' }} />}>
                <Route
                  path="quizzes/new"
                  element={<ActivityWizardPage kind="quiz" mode="create" />}
                />
                <Route
                  path="quizzes/:activityId/edit"
                  element={<ActivityWizardPage kind="quiz" mode="edit" />}
                />
                <Route
                  path="quizzes/registrations/:registrationId/edit"
                  element={<RegistrationDetailPage kind="quiz" mode="edit" />}
                />
              </Route>
            </Route>

            <Route path="settings" element={<GeneralSettingsPage />} />
            <Route path="settings/email-accounts" element={<EmailAccountsPage />} />
            <Route path="settings/templates" element={<EmailTemplatesPage />} />
            <Route path="settings/audit-log" element={<AuditLogPage />} />
            <Route path="settings/audit-log/:auditId" element={<AuditLogDetailPage />} />
            <Route path="settings/audit-admins" element={<AuditAdminsPage />} />
            <Route
              path="settings/participant-portal"
              element={<Navigate to="/settings" replace />}
            />
            <Route path="settings/student-portal" element={<Navigate to="/settings" replace />} />
            <Route path="*" element={<HomeRedirect />} />
          </Route>
        </Route>
      </Route>
    </Route>
  );
}
