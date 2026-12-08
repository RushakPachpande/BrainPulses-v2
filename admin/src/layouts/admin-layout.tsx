import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router';
import {
  ChevronDownIcon,
  CircleHelpIcon,
  HandshakeIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  ListIcon,
  LogOutIcon,
  SlidersHorizontalIcon,
  TrophyIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmProvider } from '@/components/confirm-dialog';
import { useConfirm } from '@/components/use-confirm';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/theme-toggle';
import { ApiError } from '@/lib/api-client';
import { ChangePasswordDialog } from '@/pages/change-password-dialog';
import { changeOwnPassword } from '@/services';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { PageHeaderProvider } from '@/contexts/page-header';
import { usePageHeader } from '@/contexts/use-page-header';
import { resolvePageMeta } from '@/routes/meta';

type NavLinkItem = { to: string; label: string; icon: LucideIcon; end: boolean };
type NavChildItem = { to: string; label: string; end: boolean };
type NavGroupItem = NavLinkItem & { children?: NavChildItem[] };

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
      { to: '/settings/audit-log', label: 'Audit log', end: false },
    ],
  },
];

/** Prefer the longest matching sibling so `/quizzes/new` does not light up “All Quizzes”. */
function isNavChildActive(
  pathname: string,
  child: NavChildItem,
  parentTo: string,
  siblings: NavChildItem[],
): boolean {
  if (pathname === child.to) return true;
  if (
    child.to === '/assessments/reports' &&
    /^\/assessments\/[^/]+\/rounds\/[^/]+\/results$/.test(pathname)
  ) {
    return true;
  }
  if (child.to === '/quizzes/reports' && /^\/quizzes\/[^/]+\/results$/.test(pathname)) {
    return true;
  }
  if (
    child.to === '/assessments' &&
    /^\/assessments\/[^/]+\/rounds\/[^/]+\/results$/.test(pathname)
  ) {
    return false;
  }
  if (child.to === '/quizzes' && /^\/quizzes\/[^/]+\/results$/.test(pathname)) {
    return false;
  }

  const underChild = pathname.startsWith(`${child.to}/`);
  const underParent = pathname.startsWith(`${parentTo}/`);
  if (child.to === parentTo) {
    // Group index (“All …”): exact, or any nested path not claimed by a sibling.
    if (!underParent) return false;
    return !siblings.some(
      (sibling) =>
        sibling.to !== child.to &&
        (pathname === sibling.to || pathname.startsWith(`${sibling.to}/`)),
    );
  }

  if (!underChild) return false;
  return !siblings.some(
    (sibling) =>
      sibling.to !== child.to &&
      sibling.to.length > child.to.length &&
      (pathname === sibling.to || pathname.startsWith(`${sibling.to}/`)),
  );
}

const crumbHrefs: Record<string, string> = {
  BrainPulses: '/dashboard',
  Assessment: '/assessments',
  Quiz: '/quizzes',
  Settings: '/settings',
};

