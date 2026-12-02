import { render, screen, waitFor, within } from '@testing-library/react';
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

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(),
}));

import { AppRoutes } from '../App';

describe('EduNova AI Quiz Generator Frontend Flow', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetMockSupabase(createMockSession());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('validates topic, generates Mixed quiz, navigates/marks/changes answers without leaking keys, evaluates short & MCQ answers, saves history, retries, and displays in Saved Resources', async () => {
    const user = userEvent.setup();
    const storedHistory: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url === '/api/quiz/history' && method === 'GET') {
        return new Response(JSON.stringify({ history: storedHistory }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url === '/api/notes/saved' && method === 'GET') {
        return new Response(
          JSON.stringify({ notes: [], storageBackend: 'server-store' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/quiz/generate' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          topic: string;
          questionFormat: string;
          difficulty: string;
          language: string;
          questionCount: number;
        };

        return new Response(
          JSON.stringify({
            quizId: 'quiz-session-1',
            quizToken: 'secret-session-token',
            topic: body.topic,
            questionFormat: body.questionFormat,
            difficulty: body.difficulty,
            language: body.language,
            questionCount: 2,
            questions: [
              {
                id: 'q-1',
                type: 'mcq',
                difficulty: body.difficulty,
                question: 'Which matrix vector satisfies Av = lambda v?',
                options: [
                  'Eigenvector',
                  'Zero vector',
                  'Identity column',
                  'Null scalar',
                ],
              },
              {
                id: 'q-2',
                type: 'short',
                difficulty: body.difficulty,
                question: 'Explain why eigenvalues matter in PCA.',
                options: [],
              },
            ],
            providerUsed: 'groq',
            primaryProvider: 'gemini',
            fallbackUsed: true,
            routingReason: 'Fallback active',
            model: 'openai/gpt-oss-20b',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/quiz/evaluate' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          quizId: string;
          answers: Record<string, string>;
          durationSeconds: number;
        };

        const q1Ans = body.answers['q-1'] ?? '';
        const q2Ans = body.answers['q-2'] ?? '';
        const q1Correct = q1Ans === 'Eigenvector';
        const q2Correct = q2Ans.toLowerCase().includes('variance');
        const correctCount = Number(q1Correct) + Number(q2Correct);

        return new Response(
          JSON.stringify({
            quizId: body.quizId,
            topic: 'Linear Algebra — Eigenvalues',
            questionFormat: 'Mixed',
            difficulty: 'Exam Challenge',
            language: 'en',
            totalQuestions: 2,
            correctCount,
            incorrectCount: 2 - correctCount,
            unansweredCount: (!q1Ans ? 1 : 0) + (!q2Ans ? 1 : 0),
            scorePercentage: Math.round((correctCount / 2) * 100),
            durationSeconds: body.durationSeconds,
            performanceSummary: 'Excellent conceptual recall across both items!',
            reviews: [
              {
                questionId: 'q-1',
                type: 'mcq',
                difficulty: 'Exam Challenge',
                question: 'Which matrix vector satisfies Av = lambda v?',
                options: [
                  'Eigenvector',
                  'Zero vector',
                  'Identity column',
                  'Null scalar',
                ],
                userAnswer: q1Ans,
                correctAnswer: 'Eigenvector',
                explanation: 'By definition Av = lambda v defines an eigenvector.',
                isCorrect: q1Correct,
                isUnanswered: !q1Ans,
              },
              {
                questionId: 'q-2',
                type: 'short',
                difficulty: 'Exam Challenge',
                question: 'Explain why eigenvalues matter in PCA.',
                options: [],
                userAnswer: q2Ans,
                correctAnswer:
                  'Eigenvalues quantify the variance captured along each principal component.',
                explanation: 'Larger eigenvalues preserve greater dataset variance.',
                isCorrect: q2Correct,
                isUnanswered: !q2Ans,
                aiFeedback: q2Correct
                  ? 'Strong explanation tying eigenvalues directly to variance.'
                  : 'Mention variance captured along principal axes.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/quiz/history' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        const record = {
          id: `attempt-${storedHistory.length + 1}`,
          userId: 'user-123',
          ...body,
          createdAt: '2026-12-02T12:00:00.000Z',
        };
        storedHistory.unshift(record);
        return new Response(JSON.stringify({ attempt: record }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/dashboard/quiz']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: /^Quiz Generator$/i }),
    ).toBeInTheDocument();

    // Preview notice is removed
    expect(screen.queryByText(/UI preview only/i)).not.toBeInTheDocument();

    // Validation error when submitting without topic
    await user.click(screen.getByRole('button', { name: /Generate Quiz/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Please enter a Target Topic or Unit/i,
    );

    // Configure Mixed + Exam Challenge + 10 questions + English + Topic
    await user.type(
      screen.getByLabelText(/Target Topic or Unit/i),
      'Linear Algebra — Eigenvalues',
    );
    await user.click(screen.getByRole('button', { name: 'Mixed' }));
    await user.click(screen.getByRole('button', { name: 'Exam Challenge' }));
    await user.click(screen.getByRole('button', { name: '10' }));
    await user.click(screen.getByRole('button', { name: /Generate Quiz/i }));

    // Active quiz session starts at Question 1 of 2; fallback badge shown
    expect(await screen.findByText('Question 1 of 2')).toBeInTheDocument();
    expect(screen.getByText(/Groq \(Fallback\)/i)).toBeInTheDocument();

    // Answers & explanations must NOT be revealed before submission
    expect(
      screen.queryByText(/By definition Av = lambda v defines an eigenvector/i),
    ).not.toBeInTheDocument();

    // Select an MCQ answer then change it to the correct option
    await user.click(screen.getByRole('radio', { name: /Zero vector/i }));
    await user.click(screen.getByRole('radio', { name: /Eigenvector/i }));
    expect(screen.getByRole('radio', { name: /Eigenvector/i })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // Mark Q1 for review and move to Q2
    await user.click(screen.getByRole('button', { name: /Mark for Review/i }));
    expect(screen.getByRole('button', { name: /^Marked$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(screen.getByText('Question 2 of 2')).toBeInTheDocument();

    // Type short-concept response
    await user.type(
      screen.getByLabelText(/Your Short Concept Answer/i),
      'Eigenvalues measure variance along principal components.',
    );

    // Trigger Submit confirmation dialog, cancel once, then confirm
    await user.click(screen.getByRole('button', { name: /Submit Quiz/i }));
    const confirmDialog = screen.getByRole('dialog', {
      name: /Confirm quiz submission/i,
    });
    expect(confirmDialog).toHaveTextContent(/Answered:\s*2/i);
    expect(confirmDialog).toHaveTextContent(/Marked for Review:\s*1/i);

    await user.click(screen.getByRole('button', { name: /Continue Reviewing/i }));
    expect(
      screen.queryByRole('dialog', { name: /Confirm quiz submission/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Submit Quiz/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Submit/i }));

    // Results & AI review appear cleanly
    expect(await screen.findByText('100% Score')).toBeInTheDocument();
    expect(
      screen.getByText(/By definition Av = lambda v defines an eigenvector/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Strong explanation tying eigenvalues/i),
    ).toBeInTheDocument();

    // Saved automatically into Quiz History panel
    const historyRegion = screen.getByRole('region', {
      name: /Quiz History/i,
    });
    await waitFor(() => {
      expect(
        within(historyRegion).getByText('Linear Algebra — Eigenvalues'),
      ).toBeInTheDocument();
    });

    // Retry Quiz resets to Q1 with clean answers
    await user.click(screen.getByRole('button', { name: /Retry Quiz/i }));
    expect(await screen.findByText('Question 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('0/2 Answered')).toBeInTheDocument();

    // Review saved attempt from Quiz History
    await user.click(
      within(historyRegion).getByRole('button', { name: /Review Attempt/i }),
    );
    expect(await screen.findByText('Saved Attempt Review')).toBeInTheDocument();

    // Navigate to Saved Resources and verify Quizzes filter shows completed quiz
    await user.click(screen.getByRole('link', { name: 'Saved Resources' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: /^Saved Resources$/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Quizzes$/i }));
    expect(
      await screen.findByText('Linear Algebra — Eigenvalues'),
    ).toBeInTheDocument();
  });
});
