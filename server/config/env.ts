export interface ServerConfig {
  port: number;
  allowedOrigin: string;
  groqApiKey: string;
  geminiApiKey: string;
  groqModel: string;
  geminiModel: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  neurocoreBaseUrl?: string;
  neurocoreInternalSecret?: string;
  neurocoreTimeoutMs?: number;
}

export function getServerConfig(): ServerConfig {
  const portRaw = Number(process.env.PORT ?? 3001);
  const timeoutRaw = Number(process.env.NEUROCORE_TIMEOUT_MS ?? 5000);
  const neurocoreTimeoutMs =
    Number.isFinite(timeoutRaw) && timeoutRaw >= 100
      ? Math.min(Math.round(timeoutRaw), 60_000)
      : 5000;

  return {
    port: Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3001,
    allowedOrigin: process.env.ALLOWED_ORIGIN?.trim() || 'http://localhost:5173',
    groqApiKey: process.env.GROQ_API_KEY?.trim() || '',
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
    groqModel: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b',
    geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
    supabaseUrl:
      process.env.VITE_SUPABASE_URL?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      '',
    supabasePublishableKey:
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      '',
    neurocoreBaseUrl:
      process.env.NEUROCORE_BASE_URL?.trim() || 'http://127.0.0.1:8001',
    neurocoreInternalSecret:
      process.env.NEUROCORE_INTERNAL_SECRET?.trim() || '',
    neurocoreTimeoutMs,
  };
}
