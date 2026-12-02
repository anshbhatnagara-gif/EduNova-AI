import type { AiTaskType, ProviderPreference } from '../types/ai';
import type {
  GenerateNotesInput,
  GenerateNotesResponse,
  NoteDetailLevel,
  NoteLanguage,
  NoteOutputStyle,
} from '../types/notes';
import type { DualAiEngine } from './dualAiEngine';

function getStyleInstructions(style: NoteOutputStyle): string {
  switch (style) {
    case 'Cornell Notes':
      return [
        'FORMAT REQUIREMENT — CORNELL NOTES:',
        '- Structure the output strictly in Cornell Notes format.',
        '- Start with a `#` title and a brief metadata line (Topic, Focus).',
        '- Create a `## Cues & Detailed Notes` section containing a clean 2-column Markdown table: `| Cues / Study Questions | Detailed Notes & Explanations |` covering each major subtopic with recall prompts/keywords on the left and clear definitions, explanations, examples, and formulas on the right.',
        '- Include a `## Key Definitions & Formulas` section if relevant.',
        '- End with a `## Summary Synthesis` section giving a tight 3-5 sentence recap.',
      ].join('\n');

    case 'Formula Sheet':
      return [
        'FORMAT REQUIREMENT — FORMULA SHEET:',
        '- Structure the output strictly as a high-utility Formula & Equation Reference Sheet.',
        '- Include a `## Core Equations & Formulas` Markdown table with columns: `| Concept / Law | Formula | Variables & Units | When / How to Apply |`.',
        '- Include `## Important Constants & Definitions` as concise bullet points.',
        '- Include `## Worked Examples` showing step-by-step substitution with units.',
        '- Include `## Common Pitfalls & Sign Conventions` for quick exam checks.',
      ].join('\n');

    case 'Quick Revision Brief':
      return [
        'FORMAT REQUIREMENT — QUICK REVISION BRIEF:',
        '- Structure the output as a fast, high-yield last-minute revision brief.',
        '- Include `## 60-Second Overview` (2-3 crisp sentences).',
        '- Include `## High-Yield Bullet Summary` (short scannable bullets with **bold** anchor terms).',
        '- Include `## Key Definitions & Formulas` (only the essentials).',
        '- Include `## Common Exam Mistakes to Avoid` and `## 3 Self-Check Questions` (with concise answers).',
      ].join('\n');

    case 'Structured Outline':
    default:
      return [
        'FORMAT REQUIREMENT — STRUCTURED OUTLINE:',
        '- Structure the output strictly as a hierarchical Markdown study outline.',
        '- Use clear Markdown headings (`#`, `##`, `###`) with nested bullet points and bold key terms.',
        '- Cover core concepts, important definitions, intuitive examples, and relevant formulas or step-by-step mechanisms.',
        '- Include a comparison Markdown table if contrasting two or more processes/models makes it clearer.',
        '- End with `## Key Takeaways` summarizing the main ideas.',
      ].join('\n');
  }
}

function getDetailInstructions(detailLevel: NoteDetailLevel): string {
  if (detailLevel === 'short') {
    return 'DEPTH REQUIREMENT (SHORT): Keep the study guide concise, high-yield, and tightly focused (roughly 250–450 words) without unnecessary fluff while still preserving every essential definition or formula.';
  }
  return 'DEPTH REQUIREMENT (DETAILED): Provide a thorough, comprehensive study guide with deep explanations, intuitive analogies, step-by-step reasoning, clear worked examples, and relevant formulas or code blocks where appropriate.';
}

function getLanguageInstructions(language: NoteLanguage): string {
  if (language === 'hi') {
    return 'LANGUAGE REQUIREMENT (HINDI): Write the complete study guide, headings, explanations, and takeaways in clear, natural Hindi (Devanagari script). Keep universally recognized scientific symbols, formulas, code snippets, or key technical English terms alongside Hindi where helpful for exams.';
  }
  return 'LANGUAGE REQUIREMENT (ENGLISH): Write in clear, well-structured, student-friendly English.';
}

function selectNotesTaskType(input: GenerateNotesInput): AiTaskType {
  const hasSource = Boolean(input.sourceMaterial?.trim());
  if (
    hasSource ||
    input.style === 'Formula Sheet' ||
    input.style === 'Cornell Notes' ||
    input.detailLevel === 'detailed'
  ) {
    // Routes to Gemini first in Auto mode for complex/document-grounded synthesis
    return 'pdf';
  }

  // Quick Revision Brief & short general outlines route to Groq first for low latency
  return 'quiz';
}

export function createNotesAiService(engine: DualAiEngine) {
  return {
    async generateNotes(
      input: GenerateNotesInput,
    ): Promise<GenerateNotesResponse> {
      const topic = input.topic.trim();
      const sourceMaterial = input.sourceMaterial?.trim() ?? '';
      const provider: ProviderPreference = input.provider ?? 'auto';
      const taskType = selectNotesTaskType(input);

      const groundingInstruction = sourceMaterial
        ? [
            'SOURCE GROUNDING RULES (STRICT):',
            '- The student supplied Source Outline / Key Concepts below.',
            '- Anchor the generated notes directly to the topics, scope, terminology, and facts present in the supplied source material.',
            '- Do NOT invent source-specific statistics, lecture quotes, citations, dataset values, or historical dates that are absent from the source material.',
            '- If the supplied source is brief, organize and clarify those supplied concepts accurately without fabricating facts attributed to the source.',
          ].join('\n')
        : 'GENERAL STUDY GUIDE RULES: Explain accurately from standard academic knowledge. If a topic is ambiguous, note assumptions clearly rather than inventing niche specifics.';

      const systemPrompt = [
        'You are EduNova AI, an expert academic study-guide architect.',
        'Create clean, exam-ready Markdown study notes tailored for students.',
        'FORMATTING RULES:',
        '- Produce valid GitHub-Flavored Markdown (headings, bold keywords, bullet lists, numbered lists, Markdown tables, and fenced code blocks where helpful).',
        '- For mathematical or scientific formulas, use clean Unicode math notation (e.g., E = mc², ΔG = ΔH - TΔS, v = u + at, √, π, →, ≥) inside tables or clean inline/block formatting rather than raw unrendered TeX commands.',
        getStyleInstructions(input.style),
        getDetailInstructions(input.detailLevel),
        getLanguageInstructions(input.language),
        groundingInstruction,
      ].join('\n\n');

      const userPrompt = sourceMaterial
        ? `Course or Topic Title: ${topic}\nOutput Style: ${input.style}\nDetail Level: ${input.detailLevel}\n\nSupplied Source Outline / Key Concepts:\n"""\n${sourceMaterial}\n"""\n\nGenerate the study notes now.`
        : `Course or Topic Title: ${topic}\nOutput Style: ${input.style}\nDetail Level: ${input.detailLevel}\n\nGenerate well-structured study notes for this topic now.`;

      const result = await engine.generateWithSystemPrompt({
        message: userPrompt,
        history: [],
        systemPrompt,
        provider,
        taskType,
        language: input.language,
        routingMessage:
          taskType === 'pdf'
            ? `comprehensive ${input.style} study guide step by step document`
            : `quick revision brief quiz summary for ${topic}`,
      });

      return {
        notes: result.reply,
        topic,
        style: input.style,
        language: input.language,
        detailLevel: input.detailLevel,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        fallbackReason: result.fallbackReason,
        routingReason: result.routingReason,
        model: result.model,
      };
    },
  };
}
