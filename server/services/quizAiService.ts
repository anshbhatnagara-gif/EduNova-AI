import type { AiProviderName, AiTaskType, ProviderPreference } from '../types/ai';
import type {
  EvaluateQuizResponse,
  GenerateQuizInput,
  QuizDifficulty,
  QuizFormat,
  QuizLanguage,
  QuizQuestionKind,
  QuizQuestionReview,
  QuizQuestionWithKey,
  QuizTopicBreakdown,
  StoredQuizSession,
} from '../types/quiz';
import type { DualAiEngine } from './dualAiEngine';
import type { NeuroCoreClient } from './neurocoreClient';

const MAX_SHORT_MARKS = 10;
const SHORT_PASS_MARKS = 6;

const TRIVIAL_NON_ANSWERS = new Set([
  'idk',
  "i don't know",
  'i dont know',
  'dont know',
  "don't know",
  'no idea',
  'na',
  'n/a',
  'none',
  'nothing',
  'skip',
  'null',
  'test',
  'पता नहीं',
  'मुझे नहीं पता',
  'नहीं पता',
]);

interface RawQuizQuestionItem {
  type?: unknown;
  difficulty?: unknown;
  question?: unknown;
  options?: unknown;
  correctAnswer?: unknown;
  correctIndex?: unknown;
  explanation?: unknown;
}

interface RawEvaluationItem {
  questionId?: unknown;
  id?: unknown;
  marks?: unknown;
  isCorrect?: unknown;
  feedback?: unknown;
  missingConcepts?: unknown;
}

