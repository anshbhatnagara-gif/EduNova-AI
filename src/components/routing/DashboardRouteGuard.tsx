import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

interface DashboardRouteGuardProps {
  children: ReactNode;
}

export function DashboardRouteGuard({ children }: DashboardRouteGuardProps) {
  const { session, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#050816] text-slate-200">
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-6 py-4 backdrop-blur-xl"
        >
          <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
          <span className="text-sm font-medium">Verifying your session...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
