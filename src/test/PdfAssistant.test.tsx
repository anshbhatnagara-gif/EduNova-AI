import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

describe('EduNova AI PDF Assistant Frontend Flow', () => {
  const originalFetch = globalThis.fetch;
  const originalXhr = globalThis.XMLHttpRequest;

  beforeEach(() => {
    resetMockSupabase(createMockSession());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.XMLHttpRequest = originalXhr;
  });

  it('validates PDF files, uploads with progress, navigates/zooms/searches PDF, and runs grounded Chat, Summary, Notes & Quiz', async () => {
    const user = userEvent.setup();

    class MockXMLHttpRequest {
      status = 201;
      responseText = JSON.stringify({
        documentId: 'doc-1',
        accessToken: 'secret-token-1',
        fileName: 'biology.pdf',
        fileSizeBytes: 2048,
        pageCount: 2,
        totalCharacters: 120,
        pages: [
          {
            pageNumber: 1,
            text: 'Photosynthesis happens inside chloroplasts.',
          },
          {
            pageNumber: 2,
            text: 'Mitochondria generate ATP during cellular respiration.',
          },
        ],
      });
      upload: { onprogress?: (e: ProgressEvent) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      open() {}
      setRequestHeader() {}
      send() {
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 100,
          total: 100,
        } as ProgressEvent);
        this.onload?.();
      }
    }

    globalThis.XMLHttpRequest = MockXMLHttpRequest as unknown as typeof XMLHttpRequest;

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url === '/api/pdf/chat') {
        return new Response(
          JSON.stringify({
            reply: 'Mitochondria produce **ATP** [Page 2].',
            providerUsed: 'groq',
            primaryProvider: 'groq',
            fallbackUsed: false,
            routingReason: 'Quick question routed to Groq.',
            model: 'openai/gpt-oss-20b',
            matchedPages: [2],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/pdf/summary') {
        return new Response(
          JSON.stringify({
            summary: '## Chapter & Section Summaries\n- Biology basics [Page 1]',
            providerUsed: 'gemini',
            primaryProvider: 'gemini',
            fallbackUsed: false,
            routingReason: 'Summary routed to Gemini.',
            model: 'gemini-3.5-flash-lite',
            matchedPages: [1, 2],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/pdf/notes') {
        return new Response(
          JSON.stringify({
            notes: '## जीवविज्ञान नोट्स\n- क्लोरोप्लास्ट [Page 1]',
            providerUsed: 'gemini',
            primaryProvider: 'gemini',
            fallbackUsed: false,
            routingReason: 'Notes routed to Gemini.',
            model: 'gemini-3.5-flash-lite',
            matchedPages: [1],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/pdf/quiz') {
        return new Response(
          JSON.stringify({
            questions: [
              {
                id: 'q-1',
                question: 'Which organelle generates ATP?',
                options: ['Ribosome', 'Mitochondria', 'Vacuole', 'Nucleus'],
                correctIndex: 1,
                explanation: 'Page 2 explains mitochondria generate ATP.',
                sourcePage: 2,
              },
            ],
            providerUsed: 'groq',
            primaryProvider: 'groq',
            fallbackUsed: false,
            routingReason: 'Quiz routed to Groq.',
            model: 'openai/gpt-oss-20b',
            matchedPages: [2],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
      });
    });

    globalThis.fetch = fetchMock as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/dashboard/pdf']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const fileInput = await screen.findByLabelText(/Upload PDF file/i);

    // Reject non-PDF file
    const invalidFile = new File(['hello'], 'notes.txt', {
      type: 'text/plain',
    });
    fireEvent.change(fileInput, { target: { files: [invalidFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Only PDF \(\.pdf\) files are supported/i,
    );

    // Upload valid PDF file
    const pdfFile = new File(['%PDF-1.4\n%test'], 'biology.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    expect(
      await screen.findByText(/2 pages • 2\.0 KB/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Page 1 \/ 2/i)).toBeInTheDocument();

    // Zoom in/out and page navigation
    await user.click(screen.getByRole('button', { name: /Zoom in/i }));
    expect(screen.getByTestId('pdf-zoom-level')).toHaveTextContent('120%');
    await user.click(screen.getByRole('button', { name: /Zoom out/i }));
    expect(screen.getByTestId('pdf-zoom-level')).toHaveTextContent('100%');

    // Search text inside PDF and jump to Page 2
    const pdfSearchInput = screen.getByPlaceholderText(
      /Search text inside PDF/i,
    );
    await user.type(pdfSearchInput, 'mitochondria');
    expect(screen.getByText(/1 page matched/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Page 2:/i }));
    expect(screen.getByText(/Page 2 \/ 2/i)).toBeInTheDocument();

    // Ask AI PDF Chat question
    const questionInput = screen.getByPlaceholderText(/Ask about biology\.pdf/i);
    await user.type(questionInput, 'What generates ATP?');
    await user.click(screen.getByRole('button', { name: /Ask PDF/i }));

    expect(
      await screen.findByText(/Mitochondria produce/i),
    ).toBeInTheDocument();

    // Switch to Summary tab
    await user.click(screen.getByRole('tab', { name: /Summary/i }));
    await user.click(screen.getByRole('button', { name: /Generate Summary/i }));
    expect(await screen.findByText(/Biology basics/i)).toBeInTheDocument();

    // Switch to AI Notes tab (Hindi)
    await user.click(screen.getByRole('tab', { name: /AI Notes/i }));
    await user.click(screen.getByRole('button', { name: /हिंदी \(Hindi\)/i }));
    await user.click(screen.getByRole('button', { name: /Generate Notes/i }));
    expect(await screen.findByText(/जीवविज्ञान नोट्स/i)).toBeInTheDocument();

    // Switch to AI Quiz tab and answer MCQ
    await user.click(screen.getByRole('tab', { name: /AI Quiz/i }));
    await user.click(screen.getByRole('button', { name: /Generate Quiz/i }));

    expect(
      await screen.findByText(/1\. Which organelle generates ATP\?/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mitochondria' }));
    await user.click(screen.getByRole('button', { name: /Check Answers/i }));

    await waitFor(() => {
      expect(screen.getByText(/Score: 1 \/ 1/i)).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Page 2 explains mitochondria generate ATP\./i),
    ).toBeInTheDocument();
  });
});
