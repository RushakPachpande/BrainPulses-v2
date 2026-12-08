import {
  CircleHelpIcon,
  HandshakeIcon,
  LayoutDashboardIcon,
  ListIcon,
  ScrollTextIcon,
  SlidersHorizontalIcon,
  TrophyIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import type { AuthMembership } from '@/contexts/auth-context';
import { canEditKind, canMutateOrg, canViewKind } from '@/lib/access';

export type NavChildItem = { to: string; label: string; end: boolean };
export type NavGroupItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end: boolean;
  children?: NavChildItem[];
};

const nav: NavGroupItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboardIcon, end: true },
  {
    to: '/participants',
    label: 'Registration Forms',
    icon: UsersIcon,
    end: false,
    children: [
      { to: '/participants', label: 'All Forms', end: true },
      { to: '/participants/forms/new', label: 'Create New Form', end: true },
    ],
  },
  { to: '/sponsors', label: 'Sponsors', icon: HandshakeIcon, end: true },
  { to: '/contests', label: 'Contests', icon: TrophyIcon, end: true },
  {
    to: '/quizzes',
    label: 'Quizzes',
    icon: CircleHelpIcon,
    end: false,
    children: [
      { to: '/quizzes', label: 'All Quizzes', end: true },
      { to: '/quizzes/new', label: 'Create Quiz', end: true },
      { to: '/quizzes/registrations', label: 'Registrations', end: true },
      { to: '/quizzes/reports', label: 'Reports & Results', end: true },
    ],
  },
  {
    to: '/assessments',
    label: 'Assessments',
    icon: ListIcon,
    end: false,
    children: [
      { to: '/assessments', label: 'All Assessments', end: true },
      { to: '/assessments/new', label: 'Create Assessment', end: true },
      { to: '/assessments/registrations', label: 'Registrations', end: true },
      { to: '/assessments/reports', label: 'Reports & Results', end: true },
    ],
  },
  {
    to: '/settings',
    label: 'Settings',
    icon: SlidersHorizontalIcon,
    end: false,
    children: [
      { to: '/settings', label: 'General', end: true },
      { to: '/settings/email-accounts', label: 'Email accounts', end: true },
      { to: '/settings/templates', label: 'Templates', end: true },
      { to: '/users', label: 'Users', end: true },
    ],
  },
];

export function navForRole(role: 'super_admin' | 'admin' | 'audit_admin'): NavGroupItem[] {
  if (role === 'audit_admin') {
    return [
      { to: '/settings/audit-log', label: 'Audit log', icon: ScrollTextIcon, end: false },
      { to: '/settings/audit-admins', label: 'Audit admins', icon: UsersIcon, end: true },
    ];
  }
  return nav;
}

/** Drops a kind the membership cannot see, and create links the membership cannot use. */
export function navForMembership(membership: AuthMembership | null | undefined): NavGroupItem[] {
  const role = membership?.role ?? 'admin';
  if (role === 'audit_admin') return navForRole(role);
  return nav.flatMap((item) => {
    if (item.to === '/quizzes' && !canViewKind(membership, 'quiz')) return [];
    if (item.to === '/assessments' && !canViewKind(membership, 'assessment')) return [];
    if (!item.children) return [item];
    const children = item.children.filter((child) => {
      if (child.to === '/quizzes/new') return canEditKind(membership, 'quiz');
      if (child.to === '/assessments/new') return canEditKind(membership, 'assessment');
      if (child.to === '/participants/forms/new') return canMutateOrg(membership);
      return true;
    });
    return [{ ...item, children }];
  });
}
