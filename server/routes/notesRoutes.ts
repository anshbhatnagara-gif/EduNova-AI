import { Router, type Response } from 'express';
import {
  createRequireAuthMiddleware,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/authMiddleware';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import type { DualAiEngine } from '../services/dualAiEngine';
import { createNotesAiService } from '../services/notesAiService';
import type { SavedNotesStore } from '../services/notesStore';
import type { AiProviderName, ProviderPreference } from '../types/ai';
import {
  NOTE_OUTPUT_STYLES,
  type NoteDetailLevel,
  type NoteLanguage,
  type NoteOutputStyle,
} from '../types/notes';

const VALID_STYLES = new Set<NoteOutputStyle>(NOTE_OUTPUT_STYLES);
const VALID_LANGUAGES = new Set<NoteLanguage>(['en', 'hi']);
const VALID_DETAIL_LEVELS = new Set<NoteDetailLevel>(['short', 'detailed']);
const VALID_PROVIDERS = new Set<ProviderPreference>(['auto', 'groq', 'gemini']);

const MAX_TOPIC_LENGTH = 200;
const MAX_SOURCE_LENGTH = 12_000;
const MAX_NOTE_CONTENT_LENGTH = 50_000;

export interface NotesRoutesOptions {
  engine: DualAiEngine;
  store: SavedNotesStore;
  rateLimitPerMinute?: number;
  verifyAuthToken?: TokenVerifier;
}

function sendBadRequest(res: Response, error: string): void {
  res.status(400).json({ error });
}

export function createNotesRoutes(options: NotesRoutesOptions) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const notesAi = createNotesAiService(options.engine);
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);

  router.post('/generate', limiter, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    if (topic.length < 2 || topic.length > MAX_TOPIC_LENGTH) {
      sendBadRequest(
        res,
        `Course or Topic Title must be between 2 and ${MAX_TOPIC_LENGTH} characters.`,
      );
      return;
    }

    const sourceMaterial =
      body.sourceMaterial === undefined
        ? ''
        : typeof body.sourceMaterial === 'string'
          ? body.sourceMaterial.trim()
          : null;

    if (sourceMaterial === null) {
      sendBadRequest(res, 'sourceMaterial must be plain text.');
      return;
    }

    if (sourceMaterial.length > MAX_SOURCE_LENGTH) {
      sendBadRequest(
        res,
        `Source material exceeds the ${MAX_SOURCE_LENGTH.toLocaleString()} character limit.`,
      );
      return;
    }

    const style =
      body.style === undefined
        ? 'Structured Outline'
        : (body.style as NoteOutputStyle);
    if (!VALID_STYLES.has(style)) {
      sendBadRequest(
        res,
        'style must be one of Structured Outline, Cornell Notes, Formula Sheet, or Quick Revision Brief.',
      );
      return;
    }

    const language =
      body.language === undefined ? 'en' : (body.language as NoteLanguage);
    if (!VALID_LANGUAGES.has(language)) {
      sendBadRequest(res, 'language must be either en or hi.');
      return;
    }

    const detailLevel =
      body.detailLevel === undefined
        ? 'detailed'
        : (body.detailLevel as NoteDetailLevel);
    if (!VALID_DETAIL_LEVELS.has(detailLevel)) {
      sendBadRequest(res, 'detailLevel must be either short or detailed.');
      return;
    }

    const provider =
      body.provider === undefined
        ? 'auto'
        : (body.provider as ProviderPreference);
    if (!VALID_PROVIDERS.has(provider)) {
      sendBadRequest(res, 'provider must be one of auto, groq, or gemini.');
      return;
    }

    try {
      const result = await notesAi.generateNotes({
        topic,
        sourceMaterial,
        style,
        language,
        detailLevel,
        provider,
      });

      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to generate study notes.';
      res.status(502).json({ error: message });
    }
  });

  router.get(
    '/saved',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await options.store.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        res.json(result);
      } catch {
        res.status(500).json({ error: 'Unable to load saved notes.' });
      }
    },
  );

  router.post(
    '/saved',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;

      const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
      if (topic.length < 1 || topic.length > MAX_TOPIC_LENGTH) {
        sendBadRequest(
          res,
          `topic is required (1–${MAX_TOPIC_LENGTH} characters).`,
        );
        return;
      }

      const rawTitle =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim()
          : topic;
      if (rawTitle.length > MAX_TOPIC_LENGTH) {
        sendBadRequest(
          res,
          `title cannot exceed ${MAX_TOPIC_LENGTH} characters.`,
        );
        return;
      }

      const content =
        typeof body.content === 'string' ? body.content.trim() : '';
      if (!content || content.length > MAX_NOTE_CONTENT_LENGTH) {
        sendBadRequest(
          res,
          `Note content is required and cannot exceed ${MAX_NOTE_CONTENT_LENGTH.toLocaleString()} characters.`,
        );
        return;
      }

      const sourceMaterial =
        body.sourceMaterial === undefined
          ? ''
          : typeof body.sourceMaterial === 'string'
            ? body.sourceMaterial.slice(0, MAX_SOURCE_LENGTH)
            : '';

      const style = body.style as NoteOutputStyle;
      if (!VALID_STYLES.has(style)) {
        sendBadRequest(res, 'A valid note output style is required.');
        return;
      }

      const language = (body.language ?? 'en') as NoteLanguage;
      if (!VALID_LANGUAGES.has(language)) {
        sendBadRequest(res, 'language must be either en or hi.');
        return;
      }

      const detailLevel = (body.detailLevel ?? 'detailed') as NoteDetailLevel;
      if (!VALID_DETAIL_LEVELS.has(detailLevel)) {
        sendBadRequest(res, 'detailLevel must be either short or detailed.');
        return;
      }

      const providerUsed =
        body.providerUsed === 'groq' || body.providerUsed === 'gemini'
          ? (body.providerUsed as AiProviderName)
          : undefined;
      const model =
        typeof body.model === 'string' ? body.model.slice(0, 120) : undefined;

      try {
        const result = await options.store.create(
          req.authUser!.id,
          {
            title: rawTitle,
            topic,
            sourceMaterial,
            style,
            language,
            detailLevel,
            content,
            providerUsed,
            model,
          },
          req.authUser!.accessToken,
        );
        res.status(201).json(result);
      } catch {
        res.status(500).json({ error: 'Unable to save note.' });
      }
    },
  );

  router.delete(
    '/saved/:noteId',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const noteId =
        typeof req.params.noteId === 'string' ? req.params.noteId.trim() : '';
      if (!noteId || noteId.length > 100) {
        sendBadRequest(res, 'A valid note ID is required.');
        return;
      }

      try {
        const result = await options.store.deleteOwned(
          req.authUser!.id,
          noteId,
          req.authUser!.accessToken,
        );
        if (!result.deleted) {
          res.status(404).json({
            error: 'Saved note not found or you do not have permission to delete it.',
          });
          return;
        }
        res.json(result);
      } catch {
        res.status(500).json({ error: 'Unable to delete saved note.' });
      }
    },
  );

  return router;
}
