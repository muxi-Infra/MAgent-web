import type { Component } from "@mariozechner/pi-tui";
import { selectActiveMessages, type AgentState } from "@muxi/agent-client/vanilla";
import type { CliConfig } from "../../config/types.js";
import type { Composer } from "../components/composer.js";
import {
  renderBottomStatus,
  type ConnectionStatus,
} from "../components/status-bar.js";
import type {
  JumpButtonBounds,
  TranscriptViewport,
} from "../components/transcript-viewport.js";
import type { CliTheme } from "../theme.js";
import { fitWidth } from "./lines.js";

export interface AppShellViewModel {
  state: AgentState;
  config: CliConfig;
  connection: ConnectionStatus;
  showReasoning: boolean;
  showToolDetails: boolean;
  toastMessage: string | null;
  hasOverlay: boolean;
}

export interface AppShellLayoutMetrics {
  /** 1-based last row belonging to transcript (above composer) */
  transcriptBottomRow: number;
  /** 1-based clickable Jump-to-bottom button bounds, or null if not shown */
  jumpButton: { row: number; startCol: number; endCol: number } | null;
}

/**
 * Full-width single-column Claude Code layout:
 * - Full-width scrollable transcript (no sidebar, no noisy top chrome)
 * - Clean hairline-bordered composer (`❯ `)
 * - Compact 2-line status block underneath the composer
 */
export class AppShell implements Component {
  private readonly getRows: () => number;
  private readonly getViewModel: () => AppShellViewModel;
  private readonly transcript: TranscriptViewport;
  private readonly composer: Composer;
  private readonly theme: CliTheme;
  private lastMetrics: AppShellLayoutMetrics = {
    transcriptBottomRow: 20,
    jumpButton: null,
  };

  constructor(options: {
    getRows: () => number;
    getViewModel: () => AppShellViewModel;
    transcript: TranscriptViewport;
    composer: Composer;
    theme: CliTheme;
  }) {
    this.getRows = options.getRows;
    this.getViewModel = options.getViewModel;
    this.transcript = options.transcript;
    this.composer = options.composer;
    this.theme = options.theme;
  }

  getLayoutMetrics(): AppShellLayoutMetrics {
    return this.lastMetrics;
  }

  invalidate(): void {
    this.transcript.clearCache();
    this.composer.invalidate();
  }

  render(width: number): string[] {
    const safeWidth = Math.max(24, width);
    const totalRows = Math.max(10, this.getRows());
    const vm = this.getViewModel();
    const { state, config } = vm;

    const activeProfile =
      state.profiles.find((p) => p.name === state.selectedProfile) ??
      state.profiles[0];
    const activeConv = state.activeConversationId
      ? state.conversations.find((c) => c.id === state.activeConversationId)
      : undefined;
    const messages = selectActiveMessages(state);

    const userLabel = config.token.trim()
      ? "auth:jwt"
      : config.userId || "dev-user-1";

    const statusLines = renderBottomStatus({
      profileName: activeProfile?.name ?? state.selectedProfile ?? config.profile,
      modelName: activeProfile?.model ?? "",
      serverUrl: config.serverUrl,
      userLabel,
      conversationTitle: activeConv?.title ?? "",
      messages,
      connection: vm.connection,
      isStreaming: state.isStreaming,
      showReasoning: vm.showReasoning,
      width: safeWidth,
      theme: this.theme,
    });

    this.composer.setFocused(!vm.hasOverlay);
    this.composer.setDisabled(state.isStreaming);

    let composerLines = this.composer.render(safeWidth);
    const maxComposerRows = Math.max(3, Math.floor((totalRows - statusLines.length) * 0.45));
    if (composerLines.length > maxComposerRows) {
      composerLines = composerLines.slice(0, maxComposerRows);
    }

    const transcriptHeight = Math.max(
      4,
      totalRows - composerLines.length - statusLines.length,
    );

    const transcriptLines = this.transcript.render({
      conversationTitle: activeConv?.title ?? "",
      messages,
      profile: activeProfile,
      isStreaming: state.isStreaming,
      loadingMessages: state.loadingMessages,
      showReasoning: vm.showReasoning,
      showToolDetails: vm.showToolDetails,
      lastError: state.lastError,
      toastMessage: vm.toastMessage,
      width: safeWidth,
      height: transcriptHeight,
    });

    const localJump: JumpButtonBounds | null =
      this.transcript.getJumpButtonBounds();
    this.lastMetrics = {
      transcriptBottomRow: transcriptLines.length,
      jumpButton: localJump
        ? {
            row: localJump.localRow + 1,
            startCol: localJump.startCol,
            endCol: localJump.endCol,
          }
        : null,
    };

    const fittedComposer = composerLines.map((line) => fitWidth(line, safeWidth));
    return [...transcriptLines, ...fittedComposer, ...statusLines];
  }
}
