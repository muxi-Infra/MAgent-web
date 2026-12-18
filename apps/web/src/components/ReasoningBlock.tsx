import type { ReasoningMessagePartComponent } from "@assistant-ui/react";
import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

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
        "my-0.5 border-l-2 pl-3 transition-colors duration-200",
        isRunning ? "border-l-accent" : "border-l-line-strong",
      ].join(" ")}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1.5 bg-transparent py-0.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
        onClick={() => setUserExpanded(!isExpanded)}
        aria-expanded={isExpanded}
      >
        <motion.span
          className={[
            "size-[7px] rounded-full",
            isRunning ? "bg-accent" : "bg-ink-muted",
          ].join(" ")}
          animate={
            isRunning
              ? { opacity: [1, 0.3, 1], scale: [1, 0.84, 1] }
              : { opacity: 1, scale: 1 }
          }
          transition={
            isRunning
              ? { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
              : { duration: 0.15 }
          }
          aria-hidden="true"
        />
        <span>{isRunning ? "正在思考" : "思考过程"}</span>
        <motion.span
          animate={{ rotate: isExpanded ? 90 : 0 }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className="inline-flex items-center"
          aria-hidden="true"
        >
          <ChevronRight size={14} />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="reasoning-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="mt-1.5 rounded-lg border border-line bg-sidebar px-3 py-2.5 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap text-ink-secondary">
              {text || "正在组织思路…"}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
