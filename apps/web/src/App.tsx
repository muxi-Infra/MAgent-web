import { MotionConfig } from "motion/react";
import { useEffect, useState, type FC } from "react";
import { ChatHeader } from "./components/ChatHeader";
import { ChatThread } from "./components/ChatThread";
import { Sidebar } from "./components/Sidebar";
import { useWebAgentStore } from "./runtime/agentStore";

function readConversationIdFromUrl(): string | null {
  const match = window.location.pathname.match(/^\/c\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export const App: FC = () => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const activeConversationId = useWebAgentStore((s) => s.activeConversationId);
  const loadProfiles = useWebAgentStore((s) => s.loadProfiles);
  const loadConversations = useWebAgentStore((s) => s.loadConversations);
  const selectConversation = useWebAgentStore((s) => s.selectConversation);
  const startNewConversation = useWebAgentStore((s) => s.startNewConversation);

  useEffect(() => {
    void loadProfiles();
    void loadConversations();

    const initialId = readConversationIdFromUrl();
    if (initialId) {
      void selectConversation(initialId);
    }
  }, [loadProfiles, loadConversations, selectConversation]);

  useEffect(() => {
    const targetPath = activeConversationId
      ? `/c/${encodeURIComponent(activeConversationId)}`
      : "/";
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, "", targetPath);
    }
  }, [activeConversationId]);

  useEffect(() => {
    const onPopState = () => {
      const id = readConversationIdFromUrl();
      if (id) {
        void selectConversation(id);
      } else {
        startNewConversation();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [selectConversation, startNewConversation]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-dvh w-full overflow-hidden bg-canvas text-[15px] leading-relaxed text-ink">
        <Sidebar
          collapsed={sidebarCollapsed}
          mobileOpen={mobileDrawerOpen}
          onCollapse={() => setSidebarCollapsed(true)}
          onCloseMobile={() => setMobileDrawerOpen(false)}
        />

        <main className="flex h-full min-w-0 flex-1 flex-col bg-canvas">
          <ChatHeader
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onOpenMobileDrawer={() => setMobileDrawerOpen(true)}
          />
          <ChatThread />
        </main>
      </div>
    </MotionConfig>
  );
};
