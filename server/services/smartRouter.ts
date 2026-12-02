import type {
  AiLanguage,
  AiProviderName,
  AiTaskType,
  ProviderPreference,
  TutorMode,
} from '../types/ai';
import type { CodingAction } from '../types/coding';
import type { MathOperation } from '../types/neurocore';

export interface DetectedMathIntent {
  expression: string;
  operation: MathOperation;
  variable: string;
  explanationRequested: boolean;
}

export interface RoutingDecision {
  primary: AiProviderName;
  secondary: AiProviderName;
  fallbackChain: AiProviderName[];
  hybridMode: boolean;
  reason: string;
  detectedMath?: DetectedMathIntent;
}

const CODING_OR_DOC_PATTERN =
  /```|function\s+|const\s+|class\s+|import\s+|def\s+|algorithm|complexity|debug|stack trace|typescript|javascript|python|java\b|c\+\+|sql\b|document|passage|pdf|research paper|summarize\s+this/i;

const COMPLEX_CODING_REASONING_PATTERN =
  /multi[\s-]?file|architecture|refactor|concurren|thread|deadlock|race\s+condition|distributed|dynamic\s+programming|graph|tree|backtrack|memory\s+leak|big[\s-]?o|time\s+complexity|optimize/i;

const COMPLEX_EXPLANATION_PATTERN =
  /step[\s-]by[\s-]step|in\s+detail|deep\s+dive|derive|derivation|proof|prove\s+that|architecture|compare\s+and\s+contrast|comprehensive/i;

const QUIZ_OR_QUICK_PATTERN =
  /\bquiz\b|\bmcq\b|multiple\s+choice|practice\s+questions?|flashcards?/i;

const MATH_COMMAND_PATTERN =
  /^(?:please\s+)?(?:(solve|simplify|evaluate|calculate|compute))\s+(?:this\s+(?:equation|expression|math)?\s*:?\s*)?(.+)$/i;

const SAFE_MATH_EXPRESSION_CHARS = /^[A-Za-z0-9_+\-*/^()=.,\s]+$/;
const MATH_OPERATOR_OR_FUNC =
  /[+\-*/^=]|\b(?:sqrt|sin|cos|tan|asin|acos|atan|log|ln|exp|floor|ceiling|factorial)\s*\(/i;
const EXPLANATION_REQUEST_PATTERN =
  /\b(explain|explanation|step[\s-]by[\s-]step|steps|why|how|show\s+working|walk\s+through)\b/i;

function inferTargetVariable(expr: string, explicitVar?: string): string {
  if (explicitVar && /^[A-Za-z][A-Za-z0-9_]*$/.test(explicitVar)) {
    return explicitVar;
  }
  const strippedFuncs = expr.replace(
    /\b(?:sqrt|sin|cos|tan|asin|acos|atan|log|ln|exp|floor|ceiling|factorial|pi|e)\b/gi,
    ' ',
  );
  const vars: string[] =
    strippedFuncs.match(/\b[A-Za-z][A-Za-z0-9_]*\b/g) ?? [];
  if (vars.includes('x')) return 'x';
  return vars[0] ?? 'x';
}

function hasAnyVariable(expr: string): boolean {
  const stripped = expr.replace(
    /\b(?:sqrt|sin|cos|tan|asin|acos|atan|log|ln|exp|floor|ceiling|factorial|pi|e)\b/gi,
    ' ',
  );
  return /\b[A-Za-z][A-Za-z0-9_]*\b/.test(stripped);
}

/**
 * High-precision detector for deterministic arithmetic, simplification, and equations
 * eligible for NeuroCore AST + SymPy execution (never triggers on general prose).
 */
export function detectMathIntent(
  rawMessage: string,
  mode?: TutorMode,
): DetectedMathIntent | undefined {
  const trimmed = rawMessage.trim();
  if (!trimmed || trimmed.length > 260) {
    return undefined;
  }

  const explanationRequested =
    EXPLANATION_REQUEST_PATTERN.test(trimmed) || mode === 'Step-by-Step';

  let working = trimmed.replace(/[?.!]+$/, '').trim();

  // Check for explicit "for <var>" suffix (e.g. "solve t^2 - 4 = 0 for t")
  let explicitVar: string | undefined;
  const forVarMatch = working.match(/\s+for\s+([A-Za-z][A-Za-z0-9_]*)$/i);
  if (forVarMatch) {
    explicitVar = forVarMatch[1];
    working = working.slice(0, forVarMatch.index).trim();
  }

  // Strip conversational explanation suffixes (e.g. "solve 2x + 3 = 11 and explain step by step")
  working = working
    .replace(
      /\s*(?:,|and|with)?\s*(?:please\s+)?(?:explain(?:\s+it)?(?:\s+simply|\s+step[\s-]by[\s-]step)?|step[\s-]by[\s-]step(?:\s+explanation)?|show\s+(?:the\s+)?steps|with\s+explanation)\s*$/i,
      '',
    )
    .trim();

  let operationHint: MathOperation | undefined;
  const cmdMatch = working.match(MATH_COMMAND_PATTERN);
  if (cmdMatch) {
    const verb = cmdMatch[1].toLowerCase();
    working = cmdMatch[2].trim();
    if (verb === 'solve') operationHint = 'solve';
    else if (verb === 'simplify') operationHint = 'simplify';
    else operationHint = 'evaluate';
  } else if (/^what\s+is\s+/i.test(working)) {
    working = working.replace(/^what\s+is\s+/i, '').trim();
  }

  if (!working || working.length > 250) {
    return undefined;
  }

  // Must look purely like a mathematical expression/equation, not prose
  if (
    !SAFE_MATH_EXPRESSION_CHARS.test(working) ||
    !MATH_OPERATOR_OR_FUNC.test(working)
  ) {
    return undefined;
  }

  // Reject multi-word non-math sequences separated by plain spaces without operators (e.g. "how does gravity work")
  const words = working
    .replace(/[+\-*/^()=.,0-9]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const nonMathWords = words.filter(
    (w) =>
      !/^(?:x|y|z|a|b|c|t|n|u|v|r|pi|e|sqrt|sin|cos|tan|asin|acos|atan|log|ln|exp|floor|ceiling|factorial)$/i.test(
        w,
      ),
  );
  if (nonMathWords.length > 0 && !cmdMatch) {
    return undefined;
  }

  const containsEquals = working.includes('=');
  if (containsEquals) {
    return {
      expression: working,
      operation: 'solve',
      variable: inferTargetVariable(working, explicitVar),
      explanationRequested,
    };
  }

  const containsVar = hasAnyVariable(working);
  const operation: MathOperation =
    operationHint === 'solve' && containsVar
      ? 'solve'
      : operationHint === 'evaluate' && !containsVar
        ? 'evaluate'
        : containsVar
          ? 'simplify'
          : 'evaluate';

  return {
    expression: working,
    operation,
    variable: inferTargetVariable(working, explicitVar),
    explanationRequested,
  };
}

export class TriEngineRouter {
  route(params: {
    provider: ProviderPreference;
    taskType: AiTaskType;
    mode: TutorMode;
    message: string;
    codingAction?: CodingAction;
    codingComplexityHint?: 'basic' | 'intermediate' | 'advanced';
  }): RoutingDecision {
    const {
      provider,
      taskType,
      mode,
      message,
      codingAction,
      codingComplexityHint,
    } = params;
    const detectedMath = detectMathIntent(message, mode);

    // Explicit provider selection (guarantees no infinite loop: bounded fallback chain)
    if (provider === 'groq') {
      return {
        primary: 'groq',
        secondary: 'gemini',
        fallbackChain: ['groq', 'gemini'],
        hybridMode: false,
        reason: 'User selected Groq directly (with Gemini automatic fallback).',
      };
    }

    if (provider === 'gemini') {
      return {
        primary: 'gemini',
        secondary: 'groq',
        fallbackChain: ['gemini', 'groq'],
        hybridMode: false,
        reason: 'User selected Gemini directly (with Groq automatic fallback).',
      };
    }

    if (provider === 'neurocore') {
      return {
        primary: 'neurocore',
        secondary: 'gemini',
        fallbackChain: ['neurocore', 'gemini', 'groq'],
        hybridMode: Boolean(detectedMath?.explanationRequested),
        detectedMath,
        reason:
          'User selected NeuroCore directly (deterministic engine with Gemini/Groq fallback).',
      };
    }

    // Automatic Tri-Engine task-based routing

    // 1. NeuroCore-first domains: explicit math task or detected deterministic math
    if (taskType === 'math' || detectedMath) {
      const hybridMode = Boolean(detectedMath?.explanationRequested);
      return {
        primary: 'neurocore',
        secondary: 'gemini',
        fallbackChain: ['neurocore', 'gemini', 'groq'],
        hybridMode,
        detectedMath,
        reason: hybridMode
          ? 'Tri-Engine hybrid routing: NeuroCore solves deterministically and Gemini/Groq explains.'
          : 'Smart routing chose NeuroCore for deterministic mathematical calculation/solving.',
      };
    }

    // 2. Other algorithmic NeuroCore domains
    if (
      taskType === 'study' ||
      taskType === 'flashcards' ||
      taskType === 'retrieval'
    ) {
      return {
        primary: 'neurocore',
        secondary: 'gemini',
        fallbackChain: ['neurocore', 'gemini', 'groq'],
        hybridMode: true,
        reason: `Smart routing chose NeuroCore for deterministic ${taskType} intelligence.`,
      };
    }

    // 3. Dedicated Tri-Engine Coding sub-task routing
    if (taskType === 'coding' && codingAction) {
      if (
        codingAction === 'analyze' ||
        codingAction === 'complexity' ||
        codingAction === 'test-cases'
      ) {
        return {
          primary: 'neurocore',
          secondary: 'gemini',
          fallbackChain: ['neurocore', 'gemini', 'groq'],
          hybridMode: codingAction !== 'analyze',
          reason: `Smart routing chose NeuroCore for deterministic coding ${codingAction}.`,
        };
      }

      if (codingAction === 'debug' || codingAction === 'review') {
        return {
          primary: 'gemini',
          secondary: 'groq',
          fallbackChain: ['gemini', 'groq'],
          hybridMode: true,
          reason: `Smart routing chose Gemini + NeuroCore hybrid reasoning for coding ${codingAction}.`,
        };
      }

      const isAdvancedCoding =
        codingComplexityHint === 'advanced' ||
        COMPLEX_CODING_REASONING_PATTERN.test(message) ||
        (codingComplexityHint !== 'basic' &&
          (COMPLEX_EXPLANATION_PATTERN.test(message) ||
            mode === 'Step-by-Step' ||
            message.length > 260));

      if (codingAction === 'generate' || codingAction === 'qa') {
        if (isAdvancedCoding) {
          return {
            primary: 'gemini',
            secondary: 'groq',
            fallbackChain: ['gemini', 'groq'],
            hybridMode: codingAction === 'generate',
            reason: `Smart routing chose Gemini for complex coding ${codingAction}.`,
          };
        }
        return {
          primary: 'groq',
          secondary: 'gemini',
          fallbackChain: ['groq', 'gemini'],
          hybridMode: codingAction === 'generate',
          reason: `Smart routing chose Groq for fast coding ${codingAction}.`,
        };
      }

      if (codingAction === 'explain') {
        return {
          primary: isAdvancedCoding ? 'gemini' : 'groq',
          secondary: isAdvancedCoding ? 'groq' : 'gemini',
          fallbackChain: isAdvancedCoding ? ['gemini', 'groq'] : ['groq', 'gemini'],
          hybridMode: true,
          reason: isAdvancedCoding
            ? 'Smart routing chose Gemini + NeuroCore for complex code explanation.'
            : 'Smart routing chose Groq + NeuroCore for concise code explanation.',
        };
      }
    }

    // 4. Gemini-first domains: general coding, PDF synthesis, deep reasoning
    if (taskType === 'coding' || taskType === 'pdf') {
      return {
        primary: 'gemini',
        secondary: 'groq',
        fallbackChain: ['gemini', 'groq'],
        hybridMode: taskType === 'pdf',
        reason: `Smart routing chose Gemini for ${taskType} reasoning.`,
      };
    }

    // 4. Groq-first domains: fast quiz generation & rapid practice
    if (taskType === 'quiz' || QUIZ_OR_QUICK_PATTERN.test(message)) {
      return {
        primary: 'groq',
        secondary: 'gemini',
        fallbackChain: ['groq', 'gemini'],
        hybridMode: taskType === 'quiz',
        reason: 'Smart routing chose Groq for fast quiz and practice generation.',
      };
    }

    // 5. Gemini-first for complex/detailed/code prompts or long context
    if (
      CODING_OR_DOC_PATTERN.test(message) ||
      COMPLEX_EXPLANATION_PATTERN.test(message) ||
      mode === 'Step-by-Step' ||
      message.length > 260
    ) {
      return {
        primary: 'gemini',
        secondary: 'groq',
        fallbackChain: ['gemini', 'groq'],
        hybridMode: false,
        reason:
          'Smart routing chose Gemini for detailed step-by-step, coding, or document explanation.',
      };
    }

    // 6. Groq-first default: quick doubts, summaries, conversational tutoring
    return {
      primary: 'groq',
      secondary: 'gemini',
      fallbackChain: ['groq', 'gemini'],
      hybridMode: false,
      reason: 'Smart routing chose Groq as primary engine for fast tutoring.',
    };
  }
}

export const defaultTriEngineRouter = new TriEngineRouter();

export function selectAiProviders(params: {
  provider: ProviderPreference;
  taskType: AiTaskType;
  mode: TutorMode;
  message: string;
}): RoutingDecision {
  return defaultTriEngineRouter.route(params);
}

export function buildTutorSystemPrompt(
  mode: TutorMode,
  language: AiLanguage,
): string {
  const modeGuidance =
    mode === 'Step-by-Step'
      ? 'Break concepts down into numbered, intuitive steps with clear mini-examples before summarizing.'
      : mode === 'Exam Prep'
        ? 'Focus on high-yield definitions, common exam pitfalls, and a brief self-check question at the end.'
        : 'Explain clearly using student-friendly analogies, structured bullet points, and concise takeaways.';

  const languageGuidance =
    language === 'hi'
      ? 'Respond in clear, natural Hindi (Devanagari script) using student-friendly language. Keep essential technical terms easy to understand.'
      : language === 'en'
        ? 'Respond in clear, encouraging, student-friendly English.'
        : 'Respond in Hindi (Devanagari or matching the student script) if the student asks in Hindi/Hinglish, or in clear student-friendly English if the student asks in English.';

  return [
    'You are EduNova AI, an intelligent, encouraging educational study companion.',
    'Give accurate, clear, well-structured explanations tailored for students.',
    modeGuidance,
    languageGuidance,
    'If you are unsure about a detail, state so honestly rather than fabricating facts.',
  ].join(' ');
}
