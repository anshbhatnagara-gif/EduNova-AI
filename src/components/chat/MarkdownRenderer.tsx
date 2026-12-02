import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { CodeBlock, useIsInsideCodeBlock } from './CodeBlock';

interface MarkdownRendererProps {
  content: string;
}

function MarkdownCode({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const isInsidePre = useIsInsideCodeBlock();
  const isBlockCode =
    isInsidePre || Boolean(className && /(language-|hljs)/.test(className));

  if (isBlockCode) {
    return <code className={className}>{children}</code>;
  }

  return (
    <code className="rounded-md border border-violet-400/25 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[0.85em] text-violet-200 break-words">
      {children}
    </code>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-4 mb-2 font-display text-lg font-bold tracking-tight text-white first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-3.5 mb-2 font-display text-base font-bold tracking-tight text-violet-100 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3 mb-1.5 font-display text-sm font-bold text-violet-200 first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-2.5 mb-1 font-display text-sm font-semibold text-slate-200 first:mt-0">
      {children}
    </h4>
  ),
  p: ({ children }) => (
    <p className="mb-2.5 last:mb-0 text-sm leading-relaxed text-slate-100">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-white">{children}</strong>
  ),
  em: ({ children }) => (
    <em className="italic text-violet-200">{children}</em>
  ),
  ul: ({ children }) => (
    <ul className="my-2.5 ml-5 list-disc space-y-1.5 text-sm leading-relaxed text-slate-100 marker:text-violet-400">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2.5 ml-5 list-decimal space-y-1.5 text-sm leading-relaxed text-slate-100 marker:font-semibold marker:text-violet-300">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 rounded-r-xl border-l-2 border-violet-400/60 bg-violet-500/10 py-2 pr-3 pl-3.5 text-sm italic text-slate-200">
      {children}
    </blockquote>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-sky-300 underline decoration-sky-400/40 underline-offset-2 hover:text-sky-200"
    >
      {children}
    </a>
  ),
  hr: () => <hr className="my-4 border-white/10" />,
  table: ({ children }) => (
    <div className="my-3 w-full overflow-x-auto rounded-xl border border-white/10 bg-[#050817]/80">
      <table className="w-full border-collapse text-left text-xs sm:text-sm">
        {children}
      </table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-white/10 bg-violet-500/15 px-3 py-2 font-semibold text-white">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-white/5 px-3 py-2 text-slate-200">
      {children}
    </td>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) => (
    <MarkdownCode className={className}>{children}</MarkdownCode>
  ),
};

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <div className="min-w-0 max-w-full break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={MARKDOWN_COMPONENTS}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
