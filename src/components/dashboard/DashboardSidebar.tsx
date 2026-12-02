import { useEffect } from 'react';
import { X } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { DASHBOARD_SIDEBAR_GROUPS } from '../../data/dashboardNavigation';
import { Logo } from '../ui/Logo';

interface DashboardSidebarProps {
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

function SidebarNavContent({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="flex h-full flex-col justify-between gap-6 p-4">
      <nav aria-label="Dashboard sidebar" className="flex flex-col gap-6">
        {DASHBOARD_SIDEBAR_GROUPS.map((group) => (
          <div key={group.heading} className="flex flex-col gap-1.5">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.heading}
            </p>
            <ul className="flex flex-col gap-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isLogout = item.label === 'Logout';
                return (
                  <li key={item.label}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={async (event) => {
                        if (isLogout) {
                          event.preventDefault();
                          await signOut();
                          onNavigate?.();
                          navigate('/login', { replace: true });
                          return;
                        }
                        onNavigate?.();
                      }}
                      className={({ isActive }) => {
                        const activeStyle =
                          isActive && !isLogout
                            ? 'border-violet-400/35 bg-gradient-to-r from-violet-600/25 via-purple-600/15 to-indigo-600/15 text-white shadow-[0_8px_24px_-10px_rgba(124,58,237,0.75)]'
                            : isLogout
                              ? 'border-transparent text-rose-300/90 hover:border-rose-400/25 hover:bg-rose-500/10 hover:text-rose-200'
                              : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white';

                        return `flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${activeStyle}`;
                      }}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
        <p className="text-xs font-semibold text-violet-200">
          Student Workspace
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          Authenticated session active via Supabase Auth. Study tools sync as backend modules are added.
        </p>
      </div>
    </div>
  );
}

export function DashboardSidebar({
  isMobileOpen,
  onCloseMobile,
}: DashboardSidebarProps) {
  useEffect(() => {
    if (!isMobileOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileOpen, onCloseMobile]);

  return (
    <>
      <aside className="hidden lg:flex lg:w-68 lg:shrink-0 lg:flex-col border-r border-white/10 bg-[#060a1e]/85 backdrop-blur-xl">
        <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto">
          <SidebarNavContent />
        </div>
      </aside>

      {isMobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile dashboard navigation"
        >
          <div
            className="fixed inset-0 bg-[#030510]/80 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />

          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-white/15 bg-[#070b1f] shadow-[0_24px_80px_-15px_rgba(0,0,0,0.9)]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <Logo
                size="sm"
                to="/dashboard"
                ariaLabel="EduNova AI Dashboard"
                onClick={onCloseMobile}
              />
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close dashboard menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-slate-300 hover:border-violet-400/40 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <SidebarNavContent onNavigate={onCloseMobile} />
          </aside>
        </div>
      )}
    </>
  );
}
