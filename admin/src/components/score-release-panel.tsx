import { Link } from 'react-router';
import { StatusPill } from '@/components/status-pill';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

type ReleaseMode = 'after_submit' | 'after_publish';

export function ScoreReleasePanel({
  scoreRelease,
  resultsPublishedAt,
  withheldCount,
  canPublish,
  publishing,
  unpublishing,
  settingsHref,
  formatWhen,
  onPublish,
  onUnpublish,
}: {
  scoreRelease: ReleaseMode;
  resultsPublishedAt: string | null;
  withheldCount: number;
  canPublish: boolean;
  publishing: boolean;
  unpublishing: boolean;
  settingsHref: string | null;
  formatWhen: (iso: string) => string;
  onPublish: () => void;
  onUnpublish: () => void;
}) {
  const published = Boolean(resultsPublishedAt);
  const waiting = withheldCount > 0;
  const held =
    (scoreRelease === 'after_publish' && !published) ||
    (scoreRelease === 'after_submit' && waiting);
  const publishedWaiting = published && waiting;
  const publishedClear = scoreRelease === 'after_publish' && published && !waiting;
  const afterSubmit = scoreRelease === 'after_submit' && !waiting;

  let tone: 'ok' | 'wn' = 'wn';
  let title = 'Scores are held.';
  let detail = 'Students cannot see their scores until you publish them.';
  if (publishedWaiting && resultsPublishedAt) {
    title = `Published on ${formatWhen(resultsPublishedAt)}. ${withheldCount} new attempt${withheldCount === 1 ? '' : 's'} still hidden.`;
    detail = 'Publish again to show the attempts submitted since the last release.';
  } else if (publishedClear && resultsPublishedAt) {
    tone = 'ok';
    title = `Published on ${formatWhen(resultsPublishedAt)}. Students can see their scores.`;
    detail = 'Unpublish hides every published score until you publish again.';
  } else if (afterSubmit) {
    tone = 'ok';
    title = 'Students see scores as soon as they submit.';
    detail = 'Publishing is not used for this setting.';
  }

  const showPublish = canPublish && (held || publishedWaiting);
  const showUnpublish = canPublish && scoreRelease === 'after_publish' && published;
  const publishLabel = publishedWaiting ? 'Publish new results' : 'Publish results';

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <StatusPill value={tone === 'ok' ? 'Scores visible' : 'Scores held'} tone={tone} />
            <p className="text-sm font-medium">{title}</p>
            <p className="text-sm text-muted-foreground">{detail}</p>
            {afterSubmit && settingsHref ? (
              <Link to={settingsHref} className="text-sm font-medium text-primary">
                Change score release
              </Link>
            ) : null}
          </div>
          {showPublish || showUnpublish ? (
            <div className="flex flex-col gap-2 sm:items-end">
              {showPublish ? (
                <Button
                  type="button"
                  disabled={publishing || unpublishing}
                  aria-busy={publishing}
                  onClick={onPublish}
                >
                  {publishLabel}
                </Button>
              ) : null}
              {showUnpublish ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={publishing || unpublishing}
                  aria-busy={unpublishing}
                  onClick={onUnpublish}
                >
                  Unpublish results
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
