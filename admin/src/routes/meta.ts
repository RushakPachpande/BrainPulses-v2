export type PageMeta = {
  title: string;
  crumb: string;
  description?: string;
};

export const pageMeta: Record<string, PageMeta> = {
  '/dashboard': { crumb: 'BrainPulses / Dashboard', title: 'Admin Dashboard' },
  '/participants': {
    crumb: 'BrainPulses / Registration Forms',
    title: 'Registration Forms',
    description:
      'Registration forms for each contest. Open a form to see who registered and which activities they receive.',
  },
  '/participants/forms/new': {
    crumb: 'BrainPulses / Registration Forms / Create registration form',
    title: 'Create registration form',
  },
  '/sponsors': {
    crumb: 'BrainPulses / Sponsors',
    title: 'Sponsors',
    description: 'Manage sponsors used by quizzes.',
  },
  '/contests': {
    crumb: 'BrainPulses / Contests',
    title: 'Contests',
    description: 'Manage contests and the sponsor each one belongs to.',
  },
  '/users': {
    crumb: 'BrainPulses / Settings / Users',
    title: 'User Management',
    description: 'Manage admin users, roles, and access to assessments and quizzes.',
  },
  '/change-password': {
    crumb: 'BrainPulses / Change password',
    title: 'Change password',
    description: 'Choose a new password before continuing.',
  },
  '/assessments': {
    crumb: 'BrainPulses / Assessment',
    title: 'Assessments',
    description: 'Create and manage assessments, track participation, and monitor performance.',
  },
  '/assessments/new': {
    crumb: 'BrainPulses / Assessment / Create Assessment',
    title: 'Create Assessment',
  },
  '/assessments/registrations': {
    crumb: 'BrainPulses / Assessment / Registrations',
    title: 'Registrations & Participant Data',
    description: 'View all participant registrations and assessment status.',
  },
  '/assessments/reports': {
    crumb: 'BrainPulses / Assessment / Reports',
    title: 'Assessment Reports & Results',
    description: 'One row per assessment. Open a round to review participants and publish scores.',
  },
  '/quizzes': {
    crumb: 'BrainPulses / Quiz',
    title: 'Quizzes',
    description: 'Create and manage quizzes, track participation, and monitor performance.',
  },
  '/quizzes/new': { crumb: 'BrainPulses / Quiz / Create Quiz', title: 'Create Quiz' },
  '/quizzes/registrations': {
    crumb: 'BrainPulses / Quiz / Registrations',
    title: 'Registrations & Participant Data',
    description: 'View all participant registrations and quiz attempt status.',
  },
  '/quizzes/reports': {
    crumb: 'BrainPulses / Quiz / Reports',
    title: 'Quiz Reports & Results',
    description: 'One row per quiz. Open a quiz to review participants and publish scores.',
  },
  '/settings': { crumb: 'BrainPulses / Settings / General Settings', title: 'General Settings' },
  '/settings/email-accounts': {
    crumb: 'BrainPulses / Settings / Email accounts',
    title: 'Email accounts',
    description: 'Mailboxes BrainPulses can send registration emails from.',
  },
  '/settings/templates': {
    crumb: 'BrainPulses / Settings / Templates',
    title: 'Email templates',
    description: 'HTML email templates with variables for registration messages.',
  },
  '/settings/audit-admins': {
    crumb: 'BrainPulses / Audit admins',
    title: 'Audit admins',
    description: 'Accounts that can review this organization’s audit log.',
  },
  '/settings/audit-log': {
    crumb: 'BrainPulses / Settings / Audit log',
    title: 'Audit log',
    description: 'Admin and super admin actions for this organization. Entries cannot be deleted.',
  },
};

export function resolvePageMeta(pathname: string): PageMeta {
  if (pageMeta[pathname]) return pageMeta[pathname]!;
  const formEdit = pathname.match(/^\/participants\/forms\/([^/]+)\/edit$/);
  if (formEdit) {
    return {
      crumb: 'BrainPulses / Registration Forms / Edit registration form',
      title: 'Edit registration form',
    };
  }
  const formView = pathname.match(/^\/participants\/forms\/([^/]+)$/);
  if (formView && formView[1] !== 'new') {
    return {
      crumb: 'BrainPulses / Registration Forms / Registration form',
      title: 'Registration form',
    };
  }
  const activityEdit = pathname.match(/^\/(assessments|quizzes)\/([^/]+)\/edit$/);
  if (activityEdit && !['banks', 'registrations', 'reports', 'new'].includes(activityEdit[2]!)) {
    const kind = activityEdit[1] === 'quizzes' ? 'Quiz' : 'Assessment';
    return {
      crumb: `BrainPulses / ${kind} / Edit`,
      title: `Edit ${kind}`,
    };
  }
  const activityView = pathname.match(/^\/(assessments|quizzes)\/([^/]+)$/);
  if (activityView && !['banks', 'registrations', 'reports', 'new'].includes(activityView[2]!)) {
    const kind = activityView[1] === 'quizzes' ? 'Quiz' : 'Assessment';
    return { crumb: `BrainPulses / ${kind} / View`, title: `View ${kind}` };
  }
  if (/^\/(assessments|quizzes)\/banks\/[^/]+\/edit$/.test(pathname)) {
    return { crumb: 'BrainPulses / Question Banks / Edit', title: 'Edit Question Bank' };
  }
  if (/^\/(assessments|quizzes)\/banks\/[^/]+$/.test(pathname)) {
    return { crumb: 'BrainPulses / Question Banks / View', title: 'View Question Bank' };
  }
  if (/^\/(assessments|quizzes)\/registrations\/[^/]+\/edit$/.test(pathname)) {
    return { crumb: 'BrainPulses / Registrations / Edit', title: 'Edit Registration' };
  }
  if (/^\/(assessments|quizzes)\/registrations\/[^/]+$/.test(pathname)) {
    return { crumb: 'BrainPulses / Registrations / View', title: 'View Registration' };
  }
  if (/^\/assessments\/[^/]+\/rounds\/[^/]+\/results$/.test(pathname)) {
    return {
      crumb: 'BrainPulses / Assessment / Reports / Round',
      title: 'Round results',
      description: 'Participants on this round, and the only place these scores are published.',
    };
  }
  if (/^\/quizzes\/[^/]+\/results$/.test(pathname)) {
    return {
      crumb: 'BrainPulses / Quiz / Reports / Results',
      title: 'Quiz results',
      description: 'Participants on this quiz, and the only place these scores are published.',
    };
  }
  if (/^\/(assessments|quizzes)\/reports\/[^/]+$/.test(pathname)) {
    return { crumb: 'BrainPulses / Reports / Result', title: 'View Result' };
  }
  if (/^\/settings\/audit-log\/[^/]+$/.test(pathname)) {
    return {
      crumb: 'BrainPulses / Settings / Audit log / Event',
      title: 'Audit event',
      description: 'Who changed what, and whether that change can be rolled back.',
    };
  }
  return pageMeta['/dashboard']!;
}
