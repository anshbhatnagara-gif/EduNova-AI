import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMockSession,
  mockSupabaseAuth,
  resetMockSupabase,
} from './mockSupabase';

const exportedPdfFiles: string[] = [];

vi.mock('../utils/notesPdfExport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/notesPdfExport')>();
  return {
    ...actual,
    downloadNotesAsPdf: vi.fn((opts) => {
      const { doc, fileName } = actual.buildNotesPdfDocument(opts);
      const bytes = new Uint8Array(doc.output('arraybuffer'));
      const header = String.fromCharCode(...bytes.slice(0, 5));
      if (header !== '%PDF-') {
        throw new Error(`Expected valid PDF header, got ${header}`);
      }
      exportedPdfFiles.push(fileName);
      return fileName;
    }),
  };
});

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

describe('EduNova AI Notes Generator Frontend Flow', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    exportedPdfFiles.length = 0;
    resetMockSupabase(createMockSession());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('validates topic, generates notes across styles/languages, edits, copies, saves, reloads, exports PDF, and shows in Saved Resources', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const storedNotes: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url === '/api/notes/saved' && method === 'GET') {
        return new Response(
          JSON.stringify({ notes: storedNotes, storageBackend: 'server-store' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/notes/saved' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        const record = {
          id: `note-${storedNotes.length + 1}`,
          userId: 'user-123',
          title: body.title,
          topic: body.topic,
          sourceMaterial: body.sourceMaterial ?? '',
          style: body.style,
          language: body.language,
          detailLevel: body.detailLevel,
          content: body.content,
          providerUsed: body.providerUsed ?? 'gemini',
          createdAt: '2026-12-02T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
        };
        storedNotes.unshift(record);
        return new Response(
          JSON.stringify({ note: record, storageBackend: 'server-store' }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.startsWith('/api/notes/saved/') && method === 'DELETE') {
        const noteId = decodeURIComponent(url.split('/').pop() ?? '');
        const idx = storedNotes.findIndex((n) => n.id === noteId);
        if (idx >= 0) storedNotes.splice(idx, 1);
        return new Response(
          JSON.stringify({ deleted: idx >= 0, storageBackend: 'server-store' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === '/api/notes/generate' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          topic: string;
          style: string;
          language: string;
          detailLevel: string;
        };

        const notesText =
          body.style === 'Formula Sheet' && body.language === 'hi'
            ? [
                `# ${body.topic} — सूत्र पत्रक`,
                '| सूत्र | अर्थ |',
                '| --- | --- |',
                '| **F = ma** | बल = द्रव्यमान × त्वरण |',
              ].join('\n')
            : [
                `# ${body.topic} Study Guide`,
                '## Key Takeaways',
                '- **ATP Synthase** drives cellular phosphorylation.',
                '',
                '```python',
                'atp_yield = 32',
                '```',
              ].join('\n');

        return new Response(
          JSON.stringify({
            notes: notesText,
            topic: body.topic,
            style: body.style,
            language: body.language,
            detailLevel: body.detailLevel,
            providerUsed: body.style === 'Formula Sheet' ? 'gemini' : 'groq',
            primaryProvider: 'gemini',
            fallbackUsed: body.style !== 'Formula Sheet',
            routingReason: 'Smart routing',
            model: 'gemini-3.5-flash-lite',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/dashboard/notes']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: /^Notes Generator$/i }),
    ).toBeInTheDocument();

    // Ensure no preview banner remains
    expect(screen.queryByText(/UI preview/i)).not.toBeInTheDocument();

    // Validation when topic is missing
    await user.click(screen.getByRole('button', { name: /Generate Notes/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Please enter a Course or Topic Title/i,
    );

    // Configure Formula Sheet + Hindi + Short + Source material + Topic
    await user.click(screen.getByRole('button', { name: 'Formula Sheet' }));
    await user.click(screen.getByRole('button', { name: 'Hindi' }));
    await user.click(screen.getByRole('button', { name: 'Short' }));
    await user.type(
      screen.getByLabelText(/Course or Topic Title/i),
      'Newtonian Mechanics',
    );
    await user.type(
      screen.getByLabelText(/Source Outline/i),
      'Second law F = ma',
    );

    await user.click(screen.getByRole('button', { name: /Generate Notes/i }));

    expect(
      await screen.findByRole('heading', {
        name: /Newtonian Mechanics — सूत्र पत्रक/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('F = ma')).toBeInTheDocument();

    // Test Copy Notes
    await user.click(screen.getByRole('button', { name: /Copy Notes/i }));
    expect(writeTextMock).toHaveBeenCalledWith(
      expect.stringContaining('Newtonian Mechanics — सूत्र पत्रक'),
    );
    expect(
      await screen.findByRole('button', { name: /Copied!/i }),
    ).toBeInTheDocument();

    // Test Edit Notes
    await user.click(screen.getByRole('button', { name: /Edit Notes/i }));
    const editor = screen.getByLabelText(/Edit notes Markdown/i);
    await user.type(editor, '\n- Verified Note Line');
    await user.click(screen.getByRole('button', { name: /Preview Notes/i }));
    expect(screen.getByText(/Verified Note Line/i)).toBeInTheDocument();

    // Test Download PDF
    await user.click(screen.getByRole('button', { name: /Download PDF/i }));
    expect(exportedPdfFiles).toContain('newtonian-mechanics-formula-sheet.pdf');
    expect(screen.getByRole('status')).toHaveTextContent(
      /Exported PDF: newtonian-mechanics-formula-sheet\.pdf/i,
    );

    // Test Save Notes & verify saved notes count + library panel updates
    await user.click(screen.getByRole('button', { name: /^Save Notes$/i }));
    await waitFor(() => {
      expect(screen.getAllByText('1 Saved Note').length).toBeGreaterThanOrEqual(
        1,
      );
    });

    const savedPanel = screen.getByRole('region', {
      name: /Saved Notes Library/i,
    });
    expect(
      within(savedPanel).getByText('Newtonian Mechanics'),
    ).toBeInTheDocument();

    // Test Regenerate Notes with different style (Cornell Notes + Detailed + English)
    await user.click(screen.getByRole('button', { name: 'Cornell Notes' }));
    await user.click(screen.getByRole('button', { name: 'English' }));
    await user.click(screen.getByRole('button', { name: 'Detailed' }));
    await user.click(screen.getByRole('button', { name: /Regenerate Notes/i }));

    expect(
      await screen.findByRole('heading', {
        name: /Newtonian Mechanics Study Guide/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Groq \(Fallback\)/i)).toBeInTheDocument();

    // Load previously saved note back onto the canvas
    await user.click(within(savedPanel).getByRole('button', { name: /^Open$/i }));
    expect(
      await screen.findByRole('heading', {
        name: /Newtonian Mechanics — सूत्र पत्रक/i,
      }),
    ).toBeInTheDocument();

    // Navigate to Saved Resources and verify saved note is accessible there too
    await user.click(screen.getByRole('link', { name: 'Saved Resources' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: /^Saved Resources$/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Newtonian Mechanics'),
    ).toBeInTheDocument();

    // Filter by Notes category
    await user.click(screen.getByRole('button', { name: /^Notes$/i }));
    expect(screen.getByText('Newtonian Mechanics')).toBeInTheDocument();

    // Delete from Saved Resources
    await user.click(
      screen.getByRole('button', { name: /Delete Newtonian Mechanics/i }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Newtonian Mechanics')).not.toBeInTheDocument();
    });
  });
});
