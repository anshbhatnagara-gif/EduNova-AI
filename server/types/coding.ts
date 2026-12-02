import type { AiLanguage, AiProviderName, ProviderPreference } from './ai';
import type {
  CodingAnalyzeResponse,
  CodingComplexityResponse,
  CodingTestCasesResponse,
} from './neurocore';

export type CodingAction =
  | 'qa'
  | 'generate'
  | 'debug'
  | 'explain'
  | 'review'
  | 'analyze'
  | 'complexity'
  | 'test-cases';

export interface CodingWorkflowMeta {
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  fallbackReason?: string;
  routingReason: string;
  model: string;
  hybridUsed: boolean;
  enginesInvolved: AiProviderName[];
  neurocoreAvailable: boolean;
  promptInjectionWarning: boolean;
  verificationDisclaimer: string;
  requestId?: string;
}

export interface CodingAnalyzeApiResponse extends CodingWorkflowMeta {
  deterministicAnalysis: CodingAnalyzeResponse | null;
  aiRecommendations?: string;
}

export interface CodingDebugApiResponse extends CodingWorkflowMeta {
  deterministicAnalysis: CodingAnalyzeResponse | null;
  debugAnalysis: string;
}

export interface CodingExplainApiResponse extends CodingWorkflowMeta {
  deterministicAnalysis: CodingAnalyzeResponse | null;
  complexitySummary: CodingComplexityResponse | null;
  explanation: string;
}

export interface CodingGenerateApiResponse extends CodingWorkflowMeta {
  generatedReply: string;
  extractedCode: string | null;
  staticValidation: CodingAnalyzeResponse | null;
}

export interface CodingTestCasesApiResponse extends CodingWorkflowMeta {
  deterministicTests: CodingTestCasesResponse | null;
  aiEnhancedTests?: string;
}

export interface CodingRouteInput {
  code?: string;
  prompt?: string;
  errorMessage?: string;
  language?: string;
  provider?: ProviderPreference;
  outputLanguage?: AiLanguage;
  difficulty?: 'basic' | 'intermediate' | 'advanced';
  includeReview?: boolean;
  enhanceWithAi?: boolean;
  maxCases?: number;
}
