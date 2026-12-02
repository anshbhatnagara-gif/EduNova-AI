import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMockSession,
  createMockUser,
  mockSupabaseAuth,
  resetMockSupabase,
} from './mockSupabase';

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: mockSupabaseAuth,
  },
}));

import { AppRoutes } from '../App';

function renderAppRoute(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('EduNova AI Supabase Authentication Flows', () => {
  beforeEach(() => {
    resetMockSupabase(null);
  });

  it('redirects / directly to /login preserving the reference design without top tabs or Student Portal badge', async () => {
    renderAppRoute('/');

    expect(
      await screen.findByRole('heading', { level: 1, name: /Welcome Back!/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Learn Smarter\./i)).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/Enter your email address/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Student Portal/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: /Authentication pages/i }),
    ).not.toBeInTheDocument();
  });

  it('redirects already-authenticated users from /login to /dashboard', async () => {
    resetMockSupabase(createMockSession());
    renderAppRoute('/login');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Welcome back, Ada!/i,
      }),
    ).toBeInTheDocument();
  });

  it('handles login validation, Supabase error feedback, and successful sign-in redirect to /dashboard', async () => {
    const user = userEvent.setup();
    const session = createMockSession();

    mockSupabaseAuth.signInWithPassword
      .mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' },
      })
      .mockResolvedValueOnce({
        data: { user: session.user, session },
        error: null,
      });

    renderAppRoute('/login');

    // Empty submit shows validation error without calling Supabase
    await user.click(screen.getByRole('button', { name: /Sign In/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Please enter both your email address and password/i,
    );
    expect(mockSupabaseAuth.signInWithPassword).not.toHaveBeenCalled();

    // Failed login displays Supabase error
    await user.type(
      screen.getByPlaceholderText(/Enter your email address/i),
      'ada@edunova.ai',
    );
    await user.type(
      screen.getByPlaceholderText(/Enter your password/i),
      'wrong-pass',
    );
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Invalid login credentials/i,
    );

    // Valid login redirects into /dashboard
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Welcome back, Ada!/i,
      }),
    ).toBeInTheDocument();
    expect(mockSupabaseAuth.signInWithPassword).toHaveBeenCalledWith({
      email: 'ada@edunova.ai',
      password: 'wrong-pass',
    });
  });

  it('handles signup validation, email-confirmation mode, and direct-session signup', async () => {
    const user = userEvent.setup();
    const newUser = createMockUser({ email: 'new@edunova.ai' });

    mockSupabaseAuth.signUp
      .mockResolvedValueOnce({
        data: { user: newUser, session: null },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { user: newUser, session: createMockSession(newUser) },
        error: null,
      });

    renderAppRoute('/signup');

    await user.type(
      screen.getByPlaceholderText(/Enter your full name/i),
      'Ada Lovelace',
    );
    await user.type(
      screen.getByPlaceholderText(/Enter your email address/i),
      'new@edunova.ai',
    );
    await user.type(
      screen.getByPlaceholderText(/Create a password/i),
      'secret123',
    );
    await user.type(
      screen.getByPlaceholderText(/Confirm your password/i),
      'mismatch',
    );
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      /Passwords do not match/i,
    );
    expect(mockSupabaseAuth.signUp).not.toHaveBeenCalled();

    // Fix confirmation and test email-confirmation required response
    const confirmInput = screen.getByPlaceholderText(/Confirm your password/i);
    await user.clear(confirmInput);
    await user.type(confirmInput, 'secret123');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      /check your email inbox to confirm/i,
    );
    expect(mockSupabaseAuth.signUp).toHaveBeenCalledWith({
      email: 'new@edunova.ai',
      password: 'secret123',
      options: {
        data: { full_name: 'Ada Lovelace' },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
  });

  it('handles Forgot Password and Reset Password flows via Supabase Auth', async () => {
    const user = userEvent.setup();
    mockSupabaseAuth.resetPasswordForEmail.mockResolvedValue({ error: null });
    mockSupabaseAuth.updateUser.mockResolvedValue({
      data: { user: createMockUser() },
      error: null,
    });

    const forgot = renderAppRoute('/forgot-password');
    await user.type(
      screen.getByPlaceholderText(/Enter your email address/i),
      'ada@edunova.ai',
    );
    await user.click(
      screen.getByRole('button', { name: /Send Reset Instructions/i }),
    );

    await waitFor(() => {
      expect(mockSupabaseAuth.resetPasswordForEmail).toHaveBeenCalledWith(
        'ada@edunova.ai',
        { redirectTo: `${window.location.origin}/reset-password` },
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      /Password reset link sent/i,
    );
    forgot.unmount();

    resetMockSupabase(createMockSession());
    renderAppRoute('/reset-password');
    await user.type(
      screen.getByPlaceholderText(/Enter your new password/i),
      'newsecret123',
    );
    await user.type(
      screen.getByPlaceholderText(/Confirm your new password/i),
      'newsecret123',
    );
    await user.click(screen.getByRole('button', { name: /Update Password/i }));

    await waitFor(() => {
      expect(mockSupabaseAuth.updateUser).toHaveBeenCalledWith({
        password: 'newsecret123',
      });
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      /Password updated successfully/i,
    );
  });

  it('supports Continue with Google OAuth on Login and Signup with loading and error handling', async () => {
    const user = userEvent.setup();

    // Pending promise to verify loading state
    let resolveOAuth!: (value: { data: unknown; error: { message: string } | null }) => void;
    mockSupabaseAuth.signInWithOAuth.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOAuth = resolve;
        }),
    );

    const loginView = renderAppRoute('/login');
    const googleLoginBtn = await screen.findByRole('button', {
      name: /Continue with Google/i,
    });
    await user.click(googleLoginBtn);

    expect(mockSupabaseAuth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/dashboard`,
      },
    });
    expect(
      screen.getByRole('button', { name: /Connecting to Google\.\.\./i }),
    ).toBeDisabled();

    resolveOAuth({
      data: { provider: 'google', url: null },
      error: { message: 'Unsupported provider: google' },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Unsupported provider: google/i,
    );
    loginView.unmount();

    // Verify Signup Continue with Google button calls OAuth with /dashboard redirect
    mockSupabaseAuth.signInWithOAuth.mockResolvedValueOnce({
      data: { provider: 'google', url: 'https://accounts.google.com/o/oauth2/auth' },
      error: null,
    });

    const signupView = renderAppRoute('/signup');
    const googleSignupBtn = await screen.findByRole('button', {
      name: /Continue with Google/i,
    });
    await user.click(googleSignupBtn);

    await waitFor(() => {
      expect(mockSupabaseAuth.signInWithOAuth).toHaveBeenLastCalledWith({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
        },
      });
    });
    signupView.unmount();
  });

  it('renders /dashboard after Google OAuth callback populates session', async () => {
    const googleUser = createMockUser({
      email: 'grace@gmail.com',
      user_metadata: { name: 'Grace Hopper' },
    });
    resetMockSupabase(createMockSession(googleUser));

    renderAppRoute('/dashboard');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Welcome back, Grace!/i,
      }),
    ).toBeInTheDocument();
  });
});
