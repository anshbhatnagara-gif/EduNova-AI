import type { Session, User } from '@supabase/supabase-js';
import { vi } from 'vitest';

export function createMockUser(overrides?: Partial<User>): User {
  return {
    id: 'user-123',
    app_metadata: {},
    user_metadata: { full_name: 'Ada Lovelace' },
    aud: 'authenticated',
    created_at: '2026-11-29T00:00:00Z',
    email: 'ada@edunova.ai',
    ...overrides,
  } as User;
}

export function createMockSession(user: User = createMockUser()): Session {
  return {
    access_token: 'mock-access-token',
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  } as Session;
}

export const mockSupabaseAuth = {
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOAuth: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
};

export function resetMockSupabase(session: Session | null = null) {
  vi.clearAllMocks();
  mockSupabaseAuth.getSession.mockResolvedValue({
    data: { session },
    error: null,
  });
  mockSupabaseAuth.signInWithOAuth.mockResolvedValue({
    data: { provider: 'google', url: 'https://accounts.google.com/o/oauth2/auth' },
    error: null,
  });
  mockSupabaseAuth.onAuthStateChange.mockImplementation(() => ({
    data: {
      subscription: {
        unsubscribe: vi.fn(),
      },
    },
  }));
  mockSupabaseAuth.signOut.mockResolvedValue({ error: null });
}
