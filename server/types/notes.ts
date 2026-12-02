import type { AiProviderName, ProviderPreference } from './ai';

export const NOTE_OUTPUT_STYLES = [
  'Structured Outline',
  'Cornell Notes',
  'Formula Sheet',
  'Quick Revision Brief',
] as const;

export type NoteOutputStyle = (typeof NOTE_OUTPUT_STYLES)[number];

export type NoteLanguage = 'en' | 'hi';
export type NoteDetailLevel = 'short' | 'detailed';

export interface GenerateNotesInput {
  topic: string;
  sourceMaterial?: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  provider?: ProviderPreference;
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

export interface SavedNoteRecord {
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

export interface CreateSavedNoteInput {
  title: string;
  topic: string;
  sourceMaterial?: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  content: string;
  providerUsed?: AiProviderName;
  model?: string;
}