function stripJsonCodeFences(rawText: string): string {
  return rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function tokenizeConcepts(text: string): string[] {
  const matches =
    text
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
  const stop = new Set([
    'the',
    'is',
    'are',
    'was',
    'were',
    'and',
    'or',
    'of',
    'to',
    'in',
    'on',
    'for',
    'with',
    'from',
    'that',
    'this',
    'it',
    'as',
    'by',
    'an',
    'है',
    'हैं',
    'का',
    'की',
    'के',
    'को',
    'में',
    'से',
    'और',
    'एक',
    'यह',
    'वह',
  ]);
  return Array.from(
    new Set(matches.filter((t) => t.length >= 3 && !stop.has(t))),
  );
}

function isTrivialShortAnswer(answer: string): boolean {
  const normalized = answer.normalize('NFC').trim().toLowerCase();
  if (!normalized || normalized.length < 2) return true;
  if (TRIVIAL_NON_ANSWERS.has(normalized)) return true;
  // Require at least one Unicode letter or digit so non-Latin scripts (e.g., Hindi Devanagari) pass safely
  return !/[\p{L}\p{N}]/u.test(normalized);
}

function scoreShortConceptFallback(
  question: QuizQuestionWithKey,
  studentAnswer: string,
  language: QuizLanguage,
): {
  marks: number;
  isCorrect: boolean;
  feedback: string;
  missingConcepts: string[];
} {
  if (isTrivialShortAnswer(studentAnswer)) {
    const missing = tokenizeConcepts(question.correctAnswer).slice(0, 4);
    return {
      marks: 0,
      isCorrect: false,
      feedback:
        language === 'hi'
          ? 'उत्तर अधूरा या अप्रासंगिक है। नीचे दिए गए मॉडल उत्तर के मुख्य बिंदुओं का अभ्यास करें।'
          : 'Your response is incomplete or unrelated to the prompt. Review the model answer concepts below.',
      missingConcepts: missing,
    };
  }

  const refTokens = tokenizeConcepts(question.correctAnswer);
  const ansLower = studentAnswer.normalize('NFC').toLowerCase();
  const ansTokens = new Set(tokenizeConcepts(studentAnswer));

  if (ansLower.includes(question.correctAnswer.normalize('NFC').toLowerCase())) {
    return {
      marks: MAX_SHORT_MARKS,
      isCorrect: true,
      feedback:
        language === 'hi'
          ? 'सटीक और पूर्ण अवधारणात्मक उत्तर।'
          : 'Accurate and complete conceptual answer matching the reference concepts.',
      missingConcepts: [],
    };
  }

  const matched = refTokens.filter(
    (tok) => ansTokens.has(tok) || ansLower.includes(tok),
  );
  const missing = refTokens.filter((tok) => !matched.includes(tok)).slice(0, 4);

  const coverage = refTokens.length > 0 ? matched.length / refTokens.length : 0;
  const marks = Math.max(0, Math.min(MAX_SHORT_MARKS, Math.round(coverage * MAX_SHORT_MARKS)));
  const isCorrect = marks >= SHORT_PASS_MARKS;

  return {
    marks,
    isCorrect,
    feedback: isCorrect
      ? language === 'hi'
        ? `अच्छा उत्तर (${marks}/${MAX_SHORT_MARKS} अंक)। मुख्य अवधारणाएँ सही रूप से शामिल हैं।`
        : `Good conceptual coverage (${marks}/${MAX_SHORT_MARKS} marks). Core ideas align with the model answer.`
      : language === 'hi'
        ? `आंशिक या अपूर्ण उत्तर (${marks}/${MAX_SHORT_MARKS} अंक)। नीचे दिए गए छूटे हुए बिंदुओं को जोड़ें।`
        : `Needs stronger alignment (${marks}/${MAX_SHORT_MARKS} marks). Review the missing concepts and model answer below.`,
    missingConcepts: missing,
  };
}

function getQuizLanguageInstruction(language: QuizLanguage): string {
  if (language === 'hi') {
    return 'LANGUAGE REQUIREMENT: Write all questions, MCQ options, correct answers, and explanations in clear, natural Hindi (Devanagari script), keeping essential mathematical formulas or standard technical symbols accurate.';
  }
  return 'LANGUAGE REQUIREMENT: Write all questions, MCQ options, correct answers, and explanations in clear, student-friendly English.';
}

function getDifficultyInstruction(difficulty: QuizDifficulty): string {
  switch (difficulty) {
    case 'Foundational':
      return 'DIFFICULTY (FOUNDATIONAL): Focus on core definitions, basic recall, direct recognition, and fundamental conceptual clarity.';
    case 'Exam Challenge':
      return 'DIFFICULTY (EXAM CHALLENGE): Test multi-step synthesis, edge cases, applied problem-solving, subtle distinctions, and deep conceptual mastery.';
    case 'Intermediate':
    default:
      return 'DIFFICULTY (INTERMEDIATE): Combine conceptual understanding with moderate application, comparison, and cause-effect reasoning.';
  }
}

function getFormatInstruction(
  format: QuizFormat,
  count: number,
): string {
  if (format === 'Multiple Choice (MCQ)') {
    return `FORMAT REQUIREMENT: Generate ALL ${count} items with "type": "mcq" and exactly 4 distinct plausible "options" per question.`;
  }
  if (format === 'Short Concept') {
    return `FORMAT REQUIREMENT: Generate ALL ${count} items with "type": "short", an empty "options": [], and a concise 1-3 sentence reference answer in "correctAnswer". Ask conceptual why/how/compare questions rather than yes/no prompts.`;
  }
  const mcqCount = Math.max(1, Math.round(count * 0.6));
  const shortCount = Math.max(1, count - mcqCount);
  return `FORMAT REQUIREMENT (MIXED): Generate a balanced mix of approximately ${mcqCount} Multiple Choice ("type": "mcq" with 4 "options") and ${shortCount} Short Concept ("type": "short" with "options": []).`;
}

function selectQuizGenerationTaskType(input: GenerateQuizInput): AiTaskType {
  const hasSource = Boolean(input.sourceMaterial?.trim());
  if (
    hasSource ||
    input.questionFormat !== 'Multiple Choice (MCQ)' ||
    input.difficulty === 'Exam Challenge'
  ) {
    // Routes to Gemini primary in Auto mode for complex/exam/sourced/short-concept quizzes
    return 'pdf';
  }
  // Standard MCQs route to Groq primary for speed
  return 'quiz';
}

function resolveMcqCorrectAnswer(
  item: RawQuizQuestionItem,
  options: string[],
): string {
  if (
    typeof item.correctIndex === 'number' &&
    Number.isInteger(item.correctIndex) &&
    item.correctIndex >= 0 &&
    item.correctIndex < options.length
  ) {
    return options[item.correctIndex];
  }

  if (typeof item.correctAnswer === 'string') {
    const raw = item.correctAnswer.trim();
    const exact = options.find((opt) => opt.toLowerCase() === raw.toLowerCase());
    if (exact) return exact;

    const letterMatch = raw.match(/^(?:option\s*)?([A-Da-d])(?:[.):\s]|$)/);
    if (letterMatch) {
      const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < options.length) {
        return options[idx];
      }
    }

    const numericIdx = Number(raw);
    if (
      Number.isInteger(numericIdx) &&
      numericIdx >= 0 &&
      numericIdx < options.length
    ) {
      return options[numericIdx];
    }
  }

  return options[0];
}

