import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('AI Chatbot Frontend Dual AI Integration', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetMockSupabase(createMockSession());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('sends prompts with conversation history, provider choice, language, and displays loading, fallback, and errors', async () => {
    const user = userEvent.setup();

    let resolveFirst!: (res: Response) => void;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            reply: 'यह द्विआधारी खोज (Binary Search) का चरण-दर-चरण विवरण है।',
            providerUsed: 'groq',
            primaryProvider: 'gemini',
            fallbackUsed: true,
            routingReason: 'Fallback active',
            model: 'openai/gpt-oss-20b',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: 'Both AI providers failed.' }),
          { status: 502, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    globalThis.fetch = fetchMock as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/dashboard/chat']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const input = await screen.findByPlaceholderText(
      /Ask anything in English or Hindi/i,
    );
    await user.type(input, 'What is photosynthesis?');
    await user.click(screen.getByRole('button', { name: /^Send$/i }));

    expect(
      screen.getByText(/Thinking with EduNova Dual AI\.\.\./i),
    ).toBeInTheDocument();

    resolveFirst(
      new Response(
        JSON.stringify({
          reply: 'Photosynthesis converts sunlight into chemical energy.',
          providerUsed: 'groq',
          primaryProvider: 'groq',
          fallbackUsed: false,
          routingReason: 'Smart routing chose Groq.',
          model: 'openai/gpt-oss-20b',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    expect(
      await screen.findByText(
        /Photosynthesis converts sunlight into chemical energy\./i,
      ),
    ).toBeInTheDocument();

    // Switch provider to Gemini and language to Hindi, then send follow-up
    await user.click(screen.getByRole('button', { name: /^Gemini$/i }));
    await user.click(screen.getByRole('button', { name: /हिंदी \(Hindi\)/i }));
    await user.type(input, 'अब इसे हिंदी में समझाओ');
    await user.click(screen.getByRole('button', { name: /^Send$/i }));

    expect(
      await screen.findByText(/द्विआधारी खोज \(Binary Search\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Auto Fallback/i)).toBeInTheDocument();

    const secondCallBody = JSON.parse(
      (fetchMock.mock.calls[1][1] as RequestInit).body as string,
    );
    expect(secondCallBody.provider).toBe('gemini');
    expect(secondCallBody.language).toBe('hi');
    expect(secondCallBody.history).toEqual([
      { role: 'user', content: 'What is photosynthesis?' },
      {
        role: 'assistant',
        content: 'Photosynthesis converts sunlight into chemical energy.',
      },
    ]);

    // Verify error handling on 502
    await user.type(input, 'Another question');
    await user.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Both AI providers failed\./i,
      );
    });

    // Clear session
    await user.click(screen.getByRole('button', { name: /New Chat/i }));
    expect(
      screen.getByText(/Ask any study question in English or Hindi/i),
    ).toBeInTheDocument();
  });
});
