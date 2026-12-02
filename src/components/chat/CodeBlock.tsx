import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Check, Copy, Terminal } from 'lucide-react';

export const CodeBlockContext = createContext(false);

export function useIsInsideCodeBlock(): boolean {
  return useContext(CodeBlockContext);
}

function extractTextContent(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextContent).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return '';
}

const LANGUAGE_LABELS: Record<string, string> = {
  cpp: 'C++',
  'c++': 'C++',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  jsx: 'JSX',
  py: 'Python',
  python: 'Python',
  java: 'Java',
  sql: 'SQL',
  html: 'HTML',
  css: 'CSS',
  json: 'JSON',
  bash: 'Bash',
  sh: 'Shell',
};

function extractLanguageLabel(children: ReactNode): string {
  if (isValidElement<{ className?: string }>(children)) {
    const className = children.props.className ?? '';
    const match = /language-([a-z0-9_+-]+)/i.exec(className);
    if (match?.[1]) {
      const lang = match[1].toLowerCase();
      return LANGUAGE_LABELS[lang] ?? lang;
    }
  }
  return 'code';
}

interface CodeBlockProps {
  children: ReactNode;
}

export function CodeBlock({ children }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  const codeChild = isValidElement(children)
    ? (children as ReactElement<{ className?: string; children?: ReactNode }>)
    : null;
  const languageLabel = extractLanguageLabel(codeChild ?? children);
  const rawCode = extractTextContent(children).replace(/\n$/, '');

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (!rawCode) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawCode);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = rawCode;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }

      setCopied(true);
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <CodeBlockContext.Provider value={true}>
      <div className="my-3 w-full min-w-0 overflow-hidden rounded-xl border border-violet-400/25 bg-[#040716]/95 shadow-[0_12px_32px_-16px_rgba(109,40,217,0.5)]">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.04] px-3.5 py-2">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-violet-200">
            <Terminal className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
            <span>{languageLabel}</span>
          </div>

          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label={copied ? 'Code copied' : `Copy ${languageLabel} code`}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
              copied
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : 'border-white/15 bg-white/[0.05] text-slate-200 hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" aria-hidden="true" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy Code</span>
              </>
            )}
          </button>
        </div>

        <pre className="w-full overflow-x-auto p-3.5 font-mono text-xs sm:text-[13px] leading-relaxed text-slate-100">
          {children}
        </pre>
      </div>
    </CodeBlockContext.Provider>
  );
}