export function parseGeneratedQuizJson(
  rawText: string,
  config: {
    questionFormat: QuizFormat;
    defaultDifficulty: QuizDifficulty;
    questionCount: number;
  },
): QuizQuestionWithKey[] {
  const cleaned = stripJsonCodeFences(rawText);
  const jsonMatch = /\{[\s\S]*\}|\[[\s\S]*\]/.exec(cleaned);
  if (!jsonMatch) {
    throw new Error('AI did not return valid structured quiz JSON.');
  }

  let parsed: { questions?: unknown[] } | unknown[];
  try {
    parsed = JSON.parse(jsonMatch[0]) as { questions?: unknown[] } | unknown[];
  } catch {
    throw new Error('AI returned malformed JSON while generating quiz questions.');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
      ? parsed.questions
      : null;

  if (!list || list.length === 0) {
    throw new Error('AI quiz response contained no questions.');
  }

  const normalized: QuizQuestionWithKey[] = [];
  const seenPrompts = new Set<string>();

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i] as RawQuizQuestionItem;
    if (!item || typeof item.question !== 'string') {
      continue;
    }

    const promptText = item.question.trim();
    const promptKey = promptText.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
    if (promptText.length < 6 || seenPrompts.has(promptKey)) {
      continue;
    }

    let kind: QuizQuestionKind;
    const rawType =
      typeof item.type === 'string' ? item.type.trim().toLowerCase() : '';

    if (config.questionFormat === 'Multiple Choice (MCQ)') {
      kind = 'mcq';
    } else if (config.questionFormat === 'Short Concept') {
      kind = 'short';
    } else {
      kind =
        rawType === 'short' || rawType === 'short concept' ? 'short' : 'mcq';
    }

    const rawDifficulty =
      typeof item.difficulty === 'string' ? item.difficulty.trim() : '';
    const difficulty: QuizDifficulty =
      rawDifficulty === 'Foundational' ||
      rawDifficulty === 'Intermediate' ||
      rawDifficulty === 'Exam Challenge'
        ? rawDifficulty
        : config.defaultDifficulty;

    const explanation =
      typeof item.explanation === 'string' && item.explanation.trim()
        ? item.explanation.trim()
        : 'Review this concept in your study notes.';

    if (kind === 'mcq') {
      if (!Array.isArray(item.options)) continue;
      const seenOpts = new Set<string>();
      const uniqueOptions: string[] = [];
      for (const rawOpt of item.options) {
        if (typeof rawOpt !== 'string') continue;
        const opt = rawOpt.trim();
        const optKey = opt.toLowerCase();
        if (!opt || seenOpts.has(optKey)) continue;
        seenOpts.add(optKey);
        uniqueOptions.push(opt);
      }

      if (uniqueOptions.length < 4) continue;
      const fourOptions = uniqueOptions.slice(0, 4);
      const correctAnswer = resolveMcqCorrectAnswer(item, fourOptions);

      seenPrompts.add(promptKey);
      normalized.push({
        id: `q-${normalized.length + 1}`,
        type: 'mcq',
        difficulty,
        question: promptText,
        options: fourOptions,
        correctAnswer,
        explanation,
      });
    } else {
      const correctAnswer =
        typeof item.correctAnswer === 'string' && item.correctAnswer.trim()
          ? item.correctAnswer.trim()
          : explanation;

      if (correctAnswer.length < 3) continue;

      seenPrompts.add(promptKey);
      normalized.push({
        id: `q-${normalized.length + 1}`,
        type: 'short',
        difficulty,
        question: promptText,
        options: [],
        correctAnswer,
        explanation,
      });
    }

    if (normalized.length >= config.questionCount) {
      break;
    }
  }

  if (normalized.length === 0) {
    throw new Error(
      'Unable to parse valid quiz questions from AI output. Please regenerate.',
    );
  }

  return normalized;
}

