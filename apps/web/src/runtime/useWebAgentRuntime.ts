import { useExternalStoreRuntime } from "@assistant-ui/react";
import { selectActiveMessages } from "@muxi/agent-client";
import { toThreadMessageLike } from "@muxi/agent-client/assistant-ui";
import { useWebAgentStore } from "./agentStore";

export function useWebAgentRuntime() {
  const messages = useWebAgentStore(selectActiveMessages);
  const isRunning = useWebAgentStore((s) => s.isStreaming);
  const isLoading = useWebAgentStore((s) => s.loadingMessages);
  const sendMessage = useWebAgentStore((s) => s.sendMessage);
  const stopGeneration = useWebAgentStore((s) => s.stopGeneration);

  return useExternalStoreRuntime({
    messages,
    isRunning,
    isLoading,
    convertMessage: toThreadMessageLike,
    onNew: async (appendMessage) => {
      const text = appendMessage.content
        .filter((part): part is { type: "text"; text: string } => part.type === "text")
        .map((part) => part.text)
        .join("\n")
        .trim();
      if (text) {
        await sendMessage(text);
      }
    },
    onCancel: async () => {
      await stopGeneration();
    },
  });
}
