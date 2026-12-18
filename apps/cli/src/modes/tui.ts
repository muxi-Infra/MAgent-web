import {
  Key,
  TUI,
  matchesKey,
  type Component,
  type Terminal,
} from "@mariozechner/pi-tui";
import {
  createAgentClient,
  createAgentVanillaStore,
  selectActiveMessages,
  type AgentClient,
  type AgentVanillaStore,
  type FetchLike,
} from "@muxi/agent-client/vanilla";
import {
  getDefaultConfigPath,
  savePersistedConfig,
} from "../config/store.js";
import {
  CliConfigSchema,
  type CliConfig,
  type CliFlags,
} from "../config/types.js";
import { buildAuthHeaders } from "../runtime/client.js";
import { copyToClipboard, extractLastCodeBlock } from "../runtime/clipboard.js";
import { createBuiltinCommandRegistry } from "../tui/commands/builtin.js";
import type { SlashCommandContext } from "../tui/commands/registry.js";
import { Composer } from "../tui/components/composer.js";
import { extractAssistantCopyText } from "../tui/components/message-cell.js";
import type { ConnectionStatus } from "../tui/components/status-bar.js";
import { TranscriptViewport } from "../tui/components/transcript-viewport.js";
import { AppShell } from "../tui/layout/app-shell.js";
import { parseMouseEvent, type ParsedMouseEvent } from "../tui/mouse.js";
import {
  ConfirmModalOverlay,
  ConversationDrawerOverlay,
  HelpOverlay,
  ProfilePickerOverlay,
  RenameModalOverlay,
} from "../tui/overlays/modals.js";
import { FrameScheduler } from "../tui/scheduler.js";
import { AlternateScreenTerminal } from "../tui/terminal.js";
import { createDefaultTheme } from "../tui/theme.js";

export interface TuiSessionOptions {
  initialConfig: CliConfig;
  flags?: CliFlags;
  configPath?: string;
  terminal?: Terminal;
  client?: AgentClient;
  fetchImpl?: FetchLike;
  useAlternateScreen?: boolean;
  registerProcessHooks?: boolean;
}

export class TuiAppController {
  readonly tui: TUI;
  readonly terminal: Terminal;
  private client: AgentClient;
  private store: AgentVanillaStore;
  private config: CliConfig;
  private readonly configPath: string;
  private readonly fetchImpl?: FetchLike;
  private readonly theme = createDefaultTheme();
  private readonly transcript: TranscriptViewport;
  private readonly composer: Composer;
  private readonly appShell: AppShell;
  private readonly scheduler: FrameScheduler;
  private readonly commandRegistry = createBuiltinCommandRegistry();

  private connection: ConnectionStatus = "connecting";
  private showReasoning: boolean;
  private showToolDetails: boolean;
  private toastMessage: string | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private spinnerTimer: ReturnType<typeof setInterval> | null = null;
  private unsubStore: (() => void) | null = null;
  private unsubInput: (() => void) | null = null;
  private disposed = false;
  private exitResolve: (() => void) | null = null;
  private exitPromise: Promise<void>;
  private readonly registerProcessHooks: boolean;
  private processHookCleanup: (() => void) | null = null;