function buildPerformanceSummary(
  scorePercentage: number,
  language: QuizLanguage,
): string {
  if (language === 'hi') {
    if (scorePercentage >= 85) {
      return 'उत्कृष्ट प्रदर्शन! आपकी अवधारणाओं की समझ बहुत मजबूत है।';
    }
    if (scorePercentage >= 60) {
      return 'अच्छा प्रयास! गलत उत्तरों की व्याख्या देखकर कमजोर बिंदुओं को और मजबूत करें।';
    }
    return 'अभ्यास जारी रखें! नीचे दिए गए सही उत्तर और व्याख्या ध्यान से पढ़ें और क्विज़ दोबारा दें।';
  }

  if (scorePercentage >= 85) {
    return 'Excellent mastery! Your conceptual accuracy and exam readiness are strong.';
  }
  if (scorePercentage >= 60) {
    return 'Solid progress! Review the missed explanations below to sharpen full exam recall.';
  }
  return 'Keep building momentum! Study each detailed explanation below and retry the quiz to boost retention.';
}

export function createQuizAiService(
  engine: DualAiEngine,
  neurocoreClient?: NeuroCoreClient,
) {
  return {
    async generateQuiz(input: GenerateQuizInput): Promise<{
      questions: QuizQuestionWithKey[];
      providerUsed: AiProviderName;
      primaryProvider: AiProviderName;
      fallbackUsed: boolean;
      fallbackReason?: string;
      routingReason: string;
      model: string;
    }> {
      const topic = input.topic.trim();
      const sourceMaterial = input.sourceMaterial?.trim() ?? '';
      const taskType = selectQuizGenerationTaskType(input);
      const maxTokens =
        input.questionCount >= 15 ? 4096 : input.questionCount >= 10 ? 3072 : 2200;

      const groundingInstruction = sourceMaterial
        ? [
            'STRICT SOURCE GROUNDING:',
            '- Generate questions, answer choices, correct answers, and explanations ONLY from the provided Source Material / Key Concepts.',
            '- Do NOT invent external claims, facts, or numbers absent from the supplied text.',
          ].join('\n')
        : 'ACADEMIC ACCURACY: Generate original, accurate questions aligned strictly with verified academic concepts.';

      const avoidList = (input.avoidQuestions ?? [])
        .map((q) => q.trim().slice(0, 150))
        .filter(Boolean)
        .slice(0, 8);
      const avoidBlock =
        avoidList.length > 0
          ? `\n\nDo NOT repeat or paraphrase these recently practiced questions:\n${avoidList.map((q, idx) => `${idx + 1}. ${q}`).join('\n')}`
          : '';

      const systemPrompt = [
        `You are EduNova AI Quiz Engine creating exactly ${input.questionCount} distinct original practice questions on "${topic}".`,
        getFormatInstruction(input.questionFormat, input.questionCount),
        getDifficultyInstruction(input.difficulty),
        getQuizLanguageInstruction(input.language),
        groundingInstruction,
        'OUTPUT FORMAT (STRICT JSON ONLY — NO MARKDOWN PROSE):',
        'Return ONE valid JSON object matching this exact schema:',
        '{',
        '  "questions": [',
        '    {',
        '      "type": "mcq" | "short",',
        '      "difficulty": "Foundational" | "Intermediate" | "Exam Challenge",',
        '      "question": "Clear unique question text",',
        '      "options": ["Distinct Option A", "Distinct Option B", "Distinct Option C", "Distinct Option D"],',
        '      "correctAnswer": "Exact matching option text for mcq, or concise model answer for short",',
        '      "explanation": "Clear educational rationale explaining why the answer is correct"',
        '    }',
        '  ]',
        '}',
      ].join('\n\n');

      const userPrompt = sourceMaterial
        ? `Topic: ${topic}\nQuestion Count: ${input.questionCount}\nFormat: ${input.questionFormat}\nDifficulty: ${input.difficulty}${avoidBlock}\n\nSupplied Source Material:\n"""\n${sourceMaterial}\n"""\n\nGenerate the JSON quiz now.`
        : `Topic: ${topic}\nQuestion Count: ${input.questionCount}\nFormat: ${input.questionFormat}\nDifficulty: ${input.difficulty}${avoidBlock}\n\nGenerate the JSON quiz now.`;

      const result = await engine.generateWithSystemPrompt({
        message: userPrompt,
        history: [],
        systemPrompt,
        provider: input.provider ?? 'auto',
        taskType,
        mode: 'Exam Prep',
        language: input.language,
        routingMessage: sourceMaterial
          ? 'generate grounded document quiz questions'
          : input.questionFormat === 'Multiple Choice (MCQ)'
            ? 'generate fast quiz mcq questions'
            : 'design intermediate exam challenge short concept quiz',
        maxTokens,
      });

      const questions = parseGeneratedQuizJson(result.reply, {
        questionFormat: input.questionFormat,
        defaultDifficulty: input.difficulty,
        questionCount: input.questionCount,
      });

      return {
        questions,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        fallbackReason: result.fallbackReason,
        routingReason: result.routingReason,
        model: result.model,
      };
    },

    async evaluateSubmission(params: {
      session: StoredQuizSession;
      answers: Record<string, string>;
      durationSeconds: number;
      provider?: ProviderPreference;
    }): Promise<EvaluateQuizResponse> {
      const { session, answers, durationSeconds, provider } = params;

      const shortQuestionsForLlm = session.questions.filter((q) => {
        if (q.type !== 'short') return false;
        const ans = (answers[q.id] ?? '').trim();
        return ans.length > 0 && !isTrivialShortAnswer(ans);
      });

      const shortGradesMap = new Map<
        string,
        {
          marks: number;
          isCorrect: boolean;
          feedback: string;
          missingConcepts: string[];
        }
      >();
      let evaluationProviderUsed: AiProviderName | undefined;
      let evaluationFallbackUsed: boolean | undefined;

      if (shortQuestionsForLlm.length > 0) {
        const evalPayload = shortQuestionsForLlm.map((q) => ({
          questionId: q.id,
          question: q.question,
          referenceAnswer: q.correctAnswer,
          studentAnswer: (answers[q.id] ?? '').trim(),
        }));

        const systemPrompt = [
          'You are EduNova AI Quiz Grader evaluating student short-concept answers using a strict 0-10 rubric.',
          'SCORING CRITERIA (0-10 marks): 8-10 = complete & accurate; 6-7 = mostly correct key concept with minor omissions; 3-5 = partial/incomplete; 0-2 = incorrect, off-topic, or irrelevant.',
          session.sourceMaterial
            ? `Ground factual expectations strictly in this reference context when relevant:\n"""\n${session.sourceMaterial}\n"""`
            : 'Grade based on core conceptual accuracy rather than exact wording.',
          session.language === 'hi'
            ? 'Write "feedback" and "missingConcepts" in clear, encouraging Hindi (Devanagari script).'
            : 'Write "feedback" and "missingConcepts" in clear, encouraging English.',
          'Return ONLY valid JSON matching this schema:',
          '{ "evaluations": [ { "questionId": "q-1", "marks": 8, "isCorrect": true, "feedback": "Concise 1-2 sentence rubric feedback", "missingConcepts": ["Any missing point if <10"] } ] }',
        ].join('\n\n');

        try {
          const aiEvalResult = await engine.generateWithSystemPrompt({
            message: `Evaluate these student responses:\n${JSON.stringify(evalPayload, null, 2)}`,
            history: [],
            systemPrompt,
            provider: provider ?? 'auto',
            taskType: 'pdf',
            mode: 'Exam Prep',
            language: session.language,
            routingMessage: 'evaluate student short concept quiz answers step by step',
            maxTokens: 2048,
          });

          evaluationProviderUsed = aiEvalResult.providerUsed;
          evaluationFallbackUsed = aiEvalResult.fallbackUsed;

          const cleaned = stripJsonCodeFences(aiEvalResult.reply);
          const match = /\{[\s\S]*\}|\[[\s\S]*\]/.exec(cleaned);
          if (match) {
            const parsed = JSON.parse(match[0]) as
              | { evaluations?: unknown[] }
              | unknown[];
            const list = Array.isArray(parsed)
              ? parsed
              : Array.isArray(parsed?.evaluations)
                ? parsed.evaluations
                : [];

            for (const raw of list) {
              const item = raw as RawEvaluationItem;
              const qId =
                typeof item.questionId === 'string'
                  ? item.questionId
                  : typeof item.id === 'string'
                    ? item.id
                    : '';
              if (!qId) continue;

              const hasExplicitMarks =
                typeof item.marks === 'number' && Number.isFinite(item.marks);
              const clampedMarks = hasExplicitMarks
                ? Math.max(0, Math.min(MAX_SHORT_MARKS, Math.round(item.marks as number)))
                : item.isCorrect
                  ? MAX_SHORT_MARKS
                  : 2;
              const isCorrect = hasExplicitMarks
                ? clampedMarks >= SHORT_PASS_MARKS
                : Boolean(item.isCorrect);

              const missingConcepts = Array.isArray(item.missingConcepts)
                ? item.missingConcepts
                    .filter((m): m is string => typeof m === 'string')
                    .map((m) => m.trim())
                    .filter(Boolean)
                    .slice(0, 6)
                : [];

              shortGradesMap.set(qId, {
                marks: clampedMarks,
                isCorrect,
                feedback:
                  typeof item.feedback === 'string' && item.feedback.trim()
                    ? item.feedback.trim()
                    : isCorrect
                      ? 'Conceptually accurate answer.'
                      : 'Needs stronger alignment with the core concept.',
                missingConcepts,
              });
            }
          }
        } catch {
          // Graceful deterministic rubric fallback below if LLM evaluator fails or returns malformed JSON
          evaluationFallbackUsed = true;
        }
      }

      // Hybrid MCQ evaluation via NeuroCore deterministic quiz scorer (automatic TS fallback if unavailable)
      const mcqQuestions = session.questions.filter((q) => q.type === 'mcq');
      const neurocoreMcqGrades = new Map<
        string,
        { isCorrect: boolean; isUnanswered: boolean; userAnswer: string }
      >();
      let usedNeuroCoreMcq = false;
      let mcqTopicBreakdown: QuizTopicBreakdown[] | undefined;

      if (mcqQuestions.length > 0 && neurocoreClient) {
        try {
          const mcqResult = await neurocoreClient.scoreQuiz({
            questions: mcqQuestions.map((q) => ({
              id: q.id,
              question: q.question,
              options: q.options,
              correctAnswer: q.correctAnswer,
              topic: session.topic,
              difficulty: q.difficulty,
            })),
            answers,
          });
          for (const g of mcqResult.questionGrades) {
            neurocoreMcqGrades.set(g.questionId, {
              isCorrect: g.isCorrect,
              isUnanswered: g.isUnanswered,
              userAnswer: g.userAnswer,
            });
          }
          mcqTopicBreakdown = mcqResult.topicBreakdown;
          usedNeuroCoreMcq = true;
        } catch {
          // Graceful fallback to local deterministic MCQ comparison below
        }
      }

      let correctCount = 0;
      let incorrectCount = 0;
      let unansweredCount = 0;

      const reviews: QuizQuestionReview[] = session.questions.map((q) => {
        const rawUserAnswer = answers[q.id];
        const userAnswer =
          typeof rawUserAnswer === 'string' ? rawUserAnswer.trim() : '';

        if (q.type === 'mcq') {
          const ncGrade = neurocoreMcqGrades.get(q.id);
          const isUnanswered = ncGrade ? ncGrade.isUnanswered : !userAnswer;
          if (isUnanswered) {
            unansweredCount += 1;
            return {
              questionId: q.id,
              type: q.type,
              difficulty: q.difficulty,
              question: q.question,
              options: q.options,
              userAnswer: '',
              correctAnswer: q.correctAnswer,
              modelAnswer: q.correctAnswer,
              explanation: q.explanation,
              isCorrect: false,
              isUnanswered: true,
              marks: 0,
              maxMarks: 1,
            };
          }

          const isCorrect = ncGrade
            ? ncGrade.isCorrect
            : userAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
          if (isCorrect) {
            correctCount += 1;
          } else {
            incorrectCount += 1;
          }
          return {
            questionId: q.id,
            type: q.type,
            difficulty: q.difficulty,
            question: q.question,
            options: q.options,
            userAnswer: ncGrade ? ncGrade.userAnswer : userAnswer,
            correctAnswer: q.correctAnswer,
            modelAnswer: q.correctAnswer,
            explanation: q.explanation,
            isCorrect,
            isUnanswered: false,
            marks: isCorrect ? 1 : 0,
            maxMarks: 1,
          };
        }

        if (!userAnswer) {
          unansweredCount += 1;
          return {
            questionId: q.id,
            type: q.type,
            difficulty: q.difficulty,
            question: q.question,
            options: q.options,
            userAnswer: '',
            correctAnswer: q.correctAnswer,
            modelAnswer: q.correctAnswer,
            explanation: q.explanation,
            isCorrect: false,
            isUnanswered: true,
            marks: 0,
            maxMarks: MAX_SHORT_MARKS,
            missingConcepts: tokenizeConcepts(q.correctAnswer).slice(0, 4),
          };
        }

        const aiVerdict =
          shortGradesMap.get(q.id) ??
          scoreShortConceptFallback(q, userAnswer, session.language);

        if (aiVerdict.isCorrect) {
          correctCount += 1;
        } else {
          incorrectCount += 1;
        }

        return {
          questionId: q.id,
          type: q.type,
          difficulty: q.difficulty,
          question: q.question,
          options: q.options,
          userAnswer,
          correctAnswer: q.correctAnswer,
          modelAnswer: q.correctAnswer,
          explanation: q.explanation,
          isCorrect: aiVerdict.isCorrect,
          isUnanswered: false,
          marks: aiVerdict.marks,
          maxMarks: MAX_SHORT_MARKS,
          missingConcepts: aiVerdict.missingConcepts,
          aiFeedback: aiVerdict.feedback,
        };
      });

      const totalQuestions = session.questions.length;
      const scorePercentage =
        totalQuestions > 0
          ? Math.round((correctCount / totalQuestions) * 100)
          : 0;

      const computedBreakdown: QuizTopicBreakdown[] =
        mcqTopicBreakdown && mcqQuestions.length === totalQuestions
          ? mcqTopicBreakdown
          : [
              {
                topic: session.topic,
                total: totalQuestions,
                correct: correctCount,
                incorrect: incorrectCount,
                unanswered: unansweredCount,
                accuracyPercentage: scorePercentage,
              },
            ];

      return {
        quizId: session.quizId,
        topic: session.topic,
        questionFormat: session.questionFormat,
        difficulty: session.difficulty,
        language: session.language,
        totalQuestions,
        correctCount,
        incorrectCount,
        unansweredCount,
        scorePercentage,
        durationSeconds: Math.max(0, Math.round(durationSeconds)),
        performanceSummary: buildPerformanceSummary(
          scorePercentage,
          session.language,
        ),
        reviews,
        evaluationProviderUsed:
          evaluationProviderUsed ?? (usedNeuroCoreMcq ? 'neurocore' : undefined),
        evaluationFallbackUsed,
        mcqScoringEngine:
          mcqQuestions.length > 0
            ? usedNeuroCoreMcq
              ? 'neurocore'
              : 'local-fallback'
            : undefined,
        topicBreakdown: computedBreakdown,
      };
    },
  };
}