function NavItem({ item, pathname }: { item: NavGroupItem; pathname: string }) {
  const { to, label, icon: Icon, end, children } = item;
  const match = useMatch({ path: to, end });
  const childActive = Boolean(
    children?.some((child) => isNavChildActive(pathname, child, to, children)),
  );
  const groupIsActive = Boolean(match) || childActive;
  const [expanded, setExpanded] = useState(groupIsActive);
  const submenuId = `${to.replace(/\W+/g, '-')}-submenu`;

  useEffect(() => {
    if (groupIsActive) setExpanded(true);
  }, [groupIsActive]);

  if (!children) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          isActive={Boolean(match)}
          tooltip={label}
          className="h-auto min-h-(--control-h) gap-3 px-3 font-medium group-data-[collapsible=icon]:min-h-8 group-data-[collapsible=icon]:px-2"
        >
          <NavLink to={to} end={end}>
            <Icon />
            <span>{label}</span>
          </NavLink>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        type="button"
        isActive={groupIsActive}
        tooltip={label}
        aria-expanded={expanded}
        aria-controls={submenuId}
        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${label} submenu`}
        onClick={() => setExpanded((value) => !value)}
        className="h-auto min-h-(--control-h) gap-3 px-3 font-medium group-data-[collapsible=icon]:min-h-8 group-data-[collapsible=icon]:px-2"
      >
        <Icon />
        <span className="flex-1 text-left">{label}</span>
        <ChevronDownIcon
          aria-hidden
          className={`ml-auto size-4 shrink-0 transition-transform duration-200 ease-out group-data-[collapsible=icon]:hidden ${expanded ? 'rotate-180' : ''}`}
        />
      </SidebarMenuButton>
      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out group-data-[collapsible=icon]:hidden ${expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
        aria-hidden={!expanded}
      >
        <div className="min-h-0 overflow-hidden">
          <SidebarMenuSub
            id={submenuId}
            className="mt-1 gap-0.5 border-sidebar-border/80 py-1 pl-3.5"
          >
            {children.map((child) => {
              const active = isNavChildActive(pathname, child, to, children);
              return (
                <SidebarMenuSubItem key={child.to}>
                  <SidebarMenuSubButton
                    asChild
                    isActive={active}
                    size="md"
                    className="h-auto min-h-9 px-2.5 py-2 text-[0.8125rem] font-normal text-sidebar-foreground/90"
                  >
                    <Link
                      to={child.to}
                      tabIndex={expanded ? undefined : -1}
                      aria-current={active ? 'page' : undefined}
                    >
                      <span>{child.label}</span>
                    </Link>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              );
            })}
          </SidebarMenuSub>
        </div>
      </div>
    </SidebarMenuItem>
  );
}

function PageHeader({
  title,
  description,
  crumbs,
}: {
  title: string;
  description?: string;
  crumbs: string[];
}) {
  const { actions } = usePageHeader();

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Breadcrumb>
        <BreadcrumbList>
          {crumbs.map((crumb, index) => {
            const href = crumbHrefs[crumb];
            const current = index === crumbs.length - 1;
            return (
              <Fragment key={`${crumb}-${index}`}>
                {index > 0 ? <BreadcrumbSeparator /> : null}
                <BreadcrumbItem>
                  {current || !href ? (
                    <BreadcrumbPage>{crumb}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <NavLink to={href} end>
                        {crumb}
                      </NavLink>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </Fragment>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="page-title truncate font-bold">{title}</h1>
          {description ? (
            <p className="page-subtitle mt-1 text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:shrink-0">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}

function SignOutButton() {
  const auth = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Sign out"
      title="Sign out"
      onClick={() => {
        void (async () => {
          const ok = await confirm({
            title: 'Sign out?',
            description: 'You will need to sign in again to continue.',
            confirmLabel: 'Sign out',
            destructive: true,
          });
          if (!ok) return;
          await auth.signOut();
          void navigate('/login', { replace: true });
        })();
      }}
    >
      <LogOutIcon />
    </Button>
  );
}

function ChangePasswordButton() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  if (auth.status !== 'authenticated' || auth.membership.role !== 'super_admin') {
    return null;
  }

  if (auth.user.mustChangePassword) {
    return null;
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Change password"
        title="Change password"
        onClick={() => setOpen(true)}
      >
        <KeyRoundIcon />
      </Button>
      <ChangePasswordDialog
        open={open}
        saving={saving}
        onOpenChange={(next) => {
          if (!saving) setOpen(next);
        }}
        onSubmit={async (payload) => {
          setSaving(true);
          try {
            const result = await changeOwnPassword(payload);
            setOpen(false);
            if (result.status === 'authenticated') {
              auth.acceptSession({
                accessToken: result.session.accessToken,
                user: result.session.user,
                organization: result.session.organization,
                membership: {
                  id: result.session.membership.id,
                  role: result.session.membership.role as 'super_admin' | 'admin',
                  assessmentAccess: result.session.membership.assessmentAccess,
                  quizAccess: result.session.membership.quizAccess,
                },
              });
              toast.success('Password updated.');
              return;
            }
            await auth.signOut();
            toast.success('Password updated. Sign in with your new password.');
            void navigate('/login', { replace: true });
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : 'Could not change password.');
          } finally {
            setSaving(false);
          }
        }}
      />
    </>
  );
}

export function AdminLayout() {
  const auth = useAuth();
  const { pathname } = useLocation();
  const meta = resolvePageMeta(pathname);
  const crumbs = meta.crumb.split(' / ');
  const userName = auth.status === 'authenticated' ? auth.user.name : 'Admin';
  const userRole =
    auth.status === 'authenticated'
      ? auth.membership.role === 'super_admin'
        ? 'Super Admin'
        : 'Admin'
      : 'Administrator';
  const userInitials = userName
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    document.title = `${meta.title} · BrainPulses Admin`;
  }, [meta.title]);

  useEffect(() => {
    const main = document.getElementById('main');
    if (main instanceof HTMLElement && document.activeElement !== main) {
      main.focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <ConfirmProvider>
      <SidebarProvider
        style={
          {
            '--sidebar-width': '16rem',
            '--sidebar-width-icon': '76px',
          } as CSSProperties
        }
      >
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <Sidebar collapsible="icon">
          <SidebarHeader className="min-h-18 justify-center border-b border-sidebar-border group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
            <SidebarMenu className="group-data-[collapsible=icon]:w-auto group-data-[collapsible=icon]:items-center">
              <SidebarMenuItem>
                <SidebarMenuButton asChild size="lg" tooltip="BrainPulses">
                  <NavLink to="/dashboard" className="text-foreground">
                    <img src="/brand.svg" alt="" className="size-8 shrink-0" />
                    <span className="text-base font-semibold group-data-[collapsible=icon]:hidden">
                      BrainPulses
                    </span>
                  </NavLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu className="gap-2 group-data-[collapsible=icon]:items-center">
                  {nav.map((item) => {
                    const visible =
                      auth.status === 'authenticated' && auth.membership.role === 'super_admin'
                        ? item
                        : item.to === '/settings'
                          ? {
                              ...item,
                              children: item.children?.filter(
                                (child) => child.to !== '/settings/audit-log',
                              ),
                            }
                          : item;
                    return <NavItem key={item.to} item={visible} pathname={pathname} />;
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="border-t border-sidebar-border group-data-[collapsible=icon]:items-center">
            <div className="flex w-full items-center gap-2 group-data-[collapsible=icon]:w-auto group-data-[collapsible=icon]:justify-center">
              <Avatar>
                <AvatarFallback>{userInitials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                <div className="truncate text-sm font-medium text-foreground">{userName}</div>
                <div className="truncate text-xs text-muted-foreground">{userRole}</div>
              </div>
              <div className="flex items-center gap-1 group-data-[collapsible=icon]:hidden">
                <ChangePasswordButton />
              </div>
            </div>
          </SidebarFooter>
        </Sidebar>
        <PageHeaderProvider>
          <SidebarInset id="main" tabIndex={-1} className="min-w-0 overflow-x-hidden">
            <header className="sticky top-0 z-20 flex min-h-18 min-w-0 items-center gap-2 border-b bg-card px-3.5 md:gap-4 md:px-7">
              <SidebarTrigger />
              <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
                <ThemeToggle />
                <SignOutButton />
              </div>
            </header>
            <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-1 flex-col gap-4 px-3.5 py-4 md:px-7 md:py-7">
              <PageHeader title={meta.title} description={meta.description} crumbs={crumbs} />
              <Outlet />
            </div>
            <footer className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t px-5 py-3.5 text-xs text-muted-foreground md:px-7">
              <span>© 2026 BrainPulses</span>
              <span>Learn steadily. Grow confidently.</span>
            </footer>
          </SidebarInset>
        </PageHeaderProvider>
      </SidebarProvider>
    </ConfirmProvider>
  );
}
