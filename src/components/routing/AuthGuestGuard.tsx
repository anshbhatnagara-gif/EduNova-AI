import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

interface AuthGuestGuardProps {
  children: ReactNode;
}

export function AuthGuestGuard({ children }: AuthGuestGuardProps) {
  const { session, isLoading, isPasswordRecovery } = useAuth();

  if (isPasswordRecovery) {
    return <Navigate to="/reset-password" replace />;
  }

  if (!isLoading && session) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}
