export type AiProviderName = 'groq' | 'gemini';
export type ProviderPreference = 'auto' | AiProviderName;
export type AiLanguage = 'auto' | 'en' | 'hi';
export type TutorMode = 'Concept Tutor' | 'Step-by-Step' | 'Exam Prep';
export type AiTaskType = 'chat' | 'quiz' | 'coding' | 'pdf';

export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface SendAiChatParams {
  message: string;
  history: ChatHistoryMessage[];
  provider: ProviderPreference;
  mode: TutorMode;
  language: AiLanguage;
  taskType?: AiTaskType;
  accessToken?: string;
}

export interface AiChatResponse {
  reply: string;
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  fallbackReason?: string;
  routingReason: string;
  model: string;
}

export async function sendAiChatRequest(
  params: SendAiChatParams,
): Promise<AiChatResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (params.accessToken) {
    headers.Authorization = `Bearer ${params.accessToken}`;
  }

  let response: Response;
  try {
    response = await fetch('/api/ai/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: params.message,
        history: params.history,
        provider: params.provider,
        mode: params.mode,
        language: params.language,
        taskType: params.taskType ?? 'chat',
      }),
    });
  } catch {
    throw new Error(
      'Unable to reach the AI backend server. Make sure the backend server is running on port 3001.',
    );
  }

  const data = (await response.json().catch(() => null)) as
    | (AiChatResponse & { error?: string })
    | null;

  if (!response.ok) {
    throw new Error(
      data?.error || `AI request failed with status ${response.status}.`,
    );
  }

  if (!data?.reply) {
    throw new Error('AI server returned an empty reply.');
  }

  return data;
}
