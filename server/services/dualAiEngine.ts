import { getServerConfig, type ServerConfig } from '../config/env';
import type {
  AiLanguage,
  AiProviderName,
  AiTaskType,
  ChatHistoryMessage,
  ChatRequestInput,
  ChatResponsePayload,
  ProviderGenerationParams,
  ProviderGenerationResult,
  ProviderPreference,
  TutorMode,
} from '../types/ai';
import type { CodingAction } from '../types/coding';
import type { MathSolveResponse } from '../types/neurocore';
import { callGeminiProvider } from './geminiProvider';
import { callGroqProvider } from './groqProvider';
import {
  createNeuroCoreClient,
  NeuroCoreClientError,
  type NeuroCoreClient,
} from './neurocoreClient';
import {
  buildTutorSystemPrompt,
  defaultTriEngineRouter,
  type DetectedMathIntent,
} from './smartRouter';

export type ProviderCaller = (
  params: ProviderGenerationParams,
) => Promise<ProviderGenerationResult>;

export interface DualAiEngineDeps {
  callGroq?: ProviderCaller;
  callGemini?: ProviderCaller;
  neurocoreClient?: NeuroCoreClient;
  getConfig?: () => ServerConfig;
}

export interface CustomPromptRequest {
  message: string;
  history?: ChatHistoryMessage[];
  systemPrompt: string;
  provider: ProviderPreference;
  taskType: AiTaskType;
  mode?: TutorMode;
  language?: AiLanguage;
  routingMessage?: string;
  maxTokens?: number;
  codingAction?: CodingAction;
  codingComplexityHint?: 'basic' | 'intermediate' | 'advanced';
}

export interface DualAiEngine {
  generateReply: (input: ChatRequestInput) => Promise<ChatResponsePayload>;
  generateWithSystemPrompt: (
    input: CustomPromptRequest,
  ) => Promise<ChatResponsePayload>;
  getHealth: () => {
    status: 'ok';
    providers: {
      groqConfigured: boolean;
      geminiConfigured: boolean;
    };
    models: {
      groq: string;
      gemini: string;
    };
  };
}

function formatDeterministicMathReply(
  solved: MathSolveResponse,
  intent: DetectedMathIntent,
): string {
  if (solved.operation === 'solve') {
    const solutionList =
      solved.solutions.length > 0 ? solved.solutions.join(', ') : solved.result;
    return [
      `### Deterministic Math Solution`,
      `- **Equation:** \`${solved.inputExpression}\``,
      `- **Variable \`${intent.variable}\`:** \`${solutionList}\``,
    ].join('\n');
  }

  if (solved.operation === 'evaluate') {
    const numericLine =
      solved.numericValue !== null &&
      String(solved.numericValue) !== solved.result
        ? `\n- **Decimal Value:** \`${solved.numericValue}\``
        : '';
    return [
      `### Exact Calculation`,
      `- **Expression:** \`${solved.inputExpression}\``,
      `- **Result:** \`${solved.result}\`${numericLine}`,
    ].join('\n');
  }

  return [
    `### Simplified Expression`,
    `- **Input:** \`${solved.inputExpression}\``,
    `- **Result:** \`${solved.result}\``,
  ].join('\n');
}

