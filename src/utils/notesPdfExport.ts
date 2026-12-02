import { jsPDF } from 'jspdf';
import type {
  NoteDetailLevel,
  NoteLanguage,
  NoteOutputStyle,
} from '../services/notesService';

export interface ExportNotesPdfOptions {
  title: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  content: string;
  generatedDate?: string;
}

type ParsedBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list-item'; bullet: string; text: string; indent: number }
  | { type: 'blockquote'; text: string }
  | { type: 'code'; language: string; lines: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' };

const NON_WINANSI_SCRIPT_REGEX = /[\u0900-\u097F\u0980-\u0DFF]/;

const MATH_AND_PUNCTUATION_MAP: Array<[RegExp, string]> = [
  [/→|⟶/g, ' -> '],
  [/←|⟵/g, ' <- '],
  [/↔|⇔/g, ' <-> '],
  [/⇒/g, ' => '],
  [/≥/g, '>='],
  [/≤/g, '<='],
  [/≠/g, '!='],
  [/≈/g, '~='],
  [/±/g, '+/-'],
  [/×/g, ' x '],
  [/÷/g, ' / '],
  [/√/g, 'sqrt'],
  [/∞/g, 'infinity'],
  [/∑/g, 'Sum'],
  [/∏/g, 'Prod'],
  [/∫/g, 'Integral'],
  [/Δ/g, 'Delta '],
  [/π/g, 'pi'],
  [/α/g, 'alpha'],
  [/β/g, 'beta'],
  [/γ/g, 'gamma'],
  [/θ/g, 'theta'],
  [/λ/g, 'lambda'],
  [/μ/g, 'mu'],
  [/σ/g, 'sigma'],
  [/Ω/g, 'Ohm'],
  [/°/g, ' deg'],
  [/²/g, '^2'],
  [/³/g, '^3'],
  [/¹/g, '^1'],
  [/⁰/g, '^0'],
  [/[“”]/g, '"'],
  [/[‘’]/g, "'"],
  [/—|–/g, ' - '],
  [/•/g, '*'],
  [/…/g, '...'],
];

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .trim();
}

