import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMockSession,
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

function renderDashboardRoute(initialEntry = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Authenticated Student Dashboard Routes & Protection', () => {
  beforeEach(() => {
    resetMockSupabase(createMockSession());
  });

  it('redirects unauthenticated visitors on /dashboard routes to /login', async () => {
    resetMockSupabase(null);
    renderDashboardRoute('/dashboard');

    expect(
      await screen.findByRole('heading', { level: 1, name: /Welcome Back!/i }),
    ).toBeInTheDocument();
  });

  it('renders authenticated dashboard content sections without public marketing elements', async () => {
    renderDashboardRoute('/dashboard');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Welcome back, Ada!/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Today's Overview/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Study Statistics/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Quick Access Tools/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Study Progress/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /My Courses/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Recent Activities/i }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('progressbar', { name: /Study Progress/i }),
    ).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText(/No courses enrolled yet/i)).toBeInTheDocument();
    expect(screen.getByText(/No recent activities yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });

  it('renders persistent Top Bar (logo, search, notifications, student profile menu) and signs out via Supabase', async () => {
    const user = userEvent.setup();
    renderDashboardRoute('/dashboard');

    await screen.findByRole('heading', {
      level: 1,
      name: /Welcome back, Ada!/i,
    });

    const topBar = screen.getByRole('banner');
    const logoLink = within(topBar).getByRole('link', {
      name: /EduNova AI Dashboard/i,
    });
    expect(logoLink).toHaveAttribute('href', '/dashboard');

    const searchInput = within(topBar).getByPlaceholderText(/Search tools/i);
    await user.type(searchInput, 'Quiz');
    await user.click(
      within(topBar).getByRole('button', { name: /Quiz Generator/i }),
    );
    expect(
      screen.getByRole('heading', { level: 1, name: /^Quiz Generator$/i }),
    ).toBeInTheDocument();

    await user.click(
      within(topBar).getByRole('button', { name: /^Notifications$/i }),
    );
    expect(
      screen.getByRole('region', { name: /Notifications panel/i }),
    ).toHaveTextContent(/No notifications yet/i);

    await user.click(
      within(topBar).getByRole('button', { name: /Student profile menu/i }),
    );
    const profileMenu = screen.getByRole('menu', {
      name: /Student menu options/i,
    });
    expect(within(profileMenu).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(profileMenu).getByText('ada@edunova.ai')).toBeInTheDocument();

    await user.click(
      within(profileMenu).getByRole('menuitem', { name: /Logout/i }),
    );
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Welcome Back!/i }),
    ).toBeInTheDocument();
  });

  it('renders all sidebar groups and links, mobile drawer, and all /dashboard/* routes', async () => {
    const user = userEvent.setup();
    renderDashboardRoute('/dashboard');

    const sidebarNav = await screen.findByRole('navigation', {
      name: /Dashboard sidebar/i,
    });
    expect(within(sidebarNav).getByText('MAIN MENU')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('STUDY TOOLS')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('PERSONAL')).toBeInTheDocument();

    for (const label of [
      'Dashboard',
      'AI Chatbot',
      'PDF Assistant',
      'Notes Generator',
      'Quiz Generator',
      'Coding Assistant',
      'Study Planner',
      'Flashcards',
      'Saved Resources',
      'My Profile',
      'Settings',
      'Logout',
    ]) {
      expect(
        within(sidebarNav).getByRole('link', { name: label }),
      ).toBeInTheDocument();
    }

    await user.click(
      screen.getByRole('button', { name: /Open dashboard menu/i }),
    );
    const drawer = screen.getByRole('dialog', {
      name: /Mobile dashboard navigation/i,
    });
    await user.click(within(drawer).getByRole('link', { name: 'My Profile' }));
    expect(
      screen.queryByRole('dialog', { name: /Mobile dashboard navigation/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: /^My Profile$/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Active Session/i)).toBeInTheDocument();
    expect(screen.getByText(/Email: ada@edunova.ai/i)).toBeInTheDocument();

    const subRoutes: Array<{ path: string; heading: RegExp }> = [
      { path: '/dashboard/chat', heading: /^AI Chatbot$/i },
      { path: '/dashboard/pdf', heading: /^PDF Assistant$/i },
      { path: '/dashboard/notes', heading: /^Notes Generator$/i },
      { path: '/dashboard/quiz', heading: /^Quiz Generator$/i },
      { path: '/dashboard/coding', heading: /^Coding Assistant$/i },
      { path: '/dashboard/planner', heading: /^Study Planner$/i },
      { path: '/dashboard/flashcards', heading: /^Flashcards$/i },
      { path: '/dashboard/saved', heading: /^Saved Resources$/i },
      { path: '/dashboard/settings', heading: /^Settings$/i },
    ];

    for (const route of subRoutes) {
      const { unmount } = renderDashboardRoute(route.path);
      expect(
        await screen.findByRole('heading', { level: 1, name: route.heading }),
      ).toBeInTheDocument();
      unmount();
    }
  });
});
