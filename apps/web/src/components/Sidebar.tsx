import type { Conversation } from "@muxi/agent-client";
import {
  Check,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  SquarePen,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FC, type KeyboardEvent } from "react";
import {
  getDevUserId,
  setDevUserId,
  useWebAgentStore,
} from "../runtime/agentStore";

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onCollapse: () => void;
  onCloseMobile: () => void;
}

interface SidebarContentProps {
  mode: "desktop" | "mobile";
  onCollapse: () => void;
  onCloseMobile: () => void;
}

const SidebarContent: FC<SidebarContentProps> = ({
  mode,
  onCollapse,
  onCloseMobile,
}) => {
  const conversations = useWebAgentStore((s) => s.conversations);
  const activeConversationId = useWebAgentStore((s) => s.activeConversationId);
  const hasMoreConversations = useWebAgentStore((s) => s.hasMoreConversations);
  const loadingConversations = useWebAgentStore((s) => s.loadingConversations);
  const startNewConversation = useWebAgentStore((s) => s.startNewConversation);
  const selectConversation = useWebAgentStore((s) => s.selectConversation);
  const loadConversations = useWebAgentStore((s) => s.loadConversations);
  const renameConversation = useWebAgentStore((s) => s.renameConversation);
  const togglePinConversation = useWebAgentStore(
    (s) => s.togglePinConversation,
  );
  const deleteConversation = useWebAgentStore((s) => s.deleteConversation);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const [devUser, setDevUser] = useState(() => getDevUserId());
  const [editingUser, setEditingUser] = useState(false);
  const [userDraft, setUserDraft] = useState(devUser);

  const handleNewChat = () => {
    startNewConversation();
    onCloseMobile();
  };

  const handleSelect = (id: string) => {
    if (editingId === id) return;
    void selectConversation(id);
    onCloseMobile();
  };

  const beginRename = (conv: Conversation) => {
    setEditingId(conv.id);
    setEditingTitle(conv.title || "");
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingTitle("");
  };

  const commitRename = async (conv: Conversation) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (!trimmed || trimmed === conv.title) {
      return;
    }
    try {
      await renameConversation(conv.id, trimmed);
    } catch {
      // Error surfaced via store/network
    }
  };

  const handleRenameKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    conv: Conversation,
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitRename(conv);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelRename();
    }
  };

  const commitDevUser = () => {
    const next = setDevUserId(userDraft);
    setDevUser(next);
    setUserDraft(next);
    setEditingUser(false);
    startNewConversation();
    void loadConversations();
  };

  return (
    <div className="flex h-full w-full min-w-[268px] flex-col">
      <div className="flex h-[54px] shrink-0 items-center justify-between pl-4 pr-3.5">
        <div className="inline-flex items-center gap-2.5">
          <span
            className="inline-flex size-6 items-center justify-center rounded-md bg-accent text-[13px] font-bold tracking-tight text-white"
            aria-hidden="true"
          >
            M
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-ink">
            MAgent
          </span>
        </div>

        {mode === "desktop" ? (
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            onClick={onCollapse}
            aria-label="收起侧边栏"
            title="收起侧边栏"
          >
            <PanelLeftClose size={17} />
          </button>
        ) : (
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            onClick={onCloseMobile}
            aria-label="关闭会话列表"
          >
            <X size={17} />
          </button>
        )}
      </div>

      <div className="shrink-0 px-3 pt-1 pb-2.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          transition={{ duration: 0.12 }}
          className="flex h-[38px] w-full items-center gap-2 rounded-[10px] border border-line-strong bg-elevated px-3 text-sm font-medium text-ink transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent"
          onClick={handleNewChat}
        >
          <SquarePen size={16} />
          <span>新对话</span>
        </motion.button>
      </div>

      <nav
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pt-1 pb-3"
        aria-label="历史会话"
      >
        {conversations.length === 0 && !loadingConversations && (
          <div className="px-2.5 py-5 text-center text-[13px] text-ink-muted">
            暂无历史会话
          </div>
        )}

        <AnimatePresence initial={false}>
          {conversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            const isEditing = editingId === conv.id;

            return (
              <motion.div
                key={conv.id}
                layout="position"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -12, height: 0, overflow: "hidden" }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className={[
                  "group relative flex items-center rounded-lg transition-colors",
                  isActive
                    ? "bg-elevated ring-1 ring-inset ring-line"
                    : "hover:bg-hover",
                ].join(" ")}
              >
                {isEditing ? (
                  <div className="flex flex-1 items-center gap-1 px-1.5 py-1">
                    <input
                      type="text"
                      className="h-7 min-w-0 flex-1 rounded-md border border-accent bg-elevated px-2 text-[13px] text-ink"
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onKeyDown={(e) => handleRenameKeyDown(e, conv)}
                      onBlur={() => void commitRename(conv)}
                      autoFocus
                      aria-label="重命名会话"
                    />
                    <button
                      type="button"
                      className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitRename(conv)}
                      aria-label="保存标题"
                    >
                      <Check size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className={[
                        "flex h-9 min-w-0 flex-1 items-center gap-1.5 bg-transparent px-2.5 text-left text-[13.5px]",
                        isActive
                          ? "font-medium text-ink"
                          : "text-ink-secondary",
                      ].join(" ")}
                      onClick={() => handleSelect(conv.id)}
                      title={conv.title || "未命名对话"}
                    >
                      {conv.pinned && (
                        <Pin
                          size={12}
                          className="shrink-0 text-accent"
                          aria-label="已置顶"
                        />
                      )}
                      {conv.is_streaming && (
                        <motion.span
                          className="size-1.5 shrink-0 rounded-full bg-accent"
                          animate={{
                            opacity: [1, 0.35, 1],
                            scale: [1, 0.85, 1],
                          }}
                          transition={{
                            duration: 1.2,
                            repeat: Infinity,
                            ease: "easeInOut",
                          }}
                          aria-label="正在生成"
                        />
                      )}
                      <span className="truncate">
                        {conv.title || "未命名对话"}
                      </span>
                    </button>

                    <div
                      className={[
                        "flex items-center gap-0.5 pr-1.5 transition-opacity",
                        isActive
                          ? "opacity-100"
                          : "opacity-100 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100",
                      ].join(" ")}
                    >
                      <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink"
                        onClick={() => void togglePinConversation(conv.id)}
                        aria-label={conv.pinned ? "取消置顶" : "置顶会话"}
                        title={conv.pinned ? "取消置顶" : "置顶"}
                      >
                        {conv.pinned ? (
                          <PinOff size={13} />
                        ) : (
                          <Pin size={13} />
                        )}
                      </button>
                      <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink"
                        onClick={() => beginRename(conv)}
                        aria-label="重命名会话"
                        title="重命名"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger"
                        onClick={() => void deleteConversation(conv.id)}
                        aria-label="删除会话"
                        title="删除"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>

        {hasMoreConversations && (
          <button
            type="button"
            className="mt-2 h-8 rounded-lg border border-line bg-elevated text-[13px] text-ink-secondary transition-colors hover:border-line-strong disabled:cursor-default disabled:opacity-60"
            onClick={() => void loadConversations({ append: true })}
            disabled={loadingConversations}
          >
            {loadingConversations ? "加载中…" : "加载更多"}
          </button>
        )}
      </nav>

      <div className="shrink-0 border-t border-line px-3 py-2.5">
        {editingUser ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              commitDevUser();
            }}
          >
            <input
              type="text"
              className="h-[30px] min-w-0 flex-1 rounded-md border border-line-strong bg-elevated px-2 text-[13px] text-ink"
              value={userDraft}
              onChange={(e) => setUserDraft(e.target.value)}
              placeholder="dev-user-1"
              autoFocus
              aria-label="开发调试用户 ID"
            />
            <button
              type="submit"
              className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink"
              aria-label="应用用户 ID"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/8 hover:text-ink"
              onClick={() => {
                setUserDraft(devUser);
                setEditingUser(false);
              }}
              aria-label="取消修改"
            >
              <X size={14} />
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="flex h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-[13px] text-ink-secondary transition-colors hover:bg-hover"
            onClick={() => setEditingUser(true)}
            title="点击切换本地调试 X-User-ID"
          >
            <UserRound size={15} />
            <span className="flex-1 truncate text-left">{devUser}</span>
            <span className="rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[11px] font-medium leading-none text-ink-muted">
              Dev
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

export const Sidebar: FC<SidebarProps> = ({
  collapsed,
  mobileOpen,
  onCollapse,
  onCloseMobile,
}) => {
  return (
    <>
      {/* Desktop collapsible sidebar */}
      <motion.aside
        initial={false}
        animate={{
          width: collapsed ? 0 : 268,
          opacity: collapsed ? 0 : 1,
        }}
        transition={{ duration: 0.22, ease: EASE_OUT }}
        className={[
          "hidden h-full shrink-0 overflow-hidden bg-sidebar md:flex",
          collapsed ? "border-r-0" : "border-r border-line",
        ].join(" ")}
        aria-label="会话列表"
        aria-hidden={collapsed}
      >
        <SidebarContent
          mode="desktop"
          onCollapse={onCollapse}
          onCloseMobile={onCloseMobile}
        />
      </motion.aside>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-30 bg-ink/30 backdrop-blur-[2px] md:hidden"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
        )}

        {mobileOpen && (
          <motion.aside
            key="sidebar-drawer"
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
            className="fixed inset-y-0 left-0 z-40 flex h-full w-[min(82vw,290px)] flex-col border-r border-line bg-sidebar shadow-xl md:hidden"
            aria-label="会话列表"
          >
            <SidebarContent
              mode="mobile"
              onCollapse={onCollapse}
              onCloseMobile={onCloseMobile}
            />
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};
