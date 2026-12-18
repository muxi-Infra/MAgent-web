import {
  ActionBarPrimitive,
  MessagePrimitive,
  useMessage,
  type EmptyMessagePartComponent,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react";
import type { Usage } from "@muxi/agent-client";
import { AlertCircle, Check, Copy, SquareTerminal } from "lucide-react";
import type { FC } from "react";
import { MarkdownText } from "./MarkdownText";
import { ReasoningBlock } from "./ReasoningBlock";

const EmptyAssistantPart: EmptyMessagePartComponent = ({ status }) => {
  if (status.type !== "running") {
    return null;
  }
  return (
    <div
      className="inline-flex items-center gap-1.5 px-0.5 py-2.5"
      aria-label="正在生成回复"
    >
      <span className="size-1.5 animate-dot-wave rounded-full bg-accent opacity-35" />
      <span className="size-1.5 animate-dot-wave rounded-full bg-accent opacity-35 [animation-delay:160ms]" />
      <span className="size-1.5 animate-dot-wave rounded-full bg-accent opacity-35 [animation-delay:320ms]" />
    </div>
  );
};

const ToolCallFallback: ToolCallMessagePartComponent = ({
  toolName,
  argsText,
  result,
  isError,
  status,
}) => {
  const isRunning = status.type === "running";
  return (
    <details
      className={[
        "overflow-hidden rounded-[9px] border bg-elevated text-[13px]",
        isError ? "border-danger-line" : "border-line",
      ].join(" ")}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-ink-secondary">
        <SquareTerminal size={14} />
        <span className="font-mono font-medium text-ink">
          {toolName || "tool"}
        </span>
        <span className="ml-auto text-xs text-ink-muted">
          {isRunning ? "运行中" : isError ? "调用失败" : "已完成"}
        </span>
      </summary>
      <div className="flex flex-col gap-2 border-t border-line px-3 py-2">
        {argsText && (
          <pre className="m-0 overflow-x-auto rounded-md bg-sidebar px-2.5 py-2 font-mono text-xs">
            <code>{argsText}</code>
          </pre>
        )}
        {result !== undefined && (
          <pre className="m-0 overflow-x-auto rounded-md bg-sidebar px-2.5 py-2 font-mono text-xs">
            <code>
              {typeof result === "string"
                ? result
                : JSON.stringify(result, null, 2)}
            </code>
          </pre>
        )}
      </div>
    </details>
  );
};

export const UserMessage: FC = () => {
  return (
    <MessagePrimitive.Root className="group flex w-full justify-end">
      <div className="flex max-w-[90%] flex-col items-end gap-1 sm:max-w-[82%]">
        <div className="rounded-[18px] rounded-br-[4px] border border-line bg-subtle px-4 py-2.5 text-ink">
          <MessagePrimitive.Parts
            components={{
              Text: ({ text }) => (
                <p className="m-0 break-words whitespace-pre-wrap">{text}</p>
              ),
            }}
          />
        </div>
        <ActionBarPrimitive.Root
          hideWhenRunning
          autohide="not-last"
          className="inline-flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
        >
          <ActionBarPrimitive.Copy
            copiedDuration={1600}
            className="inline-flex size-[26px] items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            aria-label="复制消息"
            title="复制消息"
          >
            <MessagePrimitive.If copied>
              <Check size={14} />
            </MessagePrimitive.If>
            <MessagePrimitive.If copied={false}>
              <Copy size={14} />
            </MessagePrimitive.If>
          </ActionBarPrimitive.Copy>
        </ActionBarPrimitive.Root>
      </div>
    </MessagePrimitive.Root>
  );
};

export const AssistantMessage: FC = () => {
  const status = useMessage((m) => m.status);
  const custom = useMessage((m) => m.metadata.custom);

  const isRunning = status?.type === "running";
  const isCancelled =
    status?.type === "incomplete" && status.reason === "cancelled";
  const isError = status?.type === "incomplete" && status.reason === "error";
  const errorMessage =
    typeof custom?.errorMessage === "string"
      ? custom.errorMessage
      : isError && typeof status.error === "string"
        ? status.error
        : undefined;
  const usage = custom?.usage as Usage | undefined;

  return (
    <MessagePrimitive.Root className="flex w-full items-start gap-3.5">
      <div
        className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-line-strong bg-elevated text-[13px] font-bold text-accent"
        aria-hidden="true"
      >
        M
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex flex-col gap-2.5">
          <MessagePrimitive.Parts
            components={{
              Empty: EmptyAssistantPart,
              Reasoning: ReasoningBlock,
              Text: MarkdownText,
              tools: {
                Fallback: ToolCallFallback,
              },
            }}
          />
        </div>

        {isCancelled && (
          <div className="text-[12.5px] text-ink-muted">已停止生成</div>
        )}

        {isError && (
          <div
            className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-[13.5px] text-danger"
            role="alert"
          >
            <AlertCircle size={15} className="shrink-0" />
            <span>{errorMessage || "回复生成中断，请重新发送。"}</span>
          </div>
        )}

        {!isRunning && (
          <div className="flex min-h-[26px] items-center gap-2.5">
            <ActionBarPrimitive.Root
              hideWhenRunning
              className="inline-flex items-center gap-1"
            >
              <ActionBarPrimitive.Copy
                copiedDuration={1600}
                className="inline-flex size-[26px] items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                aria-label="复制回复"
                title="复制回复"
              >
                <MessagePrimitive.If copied>
                  <Check size={14} />
                </MessagePrimitive.If>
                <MessagePrimitive.If copied={false}>
                  <Copy size={14} />
                </MessagePrimitive.If>
              </ActionBarPrimitive.Copy>
            </ActionBarPrimitive.Root>
            {usage && (
              <span className="text-xs text-ink-muted">
                {usage.input_tokens + usage.output_tokens} tokens
              </span>
            )}
          </div>
        )}
      </div>
    </MessagePrimitive.Root>
  );
};
