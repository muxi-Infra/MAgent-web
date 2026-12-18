import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  ThreadPrimitive,
  useThreadViewport,
} from "@assistant-ui/react";
import { AlertCircle, ArrowDown, ArrowUp, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { FC } from "react";
import { useWebAgentStore } from "../runtime/agentStore";
import { useWebAgentRuntime } from "../runtime/useWebAgentRuntime";
import { AssistantMessage, UserMessage } from "./MessageItem";
import { WelcomeView } from "./WelcomeView";

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

const ScrollToBottomButton: FC = () => {
  const isAtBottom = useThreadViewport((s) => s.isAtBottom);

  return (
    <div className="pointer-events-none sticky bottom-4 flex justify-center">
      <AnimatePresence>
        {!isAtBottom && (
          <motion.div
            key="scroll-to-bottom"
            initial={{ opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.9 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="pointer-events-auto"
          >
            <ThreadPrimitive.ScrollToBottom
              className="inline-flex size-[34px] items-center justify-center rounded-full border border-line-strong bg-elevated text-ink-secondary shadow-md transition-colors hover:border-accent hover:text-accent"
              aria-label="滚动到底部"
              title="回到最新消息"
            >
              <ArrowDown size={16} />
            </ThreadPrimitive.ScrollToBottom>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const ChatThread: FC = () => {
  const runtime = useWebAgentRuntime();
  const lastError = useWebAgentStore((s) => s.lastError);
  const clearError = useWebAgentStore((s) => s.clearError);
  const loadingMessages = useWebAgentStore((s) => s.loadingMessages);
  const isStreaming = useWebAgentStore((s) => s.isStreaming);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root className="relative flex min-h-0 flex-1 flex-col">
        <ThreadPrimitive.Viewport className="relative min-h-0 flex-1 overflow-y-auto scroll-smooth">
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-5 pt-7 pb-9">
            {loadingMessages ? (
              <div
                className="py-12 text-center text-sm text-ink-muted"
                role="status"
              >
                正在加载历史消息…
              </div>
            ) : (
              <>
                <ThreadPrimitive.Empty>
                  <WelcomeView />
                </ThreadPrimitive.Empty>

                <ThreadPrimitive.Messages
                  components={{
                    UserMessage,
                    AssistantMessage,
                  }}
                />
              </>
            )}
          </div>

          <ScrollToBottomButton />
        </ThreadPrimitive.Viewport>

        <div className="shrink-0 bg-gradient-to-b from-transparent via-canvas/90 to-canvas px-4 pt-2.5 pb-5">
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-2">
            <AnimatePresence initial={false}>
              {lastError && (
                <motion.div
                  key="composer-error"
                  initial={{ opacity: 0, y: 6, height: 0 }}
                  animate={{ opacity: 1, y: 0, height: "auto" }}
                  exit={{ opacity: 0, y: 6, height: 0 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="overflow-hidden"
                >
                  <div
                    className="flex items-center gap-2 rounded-[10px] border border-danger-line bg-danger-soft px-3 py-2 text-[13px] text-danger"
                    role="alert"
                  >
                    <AlertCircle size={15} className="shrink-0" />
                    <span className="flex-1">{lastError}</span>
                    <button
                      type="button"
                      className="inline-flex size-6 items-center justify-center rounded-md text-current transition-colors hover:bg-danger/10"
                      onClick={clearError}
                      aria-label="关闭错误提示"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <ComposerPrimitive.Root className="flex items-end gap-2.5 rounded-2xl border border-line-strong bg-elevated py-2.5 pr-2.5 pl-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)] transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[0_0_0_3px_rgba(29,78,216,0.12)]">
              <ComposerPrimitive.Input
                className="max-h-[200px] min-w-0 flex-1 resize-none border-none bg-transparent py-1 text-[15px] leading-snug text-ink placeholder:text-ink-muted focus:outline-none"
                placeholder="输入你的问题，Enter 发送，Shift + Enter 换行"
                rows={1}
                maxRows={8}
                submitOnEnter
              />

              <div className="flex shrink-0 items-center">
                <AnimatePresence mode="wait" initial={false}>
                  {isStreaming ? (
                    <motion.div
                      key="cancel-btn"
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.85, opacity: 0 }}
                      whileTap={{ scale: 0.92 }}
                      transition={{ duration: 0.14, ease: EASE_OUT }}
                    >
                      <ComposerPrimitive.Cancel
                        className="inline-flex size-[34px] items-center justify-center rounded-[10px] bg-danger text-white transition-colors hover:bg-danger-hover"
                        aria-label="停止生成"
                        title="停止生成"
                      >
                        <Square size={13} fill="currentColor" />
                      </ComposerPrimitive.Cancel>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="send-btn"
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.85, opacity: 0 }}
                      whileTap={{ scale: 0.92 }}
                      transition={{ duration: 0.14, ease: EASE_OUT }}
                    >
                      <ComposerPrimitive.Send
                        className="inline-flex size-[34px] items-center justify-center rounded-[10px] bg-accent text-white transition-colors hover:bg-accent-hover disabled:cursor-default disabled:bg-hover disabled:text-ink-muted"
                        aria-label="发送消息"
                        title="发送 (Enter)"
                      >
                        <ArrowUp size={17} strokeWidth={2.25} />
                      </ComposerPrimitive.Send>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </ComposerPrimitive.Root>
          </div>
        </div>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
};
