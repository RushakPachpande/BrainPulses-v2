export type ActivityKind = 'assessment' | 'quiz';

export type ParticipantRoundState = 'locked' | 'available' | 'in_progress' | 'completed';

export type ParticipantActivityRound = {
  id: string;
  name: string;
  sortOrder: number;
  instructions?: string | null;
  imageFileId?: string | null;
  durationMinutes: number | null;
  questionCount: number;
  state: ParticipantRoundState;
  openAttemptId: string | null;
  latestResultId: string | null;
  attemptsUsed?: number;
  maxAttempts?: number | null;
  onExit?: 'keep_timer' | 'discard_attempt';
  /** When false, Exit or Back deletes the open attempt instead of counting it. */
  discardUsesAttempt?: boolean;
  /** When false, submitting this round opens the next one without a pass mark. */
  passRequired?: boolean;
  passed?: boolean | null;
  resultPendingPublish?: boolean;
};

export type ParticipantActivity = {
  registrationId: string;
  activityId: string;
  code: string;
  name: string;
  subtitle: string | null;
  kind: ActivityKind;
  status: string;
  durationMinutes: number | null;
  startsAt: string | null;
  endsAt: string | null;
  questionCount: number;
  attemptState: 'not_started' | 'in_progress' | 'submitted';
  /** False when status is not active or outside the start/end window. */
  canAttempt?: boolean;
  attemptBlockedReason?: string | null;
  openAttemptId: string | null;
  latestResultId: string | null;
  latestPercent: number | null;
  attemptsUsed?: number;
  maxAttempts?: number | null;
  extraAttempts?: number;
  canStartAnother?: boolean;
  onExit?: 'keep_timer' | 'discard_attempt';
  /** When false, Exit or Back deletes the open attempt instead of counting it. */
  discardUsesAttempt?: boolean;
  instructions?: string | null;
  imageFileId?: string | null;
  sponsorName?: string | null;
  sponsorImageFileId?: string | null;
  contestName?: string | null;
  contestImageFileId?: string | null;
  rounds?: ParticipantActivityRound[];
};

export type ParticipantResultSummary = {
  id: string;
  activityId: string;
  activityCode: string;
  title: string;
  kind: ActivityKind;
  attemptId: string;
  roundId?: string | null;
  roundName?: string | null;
  score: number | null;
  maxScore: number | null;
  percent: number | null;
  passed: boolean | null;
  releaseStatus: string;
  submittedAt: string;
  durationMinutes: number | null;
};

export type ParticipantResultDetail = {
  id: string;
  title: string;
  kind: ActivityKind;
  activityId: string;
  attemptId: string;
  score: number | null;
  maxScore: number | null;
  percent: number | null;
  passed: boolean | null;
  releaseStatus: string;
  endMessage?: string | null;
  answersVisible?: boolean;
  submittedAt: string;
  questionCount?: number;
  roundId?: string | null;
  attemptsUsed?: number;
  maxAttempts?: number | null;
  extraAttempts?: number;
  review: {
    questionVersionId: string;
    question: string;
    passageText?: string;
    questionImageUrl?: string;
    options: { label: string; body: string; imageUrl?: string; isCorrect?: boolean }[];
    yourAnswer: unknown;
    correct: boolean | null;
    correctLabels: string[];
    explanation: string | null;
  }[];
};

export type AttemptQuestion = {
  questionVersionId: string;
  type: string;
  question: string;
  points: number;
  options: {
    id: string;
    label: string;
    body: string;
    sortOrder: number;
    imageUrl?: string;
  }[];
  passageText?: string;
  questionImageUrl?: string;
};

export type AttemptPresentation = 'one_at_a_time' | 'all_on_page';

export type AttemptState = {
  id: string;
  status: string;
  revision: number;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  activityId: string;
  roundId?: string | null;
  participantId: string;
  activityKind?: string | null;
  softProctoring?: boolean;
  disqualified?: boolean;
  isAuthoritative?: boolean;
  presentation?: AttemptPresentation;
  durationMode?: 'overall' | 'per_question';
  perQuestionSeconds?: number | null;
  allowPrevious?: boolean;
  showQuestionPanel?: boolean;
  /** When true (default), Next/Submit stay disabled until answered. */
  questionsCompulsory?: boolean;
  forwardOnly?: boolean;
  /** Server clock when this payload was built. */
  serverNow?: string;
  onExit?: 'keep_timer' | 'discard_attempt';
  /** When false, Exit or Back deletes the open attempt instead of counting it. */
  discardUsesAttempt?: boolean;
  currentQuestionIndex?: number;
  closedQuestionVersionIds?: string[];
  responses: { questionVersionId: string; answer: unknown; revision: number }[];
};

export type ParticipantProfile = {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string | null;
  course: string | null;
  city: string | null;
  organization: { id: string; name: string; slug: string };
};
