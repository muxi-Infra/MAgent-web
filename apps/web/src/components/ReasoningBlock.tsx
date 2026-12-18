import type { ReasoningMessagePartComponent } from "@assistant-ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export const ReasoningBlock: ReasoningMessagePartComponent = ({
  text,
  status,
}) => {
  const isRunning = status.type === "running";
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const wasRunningRef = useRef(isRunning);

  useEffect(() => {
    if (wasRunningRef.current && !isRunning && userExpanded === null) {
      setUserExpanded(false);
    }
    wasRunningRef.current = isRunning;
  }, [isRunning, userExpanded]);

  const isExpanded = userExpanded !== null ? userExpanded : isRunning;

  if (!text && !isRunning) {
    return null;
  }

  return (
    <div
      className={[
        "my-0.5 border-l-2 pl-3",
        isRunning ? "border-l-accent" : "border-l-line-strong",
      ].join(" ")}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1.5 bg-transparent py-0.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
        onClick={() => setUserExpanded(!isExpanded)}
        aria-expanded={isExpanded}
      >
        <span
          className={[
            "size-[7px] rounded-full",
            isRunning ? "animate-pulse bg-accent" : "bg-ink-muted",
          ].join(" ")}
          aria-hidden="true"
        />
        <span>{isRunning ? "正在思考" : "思考过程"}</span>
        <span className="inline-flex items-center" aria-hidden="true">
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>
      {isExpanded && (
        <div className="mt-1.5 rounded-lg border border-line bg-sidebar px-3 py-2.5 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap text-ink-secondary">
          {text || "正在组织思路…"}
        </div>
      )}
    </div>
  );
};
