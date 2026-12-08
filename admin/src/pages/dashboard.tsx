import { Link } from 'react-router';
import { PlusIcon, UploadIcon } from 'lucide-react';
import { BarChartCard } from '@/components/bar-chart-card';
import { KpiGrid } from '@/components/kpi-grid';
import { DashboardSkeleton } from '@/components/loading-skeletons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth-context';
import { useOrgId } from '@/hooks/use-org-id';
import { canEditKind, canManageUsersOrSettings, canMutateOrg, canViewKind } from '@/lib/access';
import { adminQueryKeys } from '@/lib/query-keys';
import { getDashboard } from '@/services';

export function DashboardPage() {
  const auth = useAuth();
  const orgId = useOrgId();
  const membership = auth.status === 'authenticated' ? auth.membership : null;
  const { data, isPending: loading } = useQuery({
    queryKey: adminQueryKeys.dashboard(orgId),
    queryFn: ({ signal }) => getDashboard(signal),
    enabled: Boolean(orgId),
  });

  const showAssessment = canEditKind(membership, 'assessment');
  const showQuiz = canEditKind(membership, 'quiz');
  const seeAssessment = canViewKind(membership, 'assessment');
  const seeQuiz = canViewKind(membership, 'quiz');
  const showParticipants = canMutateOrg(membership);
  const showUsers = canManageUsersOrSettings(membership);
  const hasQuickActions = showAssessment || showQuiz || showParticipants || showUsers;

  if (loading || !data) {
    return <DashboardSkeleton />;
  }

  const kpis = data.kpis.filter(([label]) => {
    if (label === 'Active Quizzes' && !seeQuiz) return false;
    if (label === 'Active Assessments' && !seeAssessment) return false;
    return true;
  });
  const charts = data.charts.filter((chart) => {
    if (chart.title.startsWith('Quiz') && !seeQuiz) return false;
    if (chart.title.startsWith('Assessment') && !seeAssessment) return false;
    return true;
  });
  const activity = data.activity.filter(([, text]) => {
    const lower = text.toLowerCase();
    if (!seeQuiz && lower.includes('quiz')) return false;
    if (!seeAssessment && (lower.includes('assessment') || lower.includes('round results'))) {
      return false;
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-4">
      <KpiGrid items={kpis} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {charts.map((chart) => (
          <BarChartCard key={chart.title} {...chart} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent activities</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3">
              {activity.map(([id, text, time]) => (
                <li
                  key={id}
                  className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <span>{text}</span>
                  <time className="shrink-0 text-sm text-muted-foreground">{time}</time>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        {hasQuickActions ? (
          <Card>
            <CardHeader>
              <CardTitle>Quick actions</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {showAssessment ? (
                  <Button asChild>
                    <Link to="/assessments/new">
                      <PlusIcon data-icon="inline-start" />
                      Create Assessment
                    </Link>
                  </Button>
                ) : null}
                {showQuiz ? (
                  <Button asChild variant="outline">
                    <Link to="/quizzes/new">
                      <PlusIcon data-icon="inline-start" />
                      Create Quiz
                    </Link>
                  </Button>
                ) : null}
                {showParticipants ? (
                  <Button asChild variant="outline">
                    <Link to="/participants">
                      <UploadIcon data-icon="inline-start" />
                      Registration Forms
                    </Link>
                  </Button>
                ) : null}
                {showUsers ? (
                  <Button asChild variant="outline">
                    <Link to="/users">
                      <PlusIcon data-icon="inline-start" />
                      Add User
                    </Link>
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
