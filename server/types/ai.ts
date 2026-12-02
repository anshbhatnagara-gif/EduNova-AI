export type AiProviderName = 'groq' | 'gemini' | 'neurocore';
export type ProviderPreference = 'auto' | AiProviderName;
export type AiLanguage = 'auto' | 'en' | 'hi';
export type TutorMode = 'Concept Tutor' | 'Step-by-Step' | 'Exam Prep';
export type AiTaskType =
  | 'chat'
  | 'quiz'
  | 'coding'
  | 'pdf'
  | 'math'
  | 'study'
  | 'flashcards'
  | 'retrieval';

export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequestInput {
  message: string;
  history: ChatHistoryMessage[];
  provider: ProviderPreference;
  mode: TutorMode;
  language: AiLanguage;
  taskType: AiTaskType;
}

export interface ProviderGenerationParams {
  message: string;
  history: ChatHistoryMessage[];
  systemPrompt: string;
  model: string;
  apiKey: string;
  maxTokens?: number;
}

export interface ProviderGenerationResult {
  text: string;
  model: string;
}

export interface ChatResponsePayload {
  reply: string;
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  fallbackReason?: string;
  routingReason: string;
  model: string;
  hybridUsed?: boolean;
  enginesInvolved?: AiProviderName[];
  requestId?: string;
}
