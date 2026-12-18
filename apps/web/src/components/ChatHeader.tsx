import { Menu, PanelLeftOpen } from "lucide-react";
import type { FC } from "react";
import { useWebAgentStore } from "../runtime/agentStore";

interface ChatHeaderProps {
  sidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onOpenMobileDrawer: () => void;
}

export const ChatHeader: FC<ChatHeaderProps> = ({
  sidebarCollapsed,
  onExpandSidebar,
  onOpenMobileDrawer,
}) => {
  const activeConversationId = useWebAgentStore((s) => s.activeConversationId);
  const conversations = useWebAgentStore((s) => s.conversations);
  const profiles = useWebAgentStore((s) => s.profiles);
  const selectedProfile = useWebAgentStore((s) => s.selectedProfile);
  const setSelectedProfile = useWebAgentStore((s) => s.setSelectedProfile);

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId,
  );
  const effectiveProfileName =
    activeConversation?.profile || selectedProfile || "assistant";
  const activeProfile =
    profiles.find((p) => p.name === effectiveProfileName) ?? profiles[0];

  const canSwitchProfile = !activeConversationId && profiles.length > 1;

  return (
    <header className="flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-line bg-canvas px-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          className="inline-flex size-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-ink md:hidden"
          onClick={onOpenMobileDrawer}
          aria-label="打开会话列表"
          title="打开会话列表"
        >
          <Menu size={18} />
        </button>

        {sidebarCollapsed && (
          <button
            type="button"
            className="hidden size-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-ink md:inline-flex"
            onClick={onExpandSidebar}
            aria-label="展开侧边栏"
            title="展开侧边栏"
          >
            <PanelLeftOpen size={18} />
          </button>
        )}

        <span
          className="truncate text-[14.5px] font-semibold text-ink"
          title={activeConversation?.title}
        >
          {activeConversation?.title || "新对话"}
        </span>
      </div>

      <div className="shrink-0">
        {canSwitchProfile ? (
          <label className="inline-flex items-center">
            <span className="sr-only">选择助手</span>
            <select
              className="h-8 rounded-lg border border-line-strong bg-elevated px-2.5 text-[13px] text-ink transition-colors hover:border-accent"
              value={selectedProfile}
              onChange={(e) => setSelectedProfile(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.display_name} ({p.model})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div
            className="inline-flex h-[30px] items-center gap-2 rounded-full border border-line bg-elevated px-3 text-[12.5px]"
            title={activeProfile?.description}
          >
            <span className="font-medium text-ink">
              {activeProfile?.display_name || effectiveProfileName}
            </span>
            {activeProfile?.model && (
              <span className="font-mono text-[11.5px] text-ink-muted">
                {activeProfile.model}
              </span>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
