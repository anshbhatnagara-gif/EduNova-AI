import type {
  ProviderGenerationParams,
  ProviderGenerationResult,
} from '../types/ai';

const GEMINI_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/models';

interface GeminiPart {
  text?: string;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
  error?: {
    message?: string;
  };
}

export async function callGeminiProvider(
  params: ProviderGenerationParams,
): Promise<ProviderGenerationResult> {
  const { message, history, systemPrompt, model, apiKey, maxTokens } = params;

  if (!apiKey) {
    throw new Error('Gemini API key is not configured on the server.');
  }

  const contents = [
    ...history.map((item) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.content }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  const endpoint = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: maxTokens ?? 1536,
      },
    }),
    signal: AbortSignal.timeout(25_000),
  });

  const data = (await response
    .json()
    .catch(() => null)) as GeminiResponse | null;

  if (!response.ok) {
    const detail = data?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Gemini request failed: ${detail}`);
  }

  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const replyText = parts
    .map((part) => part.text ?? '')
    .join('\n')
    .trim();

  if (!replyText) {
    throw new Error('Gemini returned an empty response.');
  }

  return {
    text: replyText,
    model,
  };
}