function normalizeForPdfVectorFont(text: string): string {
  let out = stripInlineMarkdown(text);
  for (const [pattern, replacement] of MATH_AND_PUNCTUATION_MAP) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function parseTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

export function parseMarkdownBlocks(markdown: string): ParsedBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    // Fenced code or formula blocks
    const fenceMatch = trimmed.match(/^```([\w+-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || 'code';
      const codeLines: string[] = [];
      idx += 1;
      while (idx < lines.length && !lines[idx].trim().startsWith('```')) {
        codeLines.push(lines[idx]);
        idx += 1;
      }
      idx += 1;
      blocks.push({ type: 'code', language, lines: codeLines });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      idx += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      idx += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      idx + 1 < lines.length &&
      isTableSeparatorLine(lines[idx + 1])
    ) {
      const headers = parseTableCells(trimmed);
      idx += 2;
      const rows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().includes('|')) {
        rows.push(parseTableCells(lines[idx]));
        idx += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (idx < lines.length && lines[idx].trim().startsWith('>')) {
        quoteLines.push(lines[idx].trim().replace(/^>\s?/, ''));
        idx += 1;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ') });
      continue;
    }

    // Unordered or ordered list item
    const bulletMatch = rawLine.match(/^(\s*)([-*+])\s+(.+)$/);
    if (bulletMatch) {
      const indent = Math.min(2, Math.floor(bulletMatch[1].length / 2));
      blocks.push({
        type: 'list-item',
        bullet: '-',
        text: bulletMatch[3].trim(),
        indent,
      });
      idx += 1;
      continue;
    }

    const orderedMatch = rawLine.match(/^(\s*)(\d+\.)\s+(.+)$/);
    if (orderedMatch) {
      const indent = Math.min(2, Math.floor(orderedMatch[1].length / 2));
      blocks.push({
        type: 'list-item',
        bullet: orderedMatch[2],
        text: orderedMatch[3].trim(),
        indent,
      });
      idx += 1;
      continue;
    }

    // Paragraph (gather contiguous non-special lines)
    const paraLines: string[] = [trimmed];
    idx += 1;
    while (idx < lines.length) {
      const nextRaw = lines[idx];
      const nextTrimmed = nextRaw.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('#') ||
        nextTrimmed.startsWith('```') ||
        nextTrimmed.startsWith('>') ||
        /^(\s*)([-*+]|\d+\.)\s+/.test(nextRaw) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        (nextTrimmed.includes('|') &&
          idx + 1 < lines.length &&
          isTableSeparatorLine(lines[idx + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      idx += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

export function buildPdfFileName(title: string, style: NoteOutputStyle): string {
  const sanitize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

  const topicSlug = sanitize(title) || 'study-notes';
  const styleSlug = sanitize(style);
  return `${topicSlug}-${styleSlug}.pdf`;
}

interface Canvas2dContextLike {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
}

interface CanvasElementLike {
  width: number;
  height: number;
  getContext(type: '2d'): Canvas2dContextLike | null;
  toDataURL(type: string): string;
}

function createOffscreenCanvas(): CanvasElementLike | null {
  try {
    const docObj = (
      globalThis as unknown as {
        document?: { createElement?: (tag: string) => CanvasElementLike };
      }
    ).document;
    if (!docObj || typeof docObj.createElement !== 'function') {
      return null;
    }
    const canvas = docObj.createElement('canvas');
    if (!canvas || !canvas.getContext('2d')) {
      return null;
    }
    return canvas;
  } catch {
    return null;
  }
}

function canUseCanvasRendering(): boolean {
  return createOffscreenCanvas() !== null;
}

/**
 * Renders non-Latin script content (such as Hindi Devanagari) onto high-DPI print
 * canvases and slices them onto clean A4 jsPDF pages so complex scripts stay readable.
 */
function buildUnicodeCanvasPdf(
  doc: jsPDF,
  options: ExportNotesPdfOptions,
  blocks: ParsedBlock[],
  dateLabel: string,
): void {
  const pageWidthPx = 1240;
  const pageHeightPx = 1754; // ~150 DPI A4 aspect ratio
  const marginX = 76;
  const marginTop = 76;
  const marginBottom = 90;
  const contentWidth = pageWidthPx - marginX * 2;
  const fontStack =
    '"Nirmala UI", "Noto Sans Devanagari", "Segoe UI", system-ui, sans-serif';

  const pages: CanvasElementLike[] = [];

  const createNewPageCanvas = (): {
    canvas: CanvasElementLike;
    ctx: Canvas2dContextLike;
    y: number;
  } => {
    const canvas = createOffscreenCanvas()!;
    canvas.width = pageWidthPx;
    canvas.height = pageHeightPx;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageWidthPx, pageHeightPx);

    // Top accent bar
    ctx.fillStyle = '#5b21b6';
    ctx.fillRect(0, 0, pageWidthPx, 12);

    pages.push(canvas);
    return { canvas, ctx, y: marginTop };
  };

  let state = createNewPageCanvas();

  const ensureSpace = (neededPx: number) => {
    if (state.y + neededPx > pageHeightPx - marginBottom) {
      state = createNewPageCanvas();
    }
  };

  const wrapCanvasLines = (
    text: string,
    maxWidth: number,
    font: string,
  ): string[] => {
    state.ctx.font = font;
    const words = stripInlineMarkdown(text).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [''];
    const result: string[] = [];
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const next = `${current} ${words[i]}`;
      if (state.ctx.measureText(next).width <= maxWidth) {
        current = next;
      } else {
        result.push(current);
        current = words[i];
      }
    }
    result.push(current);
    return result;
  };

  // Document header block
  state.ctx.fillStyle = '#5b21b6';
  state.ctx.font = `700 20px ${fontStack}`;
  state.ctx.fillText('EDUNOVA AI  •  STUDY GUIDE', marginX, state.y);
  state.y += 40;

  state.ctx.fillStyle = '#0f172a';
  const titleFont = `700 38px ${fontStack}`;
  for (const line of wrapCanvasLines(options.title, contentWidth, titleFont)) {
    state.ctx.font = titleFont;
    state.ctx.fillText(line, marginX, state.y);
    state.y += 48;
  }

  state.ctx.fillStyle = '#475569';
  state.ctx.font = `500 21px ${fontStack}`;
  const languageLabel = options.language === 'hi' ? 'Hindi' : 'English';
  const detailLabel =
    options.detailLevel === 'short' ? 'Short Brief' : 'Detailed Guide';
  state.ctx.fillText(
    `${options.style}  •  ${languageLabel}  •  ${detailLabel}  •  ${dateLabel}`,
    marginX,
    state.y,
  );
  state.y += 22;

  state.ctx.strokeStyle = '#cbd5e1';
  state.ctx.lineWidth = 2;
  state.ctx.beginPath();
  state.ctx.moveTo(marginX, state.y);
  state.ctx.lineTo(pageWidthPx - marginX, state.y);
  state.ctx.stroke();
  state.y += 36;

  for (const block of blocks) {
    if (block.type === 'hr') {
      ensureSpace(26);
      state.ctx.strokeStyle = '#e2e8f0';
      state.ctx.lineWidth = 1.5;
      state.ctx.beginPath();
      state.ctx.moveTo(marginX, state.y);
      state.ctx.lineTo(pageWidthPx - marginX, state.y);
      state.ctx.stroke();
      state.y += 24;
      continue;
    }

    if (block.type === 'heading') {
      const size = block.level === 1 ? 30 : block.level === 2 ? 26 : 23;
      const lineHeight = size + 12;
      const font = `700 ${size}px ${fontStack}`;
      const wrapped = wrapCanvasLines(block.text, contentWidth, font);
      state.y += 10;
      ensureSpace(wrapped.length * lineHeight + 18);
      state.ctx.fillStyle = block.level <= 2 ? '#3b0764' : '#1e293b';
      state.ctx.font = font;
      for (const line of wrapped) {
        state.ctx.fillText(line, marginX, state.y);
        state.y += lineHeight;
      }
      state.y += 8;
      continue;
    }

    if (block.type === 'table') {
      const colCount = Math.max(block.headers.length, 1);
      const colWidth = contentWidth / colCount;
      const cellPadX = 12;
      const cellFont = `400 19px ${fontStack}`;
      const headerFont = `700 19px ${fontStack}`;

      const drawTableRow = (cells: string[], isHeader: boolean) => {
        const font = isHeader ? headerFont : cellFont;
        const wrappedCells = Array.from({ length: colCount }, (_, colIdx) =>
          wrapCanvasLines(
            cells[colIdx] ?? '',
            colWidth - cellPadX * 2,
            font,
          ),
        );
        const maxLines = Math.max(...wrappedCells.map((c) => c.length), 1);
        const rowHeight = maxLines * 26 + 18;
        ensureSpace(rowHeight + 6);

        const rowTop = state.y - 18;
        state.ctx.fillStyle = isHeader ? '#ede9fe' : '#f8fafc';
        state.ctx.fillRect(marginX, rowTop, contentWidth, rowHeight);
        state.ctx.strokeStyle = '#cbd5e1';
        state.ctx.lineWidth = 1.5;
        state.ctx.strokeRect(marginX, rowTop, contentWidth, rowHeight);

        state.ctx.font = font;
        state.ctx.fillStyle = isHeader ? '#3b0764' : '#1e293b';
        for (let c = 0; c < colCount; c += 1) {
          const cellX = marginX + c * colWidth;
          if (c > 0) {
            state.ctx.beginPath();
            state.ctx.moveTo(cellX, rowTop);
            state.ctx.lineTo(cellX, rowTop + rowHeight);
            state.ctx.stroke();
          }
          wrappedCells[c].forEach((line, lIdx) => {
            state.ctx.fillText(line, cellX + cellPadX, rowTop + 26 + lIdx * 26);
          });
        }

        state.y = rowTop + rowHeight + 18;
      };

      drawTableRow(block.headers, true);
      for (const row of block.rows) {
        drawTableRow(row, false);
      }
      state.y += 10;
      continue;
    }

    if (block.type === 'code') {
      const codeFont = '500 19px Consolas, "Courier New", monospace';
      const boxHeight = block.lines.length * 26 + 26;
      ensureSpace(boxHeight + 14);
      state.ctx.fillStyle = '#f1f5f9';
      state.ctx.fillRect(marginX, state.y - 18, contentWidth, boxHeight);
      state.ctx.strokeStyle = '#cbd5e1';
      state.ctx.strokeRect(marginX, state.y - 18, contentWidth, boxHeight);
      state.ctx.fillStyle = '#0f172a';
      state.ctx.font = codeFont;
      for (const line of block.lines) {
        state.ctx.fillText(line, marginX + 14, state.y + 8);
        state.y += 26;
      }
      state.y += 24;
      continue;
    }

    if (block.type === 'list-item') {
      const font = `400 22px ${fontStack}`;
      const indentPx = block.indent * 24;
      const wrapped = wrapCanvasLines(
        block.text,
        contentWidth - indentPx - 36,
        font,
      );
      ensureSpace(wrapped.length * 32 + 8);
      state.ctx.font = font;
      state.ctx.fillStyle = '#5b21b6';
      state.ctx.fillText(block.bullet, marginX + indentPx + 6, state.y);
      state.ctx.fillStyle = '#1e293b';
      for (const line of wrapped) {
        state.ctx.fillText(line, marginX + indentPx + 34, state.y);
        state.y += 32;
      }
      state.y += 6;
      continue;
    }

    // Paragraph or blockquote
    const font =
      block.type === 'blockquote'
        ? `italic 22px ${fontStack}`
        : `400 22px ${fontStack}`;
    const wrapped = wrapCanvasLines(block.text, contentWidth - 16, font);
    ensureSpace(wrapped.length * 32 + 12);
    if (block.type === 'blockquote') {
      state.ctx.fillStyle = '#7c3aed';
      state.ctx.fillRect(marginX, state.y - 20, 5, wrapped.length * 32 + 6);
    }
    state.ctx.font = font;
    state.ctx.fillStyle = '#1e293b';
    for (const line of wrapped) {
      state.ctx.fillText(
        line,
        block.type === 'blockquote' ? marginX + 18 : marginX,
        state.y,
      );
      state.y += 32;
    }
    state.y += 12;
  }

  pages.forEach((canvas, index) => {
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#64748b';
    ctx.font = `500 18px ${fontStack}`;
    ctx.fillText(
      `Page ${index + 1} of ${pages.length}  •  Generated with EduNova AI`,
      marginX,
      pageHeightPx - 34,
    );

    if (index > 0) {
      doc.addPage();
    }
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, 210, 297);
  });
}

function buildVectorPdf(
  doc: jsPDF,
  options: ExportNotesPdfOptions,
  blocks: ParsedBlock[],
  dateLabel: string,
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const topY = 18;
  const bottomLimit = pageHeight - 18;
  const contentWidth = pageWidth - marginX * 2;
  let y = topY;

  const drawPageTopAccent = () => {
    doc.setFillColor(91, 33, 182);
    doc.rect(0, 0, pageWidth, 3, 'F');
  };

  const addNewPage = () => {
    doc.addPage();
    drawPageTopAccent();
    y = topY;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      addNewPage();
    }
  };

  drawPageTopAccent();

  // Brand header & Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(91, 33, 182);
  doc.text('EDUNOVA AI  |  STUDY GUIDE', marginX, y);
  y += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(
    normalizeForPdfVectorFont(options.title),
    contentWidth,
  ) as string[];
  for (const line of titleLines) {
    doc.text(line, marginX, y);
    y += 7.2;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const languageLabel = options.language === 'hi' ? 'Hindi' : 'English';
  const detailLabel =
    options.detailLevel === 'short' ? 'Short Brief' : 'Detailed Guide';
  doc.text(
    `${options.style}  |  ${languageLabel}  |  ${detailLabel}  |  ${dateLabel}`,
    marginX,
    y,
  );
  y += 4;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  for (const block of blocks) {
    if (block.type === 'hr') {
      ensureSpace(6);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 5;
      continue;
    }

    if (block.type === 'heading') {
      const fontSize =
        block.level === 1 ? 14 : block.level === 2 ? 12.2 : 11;
      const lineStep = fontSize * 0.48;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      const headingLines = doc.splitTextToSize(
        normalizeForPdfVectorFont(block.text),
        contentWidth,
      ) as string[];

      y += 2;
      ensureSpace(headingLines.length * lineStep + 6);
      doc.setTextColor(block.level <= 2 ? 59 : 30, block.level <= 2 ? 7 : 41, block.level <= 2 ? 100 : 59);
      for (const line of headingLines) {
        doc.text(line, marginX, y);
        y += lineStep;
      }
      y += 2;
      continue;
    }

    if (block.type === 'table') {
      const colCount = Math.max(block.headers.length, 1);
      const colWidth = contentWidth / colCount;
      const padX = 2.5;
      const lineStep = 4.5;

      const drawRow = (cells: string[], isHeader: boolean) => {
        doc.setFont('helvetica', isHeader ? 'bold' : 'normal');
        doc.setFontSize(9);

        const wrappedCells = Array.from({ length: colCount }, (_, colIdx) => {
          const clean = normalizeForPdfVectorFont(cells[colIdx] ?? '');
          return (doc.splitTextToSize(clean || ' ', colWidth - padX * 2) as string[]);
        });

        const maxLines = Math.max(...wrappedCells.map((c) => c.length), 1);
        const rowHeight = maxLines * lineStep + 4;
        ensureSpace(rowHeight + 2);

        const rowTop = y - 3.5;
        doc.setFillColor(
          isHeader ? 237 : 248,
          isHeader ? 233 : 250,
          isHeader ? 254 : 252,
        );
        doc.setDrawColor(203, 213, 225);
        doc.rect(marginX, rowTop, contentWidth, rowHeight, 'FD');

        doc.setTextColor(isHeader ? 59 : 30, isHeader ? 7 : 41, isHeader ? 100 : 59);
        for (let c = 0; c < colCount; c += 1) {
          const cellX = marginX + c * colWidth;
          if (c > 0) {
            doc.line(cellX, rowTop, cellX, rowTop + rowHeight);
          }
          wrappedCells[c].forEach((line, lIdx) => {
            doc.text(line, cellX + padX, rowTop + 4.5 + lIdx * lineStep);
          });
        }

        y = rowTop + rowHeight + 4;
      };

      drawRow(block.headers, true);
      for (const row of block.rows) {
        drawRow(row, false);
      }
      y += 2;
      continue;
    }

    if (block.type === 'code') {
      doc.setFont('courier', 'normal');
      doc.setFontSize(9);
      const wrappedCodeLines = block.lines.flatMap(
        (raw) =>
          doc.splitTextToSize(
            normalizeForPdfVectorFont(raw) || ' ',
            contentWidth - 8,
          ) as string[],
      );
      const boxHeight = Math.max(wrappedCodeLines.length, 1) * 4.5 + 5;
      ensureSpace(boxHeight + 4);
      const boxTop = y - 3.5;
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX, boxTop, contentWidth, boxHeight, 'FD');
      doc.setTextColor(15, 23, 42);
      wrappedCodeLines.forEach((line, idx) => {
        doc.text(line, marginX + 4, boxTop + 5 + idx * 4.5);
      });
      y = boxTop + boxHeight + 5;
      continue;
    }

    if (block.type === 'list-item') {
      const indentMm = block.indent * 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      const clean = normalizeForPdfVectorFont(block.text);
      const wrapped = doc.splitTextToSize(
        clean,
        contentWidth - indentMm - 7,
      ) as string[];
      ensureSpace(wrapped.length * 5 + 2);

      doc.setTextColor(91, 33, 182);
      doc.text(block.bullet, marginX + indentMm + 1, y);
      doc.setTextColor(30, 41, 59);
      for (const line of wrapped) {
        doc.text(line, marginX + indentMm + 7, y);
        y += 5;
      }
      y += 1;
      continue;
    }

    // Paragraph or blockquote
    doc.setFont('helvetica', block.type === 'blockquote' ? 'italic' : 'normal');
    doc.setFontSize(10);
    const leftOffset = block.type === 'blockquote' ? 5 : 0;
    const clean = normalizeForPdfVectorFont(block.text);
    const wrapped = doc.splitTextToSize(clean, contentWidth - leftOffset) as string[];
    ensureSpace(wrapped.length * 5 + 3);

    if (block.type === 'blockquote') {
      doc.setFillColor(124, 58, 237);
      doc.rect(marginX, y - 3.5, 1.2, wrapped.length * 5 + 1.5, 'F');
    }

    doc.setTextColor(30, 41, 59);
    for (const line of wrapped) {
      doc.text(line, marginX + leftOffset, y);
      y += 5;
    }
    y += 2.5;
  }

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Page ${p} of ${totalPages}  |  Generated with EduNova AI`,
      marginX,
      pageHeight - 9,
    );
  }
}

export function buildNotesPdfDocument(options: ExportNotesPdfOptions): {
  doc: jsPDF;
  fileName: string;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const blocks = parseMarkdownBlocks(options.content);
  const dateLabel =
    options.generatedDate ??
    new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });

  const hasComplexUnicode = NON_WINANSI_SCRIPT_REGEX.test(
    `${options.title}\n${options.content}`,
  );

  if (hasComplexUnicode && canUseCanvasRendering()) {
    buildUnicodeCanvasPdf(doc, options, blocks, dateLabel);
  } else {
    buildVectorPdf(doc, options, blocks, dateLabel);
  }

  return {
    doc,
    fileName: buildPdfFileName(options.title, options.style),
  };
}

export function downloadNotesAsPdf(options: ExportNotesPdfOptions): string {
  const { doc, fileName } = buildNotesPdfDocument(options);
  doc.save(fileName);
  return fileName;
}
