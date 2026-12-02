import type { NextFunction, Request, Response } from 'express';
import type {
  AiLanguage,
  AiTaskType,
  ChatHistoryMessage,
  ChatRequestInput,
  ProviderPreference,
  TutorMode,
} from '../types/ai';

const VALID_PROVIDERS = new Set<ProviderPreference>([
  'auto',
  'groq',
  'gemini',
  'neurocore',
]);
const VALID_MODES = new Set<TutorMode>([
  'Concept Tutor',
  'Step-by-Step',
  'Exam Prep',
]);
const VALID_LANGUAGES = new Set<AiLanguage>(['auto', 'en', 'hi']);
const VALID_TASKS = new Set<AiTaskType>([
  'chat',
  'quiz',
  'coding',
  'pdf',
  'math',
  'study',
  'flashcards',
  'retrieval',
]);

const MAX_MESSAGE_CHARS = 4000;
const MAX_HISTORY_ITEMS = 12;

export function validateChatRequest(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const body = req.body as Record<string, unknown> | undefined;

  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Request body must be a JSON object.' });
    return;
  }

  const rawMessage = body.message;
  if (typeof rawMessage !== 'string' || rawMessage.trim().length === 0) {
    res.status(400).json({ error: 'Please provide a non-empty study message.' });
    return;
  }

  const message = rawMessage.trim();
  if (message.length > MAX_MESSAGE_CHARS) {
    res.status(400).json({
      error: `Message is too long. Please keep prompts under ${MAX_MESSAGE_CHARS} characters.`,
    });
    return;
  }

  const provider: ProviderPreference =
    body.provider === undefined
      ? 'auto'
      : VALID_PROVIDERS.has(body.provider as ProviderPreference)
        ? (body.provider as ProviderPreference)
        : (res.status(400).json({
            error:
              'Invalid provider. Expected auto, groq, gemini, or neurocore.',
          }),
          'auto');
  if (res.headersSent) return;

  const mode: TutorMode =
    body.mode === undefined
      ? 'Concept Tutor'
      : VALID_MODES.has(body.mode as TutorMode)
        ? (body.mode as TutorMode)
        : (res.status(400).json({ error: 'Invalid tutoring mode.' }),
          'Concept Tutor');
  if (res.headersSent) return;

  const language: AiLanguage =
    body.language === undefined
      ? 'auto'
      : VALID_LANGUAGES.has(body.language as AiLanguage)
        ? (body.language as AiLanguage)
        : (res.status(400).json({
            error: 'Invalid language. Expected auto, en, or hi.',
          }),
          'auto');
  if (res.headersSent) return;

  const taskType: AiTaskType =
    body.taskType === undefined
      ? 'chat'
      : VALID_TASKS.has(body.taskType as AiTaskType)
        ? (body.taskType as AiTaskType)
        : (res.status(400).json({ error: 'Invalid taskType.' }), 'chat');
  if (res.headersSent) return;

  const sanitizedHistory: ChatHistoryMessage[] = [];
  if (body.history !== undefined) {
    if (!Array.isArray(body.history)) {
      res.status(400).json({ error: 'History must be an array of messages.' });
      return;
    }

    const recentSlice = body.history.slice(-MAX_HISTORY_ITEMS);
    for (const item of recentSlice) {
      if (
        !item ||
        typeof item !== 'object' ||
        ((item as ChatHistoryMessage).role !== 'user' &&
          (item as ChatHistoryMessage).role !== 'assistant') ||
        typeof (item as ChatHistoryMessage).content !== 'string'
      ) {
        res.status(400).json({
          error:
            'Each history message must have role "user" or "assistant" and string content.',
        });
        return;
      }

      const trimmed = (item as ChatHistoryMessage).content.trim();
      if (trimmed.length > 0) {
        sanitizedHistory.push({
          role: (item as ChatHistoryMessage).role,
          content: trimmed.slice(0, MAX_MESSAGE_CHARS),
        });
      }
    }
  }

  const parsed: ChatRequestInput = {
    message,
    history: sanitizedHistory,
    provider,
    mode,
    language,
    taskType,
  };

  res.locals.chatRequest = parsed;
  next();
}