export function buildVerifiedMathExplainPrompt(
  solved: MathSolveResponse,
  variable: string,
  language: AiLanguage,
  mode: TutorMode = 'Step-by-Step',
): { message: string; systemPrompt: string } {
  const systemPrompt = [
    'You are EduNova AI explaining a verified mathematical calculation solved by SymPy (NeuroCore).',
    'Explain the solution step-by-step clearly for a student.',
    'STRICT ACCURACY RULE: Your explanation MUST arrive at the exact verified answer below without altering numbers or roots.',
    language === 'hi'
      ? 'Write the explanation in clear natural Hindi (Devanagari script).'
      : 'Write the explanation in clear English.',
    mode === 'Exam Prep' ? 'Add a concise exam tip at the end.' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const message = [
    `Operation: ${solved.operation}`,
    `Input: ${solved.inputExpression}`,
    `Normalized: ${solved.normalizedExpression}`,
    `Target variable: ${variable}`,
    `Verified Result: ${solved.result}`,
    solved.solutions.length > 0
      ? `Solutions: ${solved.solutions.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return { message, systemPrompt };
}

export function createDualAiEngine(deps: DualAiEngineDeps = {}): DualAiEngine {
  const invokeGroq = deps.callGroq ?? callGroqProvider;
  const invokeGemini = deps.callGemini ?? callGeminiProvider;
  const readConfig = deps.getConfig ?? getServerConfig;
  const neurocore =
    deps.neurocoreClient ?? createNeuroCoreClient({ getConfig: readConfig });

  async function invokeLlmProvider(
    provider: 'groq' | 'gemini',
    config: ServerConfig,
    message: string,
    history: ChatHistoryMessage[],
    systemPrompt: string,
    maxTokens?: number,
  ): Promise<ProviderGenerationResult> {
    if (provider === 'groq') {
      return invokeGroq({
        message,
        history,
        systemPrompt,
        model: config.groqModel,
        apiKey: config.groqApiKey,
        ...(maxTokens ? { maxTokens } : {}),
      });
    }

    return invokeGemini({
      message,
      history,
      systemPrompt,
      model: config.geminiModel,
      apiKey: config.geminiApiKey,
      ...(maxTokens ? { maxTokens } : {}),
    });
  }

  async function explainVerifiedMathWithLlm(
    solved: MathSolveResponse,
    intent: DetectedMathIntent,
    config: ServerConfig,
    language: AiLanguage,
    mode: TutorMode,
  ): Promise<{ text: string; provider: 'groq' | 'gemini'; model: string } | null> {
    const llmOrder: Array<'gemini' | 'groq'> = ['gemini', 'groq'];
    const { message: promptMessage, systemPrompt: explainPrompt } =
      buildVerifiedMathExplainPrompt(solved, intent.variable, language, mode);

    for (const candidate of llmOrder) {
      try {
        const res = await invokeLlmProvider(
          candidate,
          config,
          promptMessage,
          [],
          explainPrompt,
          1024,
        );
        return { text: res.text, provider: candidate, model: res.model };
      } catch {
        // Try next LLM candidate or gracefully return deterministic NeuroCore answer alone
      }
    }
    return null;
  }

  async function executeWithFallback(
    input: CustomPromptRequest,
  ): Promise<ChatResponsePayload> {
    const config = readConfig();
    const routing = defaultTriEngineRouter.route({
      provider: input.provider,
      taskType: input.taskType,
      mode: input.mode ?? 'Concept Tutor',
      message: input.routingMessage ?? input.message,
      codingAction: input.codingAction,
      codingComplexityHint: input.codingComplexityHint,
    });

    const history = input.history ?? [];
    const visited = new Set<AiProviderName>();
    const chain: AiProviderName[] = [];
    for (const item of routing.fallbackChain) {
      if (!visited.has(item)) {
        visited.add(item);
        chain.push(item);
      }
    }

    const attemptErrors: string[] = [];

    for (let idx = 0; idx < chain.length; idx += 1) {
      const candidate = chain[idx];

      if (candidate === 'neurocore') {
        if (!routing.detectedMath) {
          attemptErrors.push(
            'neurocore: Request does not contain deterministic math syntax.',
          );
          continue;
        }

        try {
          const solved = await neurocore.solveMath({
            expression: routing.detectedMath.expression,
            operation: routing.detectedMath.operation,
            variable: routing.detectedMath.variable,
          });

          const deterministicReply = formatDeterministicMathReply(
            solved,
            routing.detectedMath,
          );

          if (routing.hybridMode) {
            const explanation = await explainVerifiedMathWithLlm(
              solved,
              routing.detectedMath,
              config,
              input.language ?? 'auto',
              input.mode ?? 'Concept Tutor',
            );

            if (explanation) {
              return {
                reply: `${deterministicReply}\n\n---\n\n${explanation.text}`,
                providerUsed: 'neurocore',
                primaryProvider: routing.primary,
                fallbackUsed: idx > 0,
                fallbackReason:
                  attemptErrors.length > 0 ? attemptErrors.join('; ') : undefined,
                routingReason: routing.reason,
                model: `neurocore-sympy + ${explanation.model}`,
                hybridUsed: true,
                enginesInvolved: ['neurocore', explanation.provider],
                requestId: solved.requestId,
              };
            }
          }

          return {
            reply: deterministicReply,
            providerUsed: 'neurocore',
            primaryProvider: routing.primary,
            fallbackUsed: idx > 0,
            fallbackReason:
              attemptErrors.length > 0 ? attemptErrors.join('; ') : undefined,
            routingReason: routing.reason,
            model: 'neurocore-sympy',
            hybridUsed: false,
            enginesInvolved: ['neurocore'],
            requestId: solved.requestId,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'NeuroCore error';
          if (
            err instanceof NeuroCoreClientError &&
            err.code === 'UPSTREAM_VALIDATION' &&
            input.provider === 'neurocore'
          ) {
            throw err;
          }
          attemptErrors.push(`neurocore: ${msg}`);
          continue;
        }
      }

      // Groq or Gemini path
      if (!config.groqApiKey && !config.geminiApiKey) {
        attemptErrors.push(
          `${candidate}: No AI provider keys are configured on the server. Set GROQ_API_KEY or GEMINI_API_KEY.`,
        );
        continue;
      }

      try {
        const result = await invokeLlmProvider(
          candidate,
          config,
          input.message,
          history,
          input.systemPrompt,
          input.maxTokens,
        );

        return {
          reply: result.text,
          providerUsed: candidate,
          primaryProvider: routing.primary,
          fallbackUsed: idx > 0,
          fallbackReason:
            attemptErrors.length > 0 ? attemptErrors.join('; ') : undefined,
          routingReason: routing.reason,
          model: result.model,
          hybridUsed: false,
          enginesInvolved: [candidate],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : `${candidate} error`;
        attemptErrors.push(`${candidate}: ${msg}`);
      }
    }

    if (
      attemptErrors.length === 2 &&
      !visited.has('neurocore') &&
      attemptErrors.every((e) => e.startsWith('groq:') || e.startsWith('gemini:'))
    ) {
      throw new Error(`Both AI providers failed (${attemptErrors.join('; ')}).`);
    }

    throw new Error(`All configured engines failed (${attemptErrors.join('; ')}).`);
  }

  return {
    getHealth() {
      const config = readConfig();
      return {
        status: 'ok',
        providers: {
          groqConfigured: Boolean(config.groqApiKey),
          geminiConfigured: Boolean(config.geminiApiKey),
        },
        models: {
          groq: config.groqModel,
          gemini: config.geminiModel,
        },
      };
    },

    async generateWithSystemPrompt(
      input: CustomPromptRequest,
    ): Promise<ChatResponsePayload> {
      return executeWithFallback(input);
    },

    async generateReply(input: ChatRequestInput): Promise<ChatResponsePayload> {
      const systemPrompt = buildTutorSystemPrompt(input.mode, input.language);
      return executeWithFallback({
        message: input.message,
        history: input.history,
        systemPrompt,
        provider: input.provider,
        taskType: input.taskType,
        mode: input.mode,
        language: input.language,
      });
    },
  };
}

export const createTriEngine = createDualAiEngine;