  constructor(options: TuiSessionOptions) {
    this.config = { ...options.initialConfig };
    this.configPath = options.configPath ?? getDefaultConfigPath();
    this.fetchImpl = options.fetchImpl;
    this.showReasoning = this.config.showReasoning;
    this.showToolDetails = this.config.showToolDetails;
    this.registerProcessHooks = options.registerProcessHooks ?? true;

    const useAlt = options.useAlternateScreen ?? !options.terminal;
    this.terminal = useAlt
      ? new AlternateScreenTerminal(options.terminal)
      : (options.terminal ?? new AlternateScreenTerminal());

    this.client =
      options.client ??
      createAgentClient({
        baseUrl: this.config.serverUrl,
        fetchImpl: this.fetchImpl,
        getHeaders: () => buildAuthHeaders(this.config),
      });
    this.store = createAgentVanillaStore(this.client);

    this.tui = new TUI(this.terminal, true);
    this.transcript = new TranscriptViewport(this.theme);

    const slashCtx = this.buildSlashContext();
    this.composer = new Composer({
      tui: this.tui,
      theme: this.theme,
      slashCommands: this.commandRegistry.toPiSlashCommands(slashCtx),
      onSubmit: (text) => {
        void this.handleComposerSubmit(text);
      },
      onChange: () => {
        this.scheduler.schedule(false);
      },
    });

    this.appShell = new AppShell({
      getRows: () => this.terminal.rows,
      getViewModel: () => ({
        state: this.store.getState(),
        config: this.config,
        connection: this.connection,
        showReasoning: this.showReasoning,
        showToolDetails: this.showToolDetails,
        toastMessage: this.toastMessage,
        hasOverlay: this.tui.hasOverlay(),
      }),
      transcript: this.transcript,
      composer: this.composer,
      theme: this.theme,
    });

    this.scheduler = new FrameScheduler((force) => {
      if (!this.disposed) {
        this.tui.requestRender(force);
      }
    }, 33);

    this.exitPromise = new Promise<void>((resolve) => {
      this.exitResolve = resolve;
    });

    this.tui.addChild(this.appShell);
    this.bindStoreSubscription();
  }

  getStore(): AgentVanillaStore {
    return this.store;
  }

  getTranscript(): TranscriptViewport {
    return this.transcript;
  }

  isShowingReasoning(): boolean {
    return this.showReasoning;
  }

  async start(initialConversationId?: string): Promise<void> {
    this.installProcessHooks();
    this.unsubInput = this.tui.addInputListener((data) =>
      this.handleGlobalInput(data),
    );
    this.tui.setFocus(this.composer.editor);
    this.tui.start();
    this.terminal.setTitle("MAgent");
    this.scheduler.flushImmediate(true);

    await this.connectAndBootstrap(initialConversationId);
  }

  waitForExit(): Promise<void> {
    return this.exitPromise;
  }

  async shutdown(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    const state = this.store.getState();
    if (state.isStreaming) {
      await state.stopGeneration().catch(() => {});
    }

    this.stopSpinner();
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.scheduler.dispose();
    this.unsubStore?.();
    this.unsubStore = null;
    this.unsubInput?.();
    this.unsubInput = null;
    this.processHookCleanup?.();
    this.processHookCleanup = null;

    this.tui.stop();
    await this.terminal.drainInput(200, 30).catch(() => {});
    this.exitResolve?.();
  }

  private bindStoreSubscription(): void {
    this.unsubStore?.();
    this.unsubStore = this.store.subscribe((next, prev) => {
      if (next.isStreaming && !prev.isStreaming) {
        this.startSpinner();
        this.terminal.setProgress(true);
      } else if (!next.isStreaming && prev.isStreaming) {
        this.stopSpinner();
        this.terminal.setProgress(false);
      }

      if (next.activeConversationId !== prev.activeConversationId) {
        this.transcript.resetScroll();
      }

      const structuralChange =
        next.activeConversationId !== prev.activeConversationId ||
        next.conversations.length !== prev.conversations.length ||
        next.isStreaming !== prev.isStreaming ||
        next.lastError !== prev.lastError;

      if (structuralChange) {
        this.scheduler.flushImmediate(false);
      } else {
        this.scheduler.schedule(false);
      }
    });
  }

  private async connectAndBootstrap(conversationId?: string): Promise<void> {
    this.connection = "connecting";
    this.scheduler.flushImmediate(false);

    try {
      await this.client.healthz();
      this.connection = "connected";
    } catch {
      this.connection = "disconnected";
      this.showToast(
        `无法连接到 ${this.config.serverUrl}，可使用 /server <url> 重连`,
      );
      this.scheduler.flushImmediate(false);
      return;
    }

    const st = this.store.getState();
    await Promise.all([st.loadProfiles(), st.loadConversations()]);

    if (this.config.profile) {
      const profiles = this.store.getState().profiles;
      if (profiles.some((p) => p.name === this.config.profile)) {
        this.store.getState().setSelectedProfile(this.config.profile);
      }
    }

    if (conversationId) {
      await this.store.getState().selectConversation(conversationId);
    }
    this.scheduler.flushImmediate(false);
  }

