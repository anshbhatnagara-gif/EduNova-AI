import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  Bookmark,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { DASHBOARD_SIDEBAR_GROUPS } from '../../data/dashboardNavigation';
import { getUserFullName } from '../../utils/userDisplay';
import { Logo } from '../ui/Logo';
import { DashboardSidebar } from './DashboardSidebar';

const ROUTE_LABELS: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/dashboard/chat': 'AI Chatbot',
  '/dashboard/pdf': 'PDF Assistant',
  '/dashboard/notes': 'Notes Generator',
  '/dashboard/quiz': 'Quiz Generator',
  '/dashboard/coding': 'Coding Assistant',
  '/dashboard/planner': 'Study Planner',
  '/dashboard/flashcards': 'Flashcards',
  '/dashboard/saved': 'Saved Resources',
  '/dashboard/profile': 'My Profile',
  '/dashboard/settings': 'Settings',
};

interface DashboardLayoutProps {
  sectionLabel?: string;
  children?: ReactNode;
}

export function DashboardLayout({
  sectionLabel,
  children,
}: DashboardLayoutProps) {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const notificationsRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const fullName = getUserFullName(user);
  const studentDisplayName =
    fullName ?? user?.email?.split('@')[0] ?? 'Student';
  const studentEmail = user?.email ?? 'Authenticated account';

  const activeLabel =
    sectionLabel ?? ROUTE_LABELS[location.pathname] ?? 'Dashboard';

  const searchableRoutes = useMemo(
    () =>
      DASHBOARD_SIDEBAR_GROUPS.flatMap((group) =>
        group.items
          .filter((item) => item.label !== 'Logout')
          .map((item) => ({ ...item, group: group.heading })),
      ),
    [],
  );

  const filteredRoutes = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return [];
    return searchableRoutes.filter(
      (item) =>
        item.label.toLowerCase().includes(trimmed) ||
        item.group.toLowerCase().includes(trimmed),
    );
  }, [searchQuery, searchableRoutes]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(target)
      ) {
        setNotificationsOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchFocused(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
        setProfileMenuOpen(false);
        setSearchFocused(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-clip bg-[#050816] text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="bg-subtle-grid absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_80%)]" />
        <div className="absolute -top-32 right-0 h-[28rem] w-[28rem] rounded-full bg-violet-600/18 blur-[120px]" />
        <div className="absolute bottom-0 left-1/4 h-[22rem] w-[22rem] rounded-full bg-indigo-600/14 blur-[110px]" />
      </div>

      {/* Persistent Authenticated Application Top Bar */}
      <header className="sticky top-0 z-40 flex h-16 w-full items-center justify-between gap-3 border-b border-white/10 bg-[#050816]/85 px-4 backdrop-blur-xl sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open dashboard menu"
            aria-expanded={mobileDrawerOpen}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-200 transition-colors hover:border-violet-400/35 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Logo
            size="sm"
            to="/dashboard"
            ariaLabel="EduNova AI Dashboard"
          />

          <span className="hidden md:inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-slate-300">
            {activeLabel}
          </span>
        </div>

        {/* Workspace Search */}
        <div
          ref={searchRef}
          className="relative hidden sm:block w-full max-w-xs md:max-w-sm"
        >
          <label htmlFor="dashboard-topbar-search" className="sr-only">
            Search dashboard tools
          </label>
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              id="dashboard-topbar-search"
              type="search"
              placeholder="Search tools (e.g., Chatbot, PDF, Quiz)..."
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSearchFocused(true);
              }}
              className="w-full rounded-xl border border-white/12 bg-white/[0.04] py-2 pr-3 pl-9 text-xs sm:text-sm text-white placeholder:text-slate-400 transition-colors focus:border-violet-400/50 focus:bg-[#090e26] focus:outline-none focus:ring-2 focus:ring-violet-400/25"
            />
          </div>

          {searchFocused && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-white/15 bg-[#090e26]/95 p-1.5 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.9)] backdrop-blur-xl">
              {filteredRoutes.length > 0 ? (
                <ul className="flex flex-col gap-0.5">
                  {filteredRoutes.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSearchFocused(false);
                            navigate(item.to);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-violet-500/20 hover:text-white cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="h-3.5 w-3.5 text-violet-300" />
                            <span className="font-medium">{item.label}</span>
                          </span>
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            {item.group}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-3 py-2.5 text-xs text-slate-400">
                  No matching tool found.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Notifications & Student Profile Menu */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div ref={notificationsRef} className="relative">
            <button
              type="button"
              aria-label="Notifications"
              aria-expanded={notificationsOpen}
              onClick={() => {
                setNotificationsOpen((prev) => !prev);
                setProfileMenuOpen(false);
              }}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-slate-200 transition-colors hover:border-violet-400/35 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 cursor-pointer"
            >
              <Bell className="h-4 w-4" />
            </button>

            {notificationsOpen && (
              <div
                role="region"
                aria-label="Notifications panel"
                className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-white/15 bg-[#090e26]/95 p-4 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.9)] backdrop-blur-xl"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-white">
                    Notifications
                  </p>
                  <span className="text-[11px] text-slate-400">0 unread</span>
                </div>
                <div className="py-5 text-center">
                  <p className="text-sm font-medium text-slate-200">
                    No notifications yet
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Study reminders and activity alerts will appear here once backend sync is enabled.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div ref={profileMenuRef} className="relative">
            <button
              type="button"
              aria-label="Student profile menu"
              aria-expanded={profileMenuOpen}
              onClick={() => {
                setProfileMenuOpen((prev) => !prev);
                setNotificationsOpen(false);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 sm:px-3 text-xs font-medium text-slate-200 transition-colors hover:border-violet-400/35 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 cursor-pointer"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-violet-500/20 text-violet-200">
                <User className="h-3.5 w-3.5" />
              </span>
              <span className="hidden md:inline max-w-[140px] truncate">
                {studentDisplayName}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {profileMenuOpen && (
              <div
                role="menu"
                aria-label="Student menu options"
                className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-white/15 bg-[#090e26]/95 p-2 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.9)] backdrop-blur-xl"
              >
                <div className="border-b border-white/10 px-3 py-2.5">
                  <p className="truncate text-xs font-semibold text-white">
                    {studentDisplayName}
                  </p>
                  <p className="truncate text-[11px] text-slate-400">
                    {studentEmail}
                  </p>
                </div>

                <div className="mt-1 flex flex-col gap-0.5">
                  <Link
                    to="/dashboard/profile"
                    role="menuitem"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.07] hover:text-white"
                  >
                    <User className="h-3.5 w-3.5 text-violet-300" />
                    <span>My Profile</span>
                  </Link>
                  <Link
                    to="/dashboard/saved"
                    role="menuitem"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.07] hover:text-white"
                  >
                    <Bookmark className="h-3.5 w-3.5 text-violet-300" />
                    <span>Saved Resources</span>
                  </Link>
                  <Link
                    to="/dashboard/settings"
                    role="menuitem"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.07] hover:text-white"
                  >
                    <Settings className="h-3.5 w-3.5 text-violet-300" />
                    <span>Settings</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="mt-1 flex w-full items-center gap-2.5 rounded-xl border-t border-white/10 px-3 py-2 pt-2.5 text-left text-xs font-medium text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Logout</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="relative z-10 flex min-w-0 flex-1">
        <DashboardSidebar
          isMobileOpen={mobileDrawerOpen}
          onCloseMobile={() => setMobileDrawerOpen(false)}
        />

        <main className="flex-1 min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 sm:gap-8">
            {children ?? <Outlet />}
          </div>
        </main>
      </div>
    </div>
  );
}
