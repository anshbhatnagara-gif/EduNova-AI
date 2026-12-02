import type {
  ProviderGenerationParams,
  ProviderGenerationResult,
} from '../types/ai';

const GROQ_CHAT_COMPLETIONS_URL =
  'https://api.groq.com/openai/v1/chat/completions';

interface GroqChoice {
  message?: {
    content?: string | null;
  };
}

interface GroqResponse {
  model?: string;
  choices?: GroqChoice[];
  error?: {
    message?: string;
  };
}

export async function callGroqProvider(
  params: ProviderGenerationParams,
): Promise<ProviderGenerationResult> {
  const { message, history, systemPrompt, model, apiKey, maxTokens } = params;

  if (!apiKey) {
    throw new Error('Groq API key is not configured on the server.');
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((item) => ({
      role: item.role,
      content: item.content,
    })),
    { role: 'user', content: message },
  ];

  const response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: maxTokens ?? 1536,
      reasoning_effort: 'low',
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await response.json().catch(() => null)) as GroqResponse | null;

  if (!response.ok) {
    const detail = data?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Groq request failed: ${detail}`);
  }

  const replyText = data?.choices?.[0]?.message?.content?.trim();
  if (!replyText) {
    throw new Error('Groq returned an empty response.');
  }

  return {
    text: replyText,
    model: data?.model || model,
  };
}