  private async reconnectWithNewConfig(patch: Partial<CliConfig>): Promise<void> {
    const validated = CliConfigSchema.parse({
      ...this.config,
      ...patch,
    });
    const serverChanged = validated.serverUrl !== this.config.serverUrl;
    this.config = validated;
    try {
      savePersistedConfig(validated, this.configPath);
    } catch {
      // Non-fatal in read-only environments
    }

    if (serverChanged) {
      const currentState = this.store.getState();
      if (currentState.isStreaming) {
        await currentState.stopGeneration().catch(() => {});
      }
      this.client = createAgentClient({
        baseUrl: this.config.serverUrl,
        fetchImpl: this.fetchImpl,
        getHeaders: () => buildAuthHeaders(this.config),
      });
      this.store = createAgentVanillaStore(this.client);
      this.transcript.clearCache();
      this.transcript.resetScroll();
      this.bindStoreSubscription();
    } else {
      this.store.getState().startNewConversation();
    }

    await this.connectAndBootstrap();
  }

  private startSpinner(): void {
    if (this.spinnerTimer) return;
    this.spinnerTimer = setInterval(() => {
      this.transcript.advanceSpinner();
      this.scheduler.schedule(false);
    }, 90);
  }

  private stopSpinner(): void {
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
  }

  private showToast(message: string, durationMs = 2600): void {
    this.toastMessage = message;
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toastMessage = null;
      this.toastTimer = null;
      this.scheduler.schedule(false);
    }, durationMs);
    this.scheduler.flushImmediate(false);
  }

  private openOverlay(
    component: Component,
    width: number | `${number}%` = "65%",
  ): void {
    this.tui.showOverlay(component, {
      anchor: "center",
      width,
      minWidth: 44,
      maxHeight: "80%",
      margin: 1,
    });
    this.scheduler.flushImmediate(false);
  }

  private closeOverlay(): void {
    this.tui.hideOverlay();
    if (!this.tui.hasOverlay()) {
      this.tui.setFocus(this.composer.editor);
    }
    this.scheduler.flushImmediate(false);
  }

  private handleGlobalInput(
    data: string,
  ): { consume?: boolean; data?: string } | undefined {
    const mouse = parseMouseEvent(data);
    if (mouse) {
      if (!this.tui.hasOverlay()) {
        this.handleMouseEvent(mouse);
      }
      return { consume: true };
    }

    if (this.tui.hasOverlay()) {
      return undefined;
    }

    const state = this.store.getState();

    // Ctrl+C: abort active stream first; when idle, clear non-empty input or exit.
    if (matchesKey(data, Key.ctrl("c"))) {
      if (state.isStreaming) {
        void state.stopGeneration();
        this.showToast("已中止当前生成");
        return { consume: true };
      }
      if (this.composer.getText().trim().length > 0) {
        this.composer.setText("");
        this.showToast("已清空输入（再次按 Ctrl+C 退出）", 2000);
        return { consume: true };
      }
      void this.shutdown();
      return { consume: true };
    }

    // Esc: abort stream or dismiss autocomplete.
    if (matchesKey(data, Key.escape)) {
      if (state.isStreaming) {
        void state.stopGeneration();
        this.showToast("已中止当前生成");
        return { consume: true };
      }
      if (this.composer.isShowingAutocomplete()) {
        return undefined;
      }
      return { consume: true };
    }

    // Open session switcher overlay (/resume)
    if (matchesKey(data, Key.ctrl("r")) || matchesKey(data, Key.ctrl("b"))) {
      this.openConversationDrawer();
      return { consume: true };
    }

    if (matchesKey(data, Key.ctrl("n"))) {
      this.store.getState().startNewConversation();
      this.showToast("已切换到新对话");
      return { consume: true };
    }

    if (matchesKey(data, Key.ctrl("o"))) {
      this.showReasoning = !this.showReasoning;
      this.showToast(
        this.showReasoning ? "已展开思考过程" : "已折叠思考过程",
        1800,
      );
      return { consume: true };
    }

    if (matchesKey(data, Key.ctrl("t"))) {
      this.showToolDetails = !this.showToolDetails;
      this.showToast(
        this.showToolDetails ? "已展开工具详情" : "已折叠工具详情",
        1800,
      );
      return { consume: true };
    }

    // Smooth scrolling from anywhere (while keeping focus in composer!)
    if (matchesKey(data, Key.pageUp) || matchesKey(data, Key.ctrl("u"))) {
      this.transcript.pageUp();
      this.scheduler.flushImmediate(false);
      return { consume: true };
    }

    if (matchesKey(data, Key.pageDown) || matchesKey(data, Key.ctrl("d"))) {
      this.transcript.pageDown();
      this.scheduler.flushImmediate(false);
      return { consume: true };
    }

    if (matchesKey(data, Key.shift("up")) || matchesKey(data, Key.alt("up"))) {
      this.transcript.scrollUp(3);
      this.scheduler.flushImmediate(false);
      return { consume: true };
    }

    if (
      matchesKey(data, Key.shift("down")) ||
      matchesKey(data, Key.alt("down"))
    ) {
      this.transcript.scrollDown(3);
      this.scheduler.flushImmediate(false);
      return { consume: true };
    }

    if (matchesKey(data, Key.ctrl("home"))) {
      this.transcript.scrollToTop();
      this.scheduler.flushImmediate(false);
      return { consume: true };
    }

    if (matchesKey(data, Key.ctrl("end"))) {
      this.transcript.scrollToBottom();
      this.scheduler.flushImmediate(false);
      return { consume: true };
    }

    // Quick-send suggested prompts via number keys 1-4 on empty welcome screen.
    if (
      !state.isStreaming &&
      this.composer.getText().length === 0 &&
      selectActiveMessages(state).length === 0 &&
      /^[1-4]$/.test(data)
    ) {
      const profile =
        state.profiles.find((p) => p.name === state.selectedProfile) ??
        state.profiles[0];
      const prompt = profile?.suggested_prompts[Number(data) - 1];
      if (prompt) {
        void this.sendUserPrompt(prompt);
        return { consume: true };
      }
    }

    return undefined;
  }

  private handleMouseEvent(mouse: ParsedMouseEvent): void {
    if (mouse.kind === "wheel_up") {
      this.transcript.scrollUp(3);
      this.scheduler.flushImmediate(false);
      return;
    }

    if (mouse.kind === "wheel_down") {
      this.transcript.scrollDown(3);
      this.scheduler.flushImmediate(false);
      return;
    }

    if (mouse.kind === "left_press") {
      const { jumpButton } = this.appShell.getLayoutMetrics();
      if (
        jumpButton &&
        mouse.row === jumpButton.row &&
        mouse.col >= jumpButton.startCol &&
        mouse.col <= jumpButton.endCol
      ) {
        this.transcript.scrollToBottom();
        this.scheduler.flushImmediate(false);
      }
    }
  }

  private async handleComposerSubmit(rawText: string): Promise<void> {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    this.composer.addToHistory(trimmed);

    if (trimmed.startsWith("/")) {
      await this.commandRegistry.execute(trimmed, this.buildSlashContext());
      return;
    }

    await this.sendUserPrompt(trimmed);
  }

  private async sendUserPrompt(text: string): Promise<void> {
    this.transcript.scrollToBottom();
    this.store.getState().clearError();
    await this.store.getState().sendMessage(text);
  }

  private openConversationDrawer(): void {
    const state = this.store.getState();
    const overlay = new ConversationDrawerOverlay({
      conversations: state.conversations,
      activeConversationId: state.activeConversationId,
      theme: this.theme,
      onSelectNew: () => {
        this.closeOverlay();
        this.store.getState().startNewConversation();
      },
      onSelectConversation: (id) => {
        this.closeOverlay();
        void this.store.getState().selectConversation(id);
      },
      onPin: (conv) => {
        this.closeOverlay();
        void this.store
          .getState()
          .togglePinConversation(conv.id)
          .then((updated) =>
            this.showToast(updated.pinned ? "已置顶会话" : "已取消置顶"),
          )
          .catch(() => {});
      },
      onRename: (conv) => {
        this.closeOverlay();
        this.openRenameOverlay(conv.id, conv.title);
      },
      onDelete: (conv) => {
        this.closeOverlay();
        this.openDeleteOverlay(conv.id, conv.title || "新对话");
      },
      onCancel: () => this.closeOverlay(),
    });
    this.openOverlay(overlay, "68%");
  }

  private openProfileOverlay(): void {
    const state = this.store.getState();
    const overlay = new ProfilePickerOverlay({
      profiles: state.profiles,
      selectedProfile: state.selectedProfile,
      theme: this.theme,
      onSelect: (name) => {
        this.closeOverlay();
        this.store.getState().setSelectedProfile(name);
        this.config = { ...this.config, profile: name };
        try {
          savePersistedConfig({ profile: name }, this.configPath);
        } catch {
          // Ignore persistence errors
        }
        this.showToast(`已切换 Profile: ${name}`);
      },
      onCancel: () => this.closeOverlay(),
    });
    this.openOverlay(overlay, "60%");
  }

  private openRenameOverlay(convId: string, currentTitle: string): void {
    const overlay = new RenameModalOverlay({
      initialTitle: currentTitle,
      theme: this.theme,
      onConfirm: (nextTitle) => {
        this.closeOverlay();
        void this.store
          .getState()
          .renameConversation(convId, nextTitle)
          .then(() => this.showToast(`已重命名为「${nextTitle}」`))
          .catch(() => {});
      },
      onCancel: () => this.closeOverlay(),
    });
    this.openOverlay(overlay, "55%");
  }

  private openDeleteOverlay(convId: string, title: string): void {
    const overlay = new ConfirmModalOverlay({
      title: "删除会话",
      message: `确认永久删除会话「${title}」吗？此操作不可撤销。`,
      theme: this.theme,
      onConfirm: () => {
        this.closeOverlay();
        void this.store
          .getState()
          .deleteConversation(convId)
          .then(() => this.showToast("已删除会话"))
          .catch(() => {});
      },
      onCancel: () => this.closeOverlay(),
    });
    this.openOverlay(overlay, "55%");
  }

  private openHelpOverlay(): void {
    const overlay = new HelpOverlay({
      theme: this.theme,
      onClose: () => this.closeOverlay(),
    });
    this.openOverlay(overlay, "76%");
  }

  private buildSlashContext(): SlashCommandContext {
    return {
      newConversation: (profileName) => {
        const st = this.store.getState();
        if (profileName) {
          st.setSelectedProfile(profileName);
        }
        st.startNewConversation();
        this.showToast(
          profileName ? `已新建对话 (profile=${profileName})` : "已新建对话",
        );
      },
      openProfilePicker: (profileName) => {
        if (profileName) {
          const st = this.store.getState();
          if (
            st.profiles.length > 0 &&
            !st.profiles.some((p) => p.name === profileName)
          ) {
            this.showToast(`未找到 Profile: ${profileName}`);
            return;
          }
          st.setSelectedProfile(profileName);
          this.config = { ...this.config, profile: profileName };
          this.showToast(`已切换 Profile: ${profileName}`);
          return;
        }
        this.openProfileOverlay();
      },
      openConversationDrawer: () => {
        this.openConversationDrawer();
      },
      openRenameModal: async (title) => {
        const st = this.store.getState();
        const activeId = st.activeConversationId;
        if (!activeId) {
          this.showToast("当前是草稿会话，发出首句后可重命名");
          return;
        }
        if (title) {
          await st.renameConversation(activeId, title);
          this.showToast(`已重命名为「${title}」`);
          return;
        }
        const current = st.conversations.find((c) => c.id === activeId);
        this.openRenameOverlay(activeId, current?.title ?? "");
      },
      togglePinActive: async () => {
        const st = this.store.getState();
        const activeId = st.activeConversationId;
        if (!activeId) {
          this.showToast("当前是草稿会话，无法置顶");
          return;
        }
        const updated = await st.togglePinConversation(activeId);
        this.showToast(updated.pinned ? "已置顶当前会话" : "已取消置顶");
      },
      openDeleteConfirm: () => {
        const st = this.store.getState();
        const activeId = st.activeConversationId;
        if (!activeId) {
          this.showToast("当前没有可删除的已保存会话");
          return;
        }
        const current = st.conversations.find((c) => c.id === activeId);
        this.openDeleteOverlay(activeId, current?.title || "新对话");
      },
      copyLastReply: (mode) => {
        const messages = selectActiveMessages(this.store.getState());
        const text = extractAssistantCopyText(
          messages,
          mode,
          extractLastCodeBlock,
        );
        if (!text) {
          this.showToast(
            mode === "code" ? "未找到可复制的代码块" : "暂无可复制的助手回复",
          );
          return;
        }
        const result = copyToClipboard(text, (seq) => this.terminal.write(seq));
        if (result.ok) {
          this.showToast(
            `已复制${mode === "code" ? "代码块" : "回复"} (${result.method})`,
          );
        } else {
          this.showToast(result.error ?? "复制失败");
        }
      },
      switchUser: async (userId) => {
        if (!userId) {
          this.showToast(`当前用户: ${this.config.userId}（用法: /user <id>）`);
          return;
        }
        await this.reconnectWithNewConfig({ userId });
        this.showToast(`已切换用户为 ${userId}`);
      },
      switchServer: async (url) => {
        if (!url) {
          this.showToast(
            `当前服务: ${this.config.serverUrl}（用法: /server <url>）`,
          );
          return;
        }
        try {
          await this.reconnectWithNewConfig({ serverUrl: url });
          this.showToast(`已连接至 ${this.config.serverUrl}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.showToast(`无效服务地址: ${msg}`);
        }
      },
      clearComposerAndError: () => {
        this.composer.setText("");
        this.store.getState().clearError();
        this.showToast("已清空输入与错误提示", 1500);
      },
      openHelp: () => {
        this.openHelpOverlay();
      },
      quit: async () => {
        await this.shutdown();
      },
      notify: (message) => {
        this.showToast(message);
      },
      getProfileNames: () =>
        this.store.getState().profiles.map((p) => p.name),
    };
  }

  private installProcessHooks(): void {
    if (!this.registerProcessHooks) return;
    const onSignal = () => {
      void this.shutdown();
    };
    const onFatal = (err: unknown) => {
      this.tui.stop();
      process.stderr.write(
        `MAgent CLI unexpected error: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
      );
      process.exit(1);
    };
    process.on("SIGTERM", onSignal);
    process.on("uncaughtException", onFatal);
    process.on("unhandledRejection", onFatal);

    this.processHookCleanup = () => {
      process.off("SIGTERM", onSignal);
      process.off("uncaughtException", onFatal);
      process.off("unhandledRejection", onFatal);
    };
  }
}

export async function runTuiMode(options: {
  config: CliConfig;
  flags: CliFlags;
}): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write(
      '当前终端不是交互式 TTY。非交互提问请使用: magent ask "<内容>"\n',
    );
    return 1;
  }

  const controller = new TuiAppController({
    initialConfig: options.config,
    flags: options.flags,
    useAlternateScreen: true,
    registerProcessHooks: true,
  });

  await controller.start(options.flags.conversationId);
  await controller.waitForExit();
  return 0;
}
