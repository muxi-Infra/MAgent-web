import {
  MarkdownTextPrimitive,
  type CodeHeaderProps,
} from "@assistant-ui/react-markdown";
import { Check, Copy } from "lucide-react";
import { memo, useState, type FC } from "react";
import remarkGfm from "remark-gfm";

const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="mt-3 flex items-center justify-between rounded-t-[10px] bg-code-header px-3 py-1.5 text-xs text-slate-400">
      <span className="font-mono">{language || "text"}</span>
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        onClick={handleCopy}
        aria-label={copied ? "已复制代码" : "复制代码"}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
        <span>{copied ? "已复制" : "复制"}</span>
      </button>
    </div>
  );
};

const MarkdownTextImpl: FC = () => {
  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      className="aui-md prose prose-slate max-w-none text-[15px] leading-[1.7] break-words text-ink prose-headings:font-semibold prose-headings:tracking-tight prose-headings:text-ink prose-p:my-2.5 prose-p:first:mt-0 prose-p:last:mb-0 prose-a:text-accent prose-a:underline prose-a:underline-offset-[3px] prose-blockquote:border-l-line-strong prose-blockquote:text-ink-secondary prose-code:rounded prose-code:bg-subtle prose-code:px-1.5 prose-code:py-0.5 prose-code:font-mono prose-code:text-[0.87em] prose-code:font-normal prose-code:text-ink prose-hr:border-line prose-th:bg-sidebar prose-th:text-left prose-th:font-semibold"
      components={{
        CodeHeader,
        a: ({ node: _node, ...props }) => (
          <a {...props} target="_blank" rel="noopener noreferrer" />
        ),
        table: ({ node: _node, children, ...props }) => (
          <div className="my-3 w-full overflow-x-auto">
            <table
              className="w-full border-collapse text-[13.5px] [&_td]:border [&_td]:border-line [&_td]:px-3 [&_td]:py-2 [&_th]:border [&_th]:border-line [&_th]:px-3 [&_th]:py-2"
              {...props}
            >
              {children}
            </table>
          </div>
        ),
      }}
    />
  );
};

export const MarkdownText = memo(MarkdownTextImpl);
