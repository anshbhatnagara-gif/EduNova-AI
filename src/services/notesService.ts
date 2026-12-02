import type { AiProviderName, ProviderPreference } from './aiService';

export const NOTE_OUTPUT_STYLES = [
  'Structured Outline',
  'Cornell Notes',
  'Formula Sheet',
  'Quick Revision Brief',
] as const;

export type NoteOutputStyle = (typeof NOTE_OUTPUT_STYLES)[number];
export type NoteLanguage = 'en' | 'hi';
export type NoteDetailLevel = 'short' | 'detailed';

export interface GenerateNotesParams {
  topic: string;
  sourceMaterial?: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  provider: ProviderPreference;
  accessToken?: string;
}

export interface GenerateNotesResponse {
  notes: string;
  topic: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  fallbackReason?: string;
  routingReason: string;
  model: string;
}

export interface SavedNoteItem {
  id: string;
  userId: string;
  title: string;
  topic: string;
  sourceMaterial: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  content: string;
  providerUsed?: AiProviderName;
  model?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveNoteParams {
  title?: string;
  topic: string;
  sourceMaterial?: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  content: string;
  providerUsed?: AiProviderName;
  model?: string;
  accessToken?: string;
}

export type NotesStorageBackend = 'supabase' | 'server-store';

function buildAuthHeaders(accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

async function parseErrorOrData<T>(
  response: Response,
  fallbackError: string,
): Promise<T> {
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;

  if (!response.ok) {
    throw new Error(
      data?.error || `${fallbackError} (status ${response.status}).`,
    );
  }

  if (!data) {
    throw new Error('Server returned an unexpected empty response.');
  }

  return data;
}

export async function generateStudyNotes(
  params: GenerateNotesParams,
): Promise<GenerateNotesResponse> {
  let response: Response;
  try {
    response = await fetch('/api/notes/generate', {
      method: 'POST',
      headers: buildAuthHeaders(params.accessToken),
      body: JSON.stringify({
        topic: params.topic,
        sourceMaterial: params.sourceMaterial ?? '',
        style: params.style,
        language: params.language,
        detailLevel: params.detailLevel,
        provider: params.provider,
      }),
    });
  } catch {
    throw new Error(
      'Unable to reach the Notes AI backend server. Make sure the backend server is running on port 3001.',
    );
  }

  const data = await parseErrorOrData<GenerateNotesResponse>(
    response,
    'Notes generation failed',
  );

  if (!data.notes) {
    throw new Error('AI server returned empty study notes.');
  }

  return data;
}

export async function listSavedNotes(
  accessToken?: string,
): Promise<{ notes: SavedNoteItem[]; storageBackend: NotesStorageBackend }> {
  let response: Response;
  try {
    response = await fetch('/api/notes/saved', {
      method: 'GET',
      headers: buildAuthHeaders(accessToken),
    });
  } catch {
    throw new Error(
      'Unable to reach the backend server to load saved notes.',
    );
  }

  return parseErrorOrData<{
    notes: SavedNoteItem[];
    storageBackend: NotesStorageBackend;
  }>(response, 'Unable to load saved notes');
}

export async function saveStudyNote(
  params: SaveNoteParams,
): Promise<{ note: SavedNoteItem; storageBackend: NotesStorageBackend }> {
  let response: Response;
  try {
    response = await fetch('/api/notes/saved', {
      method: 'POST',
      headers: buildAuthHeaders(params.accessToken),
      body: JSON.stringify({
        title: params.title ?? params.topic,
        topic: params.topic,
        sourceMaterial: params.sourceMaterial ?? '',
        style: params.style,
        language: params.language,
        detailLevel: params.detailLevel,
        content: params.content,
        providerUsed: params.providerUsed,
        model: params.model,
      }),
    });
  } catch {
    throw new Error('Unable to reach the backend server to save notes.');
  }

  return parseErrorOrData<{
    note: SavedNoteItem;
    storageBackend: NotesStorageBackend;
  }>(response, 'Unable to save note');
}

export async function deleteSavedNote(
  noteId: string,
  accessToken?: string,
): Promise<{ deleted: boolean; storageBackend: NotesStorageBackend }> {
  let response: Response;
  try {
    response = await fetch(
      `/api/notes/saved/${encodeURIComponent(noteId)}`,
      {
        method: 'DELETE',
        headers: buildAuthHeaders(accessToken),
      },
    );
  } catch {
    throw new Error('Unable to reach the backend server to delete note.');
  }

  return parseErrorOrData<{
    deleted: boolean;
    storageBackend: NotesStorageBackend;
  }>(response, 'Unable to delete note');
}
