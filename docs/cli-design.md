# `MAgent-cli` 终端客户端技术方案设计（CLI & TUI Design）

> [!NOTE]
> 本文档定义 Muxi Agent 多渠道终端客户端 **`@muxi/cli`**（可执行命令 `magent`，位于 `MAgent-web/apps/cli`）的完整技术方案。
> 本方案在严格遵循既有架构边界与跨端契约的前提下，结合并借鉴了 **`pi`（`@mariozechner/pi-tui`）**、**OpenAI `codex`（`codex-rs/tui` 与早期 Ink 演进经验）** 与 **`dsh`（DeepSeek Harness · `dsh-tui` / `dsh-tui-pi`）** 等开源项目的终端架构实践。
> - 关联文档：[整体架构总览](./architecture.md) ｜ [统一接口规范（API Spec）](./api-spec.md) ｜ [Web 与 `@muxi/agent-client` 设计](./web-design.md)

---

## 1. 定位目标与核心架构决策（ADR）

### 1.1 产品定位
`magent` 是 **`MAgent-server` 的官方终端一等渠道客户端**（对应 [architecture.md](./architecture.md) ADR-01）：
1. **远程优先，多端数据互通**：直连 `MAgent-server` 的 `/api/v1/*` REST + SSE 协议，默认使用 `X-Channel: cli` 与 `X-User-ID: dev-user-1`（在服务端 `isolate_channels: false` 时与 `apps/web` 天然共享同一套会话列表与历史记录）。
2. **双形态入口**：
   - **默认全屏富 TUI（`magent`）**：可折叠会话侧边栏 + 可滚动对话视口 + 可折叠思考块 + Markdown 渲染 + Slash 命令 + 快捷键驱动，定位对标 Claude Code / OpenCode / pi。
   - **非交互单次与管道模式（`magent ask`）**：支持 `stdin` 管道、脚本集成与 `--debug-sse` 原始 SSE 帧输出，兼顾日常提效与服务端联调。

### 1.2 核心架构决策（ADR）

| 编号 | 架构决策 | 核心理由 |
|---|---|---|
| **ADR-CLI-01** | **落位于 `MAgent-web/apps/cli`，复用 `@muxi/agent-client`** | `MAgent-web` 的 [pnpm-workspace.yaml](../pnpm-workspace.yaml) 已纳入 `apps/*`，且 `@muxi/agent-client` 已在编译期强制零 DOM（`lib: ["ES2022"]`），Node 20+ 原生 `fetch` / `AbortController` / `TextDecoder` 直接可用，协议类型、SSE 解析与会话状态机零重复造轮子 |
| **ADR-CLI-02** | **无破坏性拆分 `createAgentVanillaStore`（`zustand/vanilla`）** | 当前 [store.ts](../packages/agent-client/src/store.ts) 通过 `zustand` 默认入口创建 React Hook，间接引入 `react`。拆分出零 React 依赖的 `createAgentVanillaStore(client)`，再由 `createAgentStore(client)` 包装为 React Hook（对 Web / RN 100% 向后兼容），使 CLI 可脱离 React 运行时直接订阅状态机 |
| **ADR-CLI-03** | **首选 `@mariozechner/pi-tui` 作为终端渲染底座** | 规避 React/Ink 在高频流式 Markdown 下的 VDOM + Yoga 重排闪烁与中文 IME/粘贴顽疾；直接获得行数组差分渲染、CSI 2026 同步输出、Bracketed Paste、CJK 宽字符计算与内置 `Editor`/`Markdown`/`SelectList`/`Overlay` 原语（下文第 2 节详述与 Ink 的对比） |
| **ADR-CLI-04** | **借鉴 Codex `HistoryCell` 缓存 + 30fps 节流渲染** | 已完成历史消息按 `(message.id, width, expanded)` 缓存为不可变行数组，流式输出期间 O(1) 仅重渲染末尾 `streaming` 消息；SSE 高频增量以 ~33ms（30fps）节流合并推帧，CPU 与 I/O 占用恒定极低 |
| **ADR-CLI-05** | **宽屏双栏 + 窄屏 Overlay 自适应布局** | 终端宽度 `>= 100` 列时展示「可折叠左侧边栏 + 主对话区」；`< 100` 列时自动收起侧边栏，切换为 `pi`/`codex` 风格的「单栏全宽主视口 + `Overlay` 会话抽屉」，同时保留 `Ctrl+B` 手动开关 |
| **ADR-CLI-06** | **全屏 Alternate Screen 配合 `/copy` 与 `ask` 兜底复制体验** | 全屏模式切入 Alternate Screen Buffer（退出恢复原终端不脏屏），针对全屏 TUI 下终端鼠标跨屏选文本不便的共性痛点，配套 `/copy`（复制末条回复/代码块到剪贴板）与 `magent ask`（直接输出到原生 scrollback） |

---

## 2. 开源项目深度借鉴与技术选型（`pi` / `codex` / `dsh`）

### 2.1 三大开源参考的核心设计拆解

#### 1. `pi`（`mariozechner/pi-mono` · `@mariozechner/pi-tui`）
`pi` 的作者在踩遍 Ink 坑后，专门为 AI 流式终端场景从零设计了纯 TypeScript 渲染库 **`@mariozechner/pi-tui`**（当前 npm `0.73.x`，要求 `node >= 20.0.0`，零原生 C++ 依赖，仅依赖 `chalk`、`marked`、`get-east-asian-width`、`mime-types`）：
- **极简组件契约**：不引入 Virtual DOM 与 Flexbox 布局引擎，每个组件只实现 `render(width: number): string[]`、`handleInput?(data: string)`、`invalidate()`，直接输出带 ANSI 样式的行数组。
- **行级差分渲染（Differential Rendering）**：每帧逐行对比 `prevLines[i] === nextLines[i]`，定位第一个变化行后用 ANSI 光标移动（`\x1b[nA`/`\x1b[nB`）原地覆写增量行，避免清屏重画。
- **CSI 2026 原子刷屏（Synchronized Output）**：整批差分输出用 `CSI ? 2026 h` / `CSI ? 2026 l` 包裹，现代终端（Ghostty、iTerm2、Kitty、WezTerm、Windows Terminal）在单次垂直同步周期内原子刷新，彻底消除流式撕裂与闪烁。
- **面向 Agent 的内置原语**：原生内置 `ProcessTerminal`（raw mode + 键盘转义序列解析）、`Editor`（多行输入 + Bracketed Paste 模式 + `/` 补全）、`Markdown`（`marked` + CJK 宽字符精确折行）、`SelectList` 与浮层 `Overlay`。

#### 2. OpenAI `codex`（`openai/codex` · Legacy TS/Ink → `codex-rs/tui`）
Codex CLI 的架构演进提供了极其宝贵的反面与正面教材：
- **从 Ink 迁移的教训**：第一代 Codex 使用 TypeScript + Ink，虽然开发快且天然写入终端原生 scrollback，但在高频流式输出 + 动态高度底栏 + 长历史对话时出现严重闪烁、Yoga 布局抖动与粘贴卡顿。
- **双视口与 `HistoryCell` 不可变抽象**：重写后的 `codex-rs/tui`（Ratatui）将架构严格拆分为 `codex-core`（状态与事件流）和 `codex-tui`（纯事件投影），把每条历史记录封装为不可变 `HistoryCell`：
  - **Inline Viewport（默认）**：底部保留固定高度交互区，已完成消息通过 `insert_before` 刷进终端原生 scrollback，原生鼠标选择/滚轮完全可用；
  - **Fullscreen / Owned Transcript Mode**：切入 Alternate Screen 查看深历史、搜索与复杂面板。
- **对我们的启示**：全屏 TUI 下必须有「不可变历史 Cell 缓存 + 虚拟视口滚动」以保持 O(1) 渲染成本，同时必须正视 Alternate Screen 的复制痛点（用 `/copy` 与 `ask` 补齐）。

#### 3. `dsh`（DeepSeek Harness · `dsh-tui` / `dsh-tui-pi`）
DeepSeek Harness（基于 Cordis 插件内核）的 TUI 生态（同时存在 Ink 版 `dsh-tui` 与 pi-tui 版 `dsh-tui-pi`）验证了以下工程模式：
- **纯事件投影客户端（Event Projection Client）**：TUI 不拥有业务真相源，只订阅服务端/内核发射的结构化 `SessionEvent` 并将其投影为视图状态。——这与我们的 **`MAgent-server`（真相源） + `@muxi/agent-client`（事件投影 Store）** 高度同构！
- **流式节流 + 虚拟化**：面对 60+ chunks/s 的 SSE 文本流与思考流，渲染层必须做时间窗合并（如 30fps）和可见窗口裁剪（只渲染视口内行），绝不把数千行历史每次都重新 layout。
- **Slash 命令 + 模态浮层优先**：高频操作（切换模型/Profile、切换会话、改名、删除确认）通过模态浮层 + 键盘模糊筛选完成，避免界面堆砌复杂表单控件。

### 2.2 终端渲染引擎横向选型对比

| 评估维度 | **`@mariozechner/pi-tui`（首选推荐）** | `Ink 6/7`（React 19 备选） | Rust + `Ratatui`（不选） |
|---|---|---|---|
| **复用 `@muxi/agent-client`** | ✅ 100% 复用（`zustand/vanilla`） | ✅ 100% 复用（React Hook） | ❌ 需用 Rust 重写全部协议与状态机 |
| **高频 SSE 流式防闪烁** | ⭐⭐⭐⭐⭐ 逐行 Diff + CSI 2026 | ⭐⭐⭐ 需手动节流 + 虚拟化 + 包装同步输出 | ⭐⭐⭐⭐⭐ 双缓冲 Cell Diff |
| **CJK 中文宽度 / 粘贴 / 多行输入** | ⭐⭐⭐⭐⭐ 内置 `get-east-asian-width` + Bracketed Paste + 多行 `Editor` | ⭐⭐ `ink-text-input` 对中文宽字符与多行粘贴支持较弱，常需重写输入器 | ⭐⭐⭐⭐ 需组合 `tui-textarea` + `unicode-width` |
| **双栏侧边栏布局难度** | ⭐⭐⭐⭐ 需写 ~80 行 `SplitPane` 按 `visibleWidth` 拼行 | ⭐⭐⭐⭐⭐ Yoga Flexbox 原生 `<Box flexDirection="row">` | ⭐⭐⭐⭐⭐ `Layout::horizontal` 原生支持 |
| **包体积与启动速度** | ⭐⭐⭐⭐⭐ 极轻，无 React / Yoga WASM 开销，秒开 | ⭐⭐⭐ 需加载 React 19 + Yoga | ⭐⭐⭐⭐⭐ 单二进制毫秒启动 |
| **测试友好度** | ⭐⭐⭐⭐⭐ 注入 `VirtualTerminal` 直接断言帧文本快照 | ⭐⭐⭐⭐ `ink-testing-library` | ⭐⭐⭐⭐ `TestBackend` |

### 2.3 综合采纳策略（取三家之长）
- **取自 `pi`**：直接采用 `@mariozechner/pi-tui` 的差分渲染循环、CSI 2026 同步输出、`Editor`、`Markdown`、`SelectList`、`Overlay` 与 CJK 宽字符处理。
- **取自 `codex`**：引入 `HistoryCell` 不可变行缓存、虚拟滚动视口与「全屏交互 + 命令行直出（`ask`）」互补体验。
- **取自 `dsh`**：坚持纯事件投影架构（UI 只消费 `@muxi/agent-client` 状态投影，零协议耦合）、30fps 渲染节流与统一 Slash 命令面板。

> [!TIP]
> **备选路径说明**：如果团队后续非常希望在 CLI 中复用 React JSX 心智模型（与 `apps/web` 完全同一套写法），本方案第 3、4、6、7 节的架构、配置体系、状态机与 `ask` 模式全部保持不变，仅需将第 5 节的 UI 渲染层从 `pi-tui` 替换为 `Ink 6 + React 19` 即可平滑切换。

---

## 3. 总体架构与数据流设计

### 3.1 系统分层架构图

```mermaid
flowchart TB
    subgraph Server["MAgent-server (Go + Gin)"]
        REST["REST API (/api/v1/profiles, /conversations, /messages, /stop)"]
        SSE["SSE Stream (POST /api/v1/chat)"]
    end

    subgraph SharedPkg["@muxi/agent-client (packages/agent-client · 零 DOM / 零 React)"]
        API["createAgentClient (Node 20 native fetch)"]
        Parser["parseSSEStream (UTF-8 流式解析)"]
        VanillaStore["createAgentVanillaStore (zustand/vanilla · 新增导出)"]
        ReactHook["createAgentStore (React Hook 包装 · 兼容 Web/RN)"]
    end

    subgraph CLI["MAgent-web / apps/cli (@muxi/cli · bin: magent)"]
        Entry["CLI 入口与参数路由 (cli-args.ts)"]
        Cfg["ConfigStore (~/.config/magent/config.json + ENV + Flags)"]

        subgraph AskMode["非交互模式 (magent ask)"]
            AskRunner["Pipe/Prompt Runner + stdout 流式输出 + --debug-sse"]
        end

        subgraph TUIMode["全屏 TUI 模式 (magent)"]
            Scheduler["FrameScheduler (store.subscribe -> 30fps 合并推帧)"]
            Router["KeyRouter & FocusManager (overlay > global > focus)"]
            Slash["SlashCommandRegistry (/new /profile /rename /copy ...)"]

            subgraph Layout["组合组件树 (render(width): string[])"]
                Header["StatusBar (连接态 / Profile / User / 会话标题)"]
                Split["SplitPane (宽屏双栏 / <100列自动单栏)"]
                Sidebar["Sidebar (会话列表 / 置顶 / 游标分页)"]
                Viewport["TranscriptViewport (虚拟滚屏 + HistoryCell 缓存)"]
                Composer["Composer (pi-tui Editor + Slash 补全)"]
                Footer["FooterBar (上下文快捷键提示)"]
                Overlays["Overlays (窄屏会话抽屉 / Profile 选择 / 重命名 / 删除确认 / 帮助)"]
            end

            Term["AlternateScreenTerminal (包装 pi-tui ProcessTerminal + CSI 2026 + 退出恢复守卫)"]
        end
    end

    REST <--> API
    SSE --> Parser --> API
    API --> VanillaStore
    VanillaStore --> ReactHook

    Entry --> Cfg
    Entry --> AskRunner
    Entry --> Scheduler

    Cfg --> API
    AskRunner --> API
    VanillaStore --> Scheduler --> Layout --> Term
    Term --> Router
    Router --> Slash --> VanillaStore
    Router --> Layout
```

### 3.2 `@muxi/agent-client` 的最小无破坏性改造

当前 [packages/agent-client/src/store.ts](../packages/agent-client/src/store.ts#L1) 使用 `import { create } from "zustand"`，在 Zustand 5 中默认入口会导入 `react`。为了在 `apps/cli` 中**完全免装 React** 同时 100% 兼容 `apps/web` 与 `ccnubox_rn`，仅需做如下极小重构：

```ts
// packages/agent-client/src/store.ts
import { createStore, type StoreApi } from "zustand/vanilla";
import { useStore } from "zustand";

export type AgentVanillaStore = StoreApi<AgentStore>;

/** 框架无关的纯 Vanilla Store，适用于 Node CLI / pi-tui / 非 React 运行时 */
export function createAgentVanillaStore(client: AgentClient): AgentVanillaStore {
  return createStore<AgentStore>((set, get) => ({
    // 现有全部 state 与 actions 保持完全不变
    ...
  }));
}

/** React Hook 工厂（保持原签名与行为，Web 与 RN 零改动） */
export function createAgentStore(client: AgentClient): AgentStoreHook {
  const vanilla = createAgentVanillaStore(client);
  const useBoundStore = ((selector?: (state: AgentStore) => unknown) =>
    useStore(vanilla, selector as never)) as AgentStoreHook;
  Object.assign(useBoundStore, vanilla);
  return useBoundStore;
}
```

- **`package.json` 导出**：`createAgentVanillaStore` 既可从主入口导出，也可以增加子路径 `"./vanilla"`（或将 `store-vanilla.ts` 独立拆分，避免主入口在未 tree-shake 时加载 `zustand` React 入口）。**推荐新增 `./vanilla` 子路径导出**，确保 Node CLI 在运行期**绝对不触碰 `react`**！
  ```json
  // packages/agent-client/package.json (新增子路径，不破坏现有 "." 与 "./assistant-ui")
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js", "require": "./dist/index.cjs" },
    "./vanilla": { "types": "./dist/vanilla/index.d.ts", "import": "./dist/vanilla/index.js", "require": "./dist/vanilla/index.cjs" },
    "./assistant-ui": { "types": "./dist/assistant-ui/index.d.ts", "import": "./dist/assistant-ui/index.js", "require": "./dist/assistant-ui/index.cjs" }
  }
  ```

### 3.3 SSE 事件到终端帧的 30fps 节流渲染管线

```mermaid
sequenceDiagram
    autonumber
    participant Server as MAgent-server (SSE)
    participant Store as AgentVanillaStore
    participant Sched as FrameScheduler (33ms 节流)
    participant View as TranscriptViewport (HistoryCell 缓存)
    participant TUI as pi-tui Engine (CSI 2026)

    Server-->>Store: reasoning.delta / text.delta (高频 50~100 chunks/s)
    Store->>Store: 按 part_id 不可变更新末尾 streaming Message
    Store->>Sched: subscribe 回调触发 markDirty()
    Note over Sched: 若 33ms 窗口内已排期，仅合并脏标记，不立即重绘
    Sched->>View: 定时器到期 -> invalidateActiveCell() + tui.requestRender()
    View->>View: 历史消息命中缓存 O(1)，仅重排最后一条流式消息
    View-->>TUI: 返回当前屏幕可视区 string[] (rows 行)
    TUI->>TUI: 逐行 diff prevLines vs nextLines
    TUI-->>Server: (无) — 仅向 stdout 写入 CSI 2026 包裹的最小 ANSI 补丁
```

---

## 4. 工程目录与构建集成规划

### 4.1 目录结构（`MAgent-web/apps/cli`）

```text
MAgent-web/
├── packages/
│   └── agent-client/
│       └── src/
│           ├── vanilla/
│           │   └── index.ts          # [新增] 零 React 入口：api / sse / types / errors / createAgentVanillaStore
│           └── ...
└── apps/
    ├── web/                          # 现有 React 19 + Rspack Web 端
    └── cli/                          # [新增] 官方终端客户端 (@muxi/cli, bin: magent)
        ├── package.json
        ├── tsconfig.json
        ├── rslib.config.ts           # 输出可执行 dist/cli.js (ESM + #!/usr/bin/env node)
        └── src/
            ├── index.ts              # CLI 总入口（参数解析 -> 分发 TUI 或 ask 子命令）
            ├── cli-args.ts           # 轻量零冗余参数解析（Node 内置 util.parseArgs）
            ├── config/
            │   ├── types.ts          # CliConfig 类型与默认值
            │   └── store.ts          # ~/.config/magent/config.json 原子读写 + ENV/Flag 合并
            ├── runtime/
            │   ├── client.ts         # 实例化 createAgentClient + createAgentVanillaStore
            │   └── clipboard.ts      # 跨平台剪贴板写入（pbcopy / xclip / wl-copy / OSC 52）
            ├── modes/
            │   ├── ask.ts            # 非交互单次/管道模式 + --debug-sse 原始帧打印
            │   └── tui.ts            # 全屏 TUI 生命周期装配、信号处理与主循环
            └── tui/
                ├── terminal.ts       # AlternateScreenTerminal（切屏 + 崩溃恢复守卫）
                ├── scheduler.ts      # FrameScheduler（30fps 节流 + Resize 去抖）
                ├── theme.ts          # 终端配色与语义令牌（支持 256/TrueColor 与 NO_COLOR）
                ├── focus.ts          # 焦点管理器与全局快捷键路由器
                ├── commands/
                │   ├── registry.ts   # Slash 命令注册、解析与自动补全提供器
                │   └── builtin.ts    # /new /profile /rename /pin /delete /user /server /copy /help /quit
                ├── layout/
                │   ├── app-shell.ts  # 根容器（StatusBar + SplitPane + Composer + FooterBar）
                │   ├── split-pane.ts # 双栏行合成容器（CJK visibleWidth 精确对齐）
                │   └── lines.ts      # 行裁剪、补齐、ANSI 安全截断工具
                ├── components/
                │   ├── status-bar.ts         # 顶栏（连接态 / Profile / Model / User / 流式状态）
                │   ├── footer-bar.ts         # 底栏（随焦点动态变化的快捷键提示）
                │   ├── sidebar.ts            # 左侧会话列表（置顶标星、流式指示、分页加载）
                │   ├── transcript-viewport.ts# 主对话虚拟滚屏 + HistoryCell LRU 缓存
                │   ├── message-cell.ts       # 单条 Message 渲染器（组合 parts[]）
                │   ├── reasoning-cell.ts     # 可折叠思考过程块（流式摘要 + Ctrl+O 展开）
                │   ├── tool-cell.ts          # 预留工具调用卡片（running / completed / error）
                │   ├── welcome-panel.ts      # 空会话欢迎语 + 推荐提问（数字键快发）
                │   └── composer.ts           # 包装 pi-tui Editor（多行输入 + Slash 补全）
                └── overlays/
                    ├── conversation-drawer.ts# 窄屏会话抽屉（复用 SelectList）
                    ├── profile-picker.ts     # Profile 切换弹窗
                    ├── rename-modal.ts       # 重命名弹窗
                    ├── confirm-modal.ts      # 删除二次确认弹窗
                    └── help-overlay.ts       # 快捷键与命令速查表
```

### 4.2 依赖与构建配置

#### `apps/cli/package.json` 关键配置
```json
{
  "name": "@muxi/cli",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": {
    "magent": "./dist/cli.js"
  },
  "scripts": {
    "dev": "tsx src/index.ts",
    "build": "rslib build",
    "start": "node dist/cli.js",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@mariozechner/pi-tui": "^0.73.1",
    "@muxi/agent-client": "workspace:*",
    "chalk": "^5.5.0",
    "zustand": "^5.0.0"
  },
  "devDependencies": {
    "@rslib/core": "^0.16.0",
    "@types/node": "^22.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.8.0",
    "vitest": "^3.0.0"
  }
}
```
- **零额外 CLI 解析重依赖**：直接使用 Node 20 内置的 `node:util` `parseArgs` 完成参数与子命令解析，启动耗时更低。
- **构建与 Turborepo 集成**：`rslib.config.ts` 使用 `format: "esm"`、`target: "node"`，通过 `banner: { js: "#!/usr/bin/env node" }` 写入 shebang，并在 `onAfterBuild` 设置产物可执行权限 `chmod 0o755`。根目录执行 `pnpm turbo run typecheck test build` 会按依赖拓扑自动先构建 `@muxi/agent-client` 再校验/构建 `@muxi/cli`。

---

## 5. 全屏 TUI 界面、组件与核心算法设计

### 5.1 自适应布局规范

#### 宽屏模式（`columns >= 100` 且侧边栏未收起）
```text
┌─ MAgent · assistant (gpt-4o-mini) · 127.0.0.1:8080 · dev-user-1 ──────── ● Connected ─┐
│ 会话 (12) [Ctrl+B]  │ Go context 原理讲解                                    ● Idle   │
│ ─────────────────── │ ─────────────────────────────────────────────────────────────── │
│ + 新建对话          │ You                                                      17:00  │
│ ★ Go 并发笔记       │ 用通俗的例子解释一下 Go 的 context                              │
│ ▸ Go context 原理   │                                                                 │
│   一周复习计划      │ Assistant · gpt-4o-mini                                  17:01  │
│   SQL 索引优化      │ ▸ 思考过程 (142 字 · Ctrl+O 展开)                               │
│                     │ 你可以把 Go 的 `context` 想象成餐厅里的**取餐号牌**：            │
│   [加载更多...]     │ 1. 取消传播：客人取消订单，后厨立刻停工                         │
│                     │ 2. 超时控制：超过 30 分钟自动作废                               │
│                     │                                          128 in / 64 out tokens │
│                     │ ─────────────────────────────────────────────────────────────── │
│                     │ > 输入消息或 /命令... (Shift+Enter 换行 · Enter 发送)           │
└─ Tab 切焦点 · Ctrl+B 侧栏 · Ctrl+O 思考 · Ctrl+N 新会话 · Esc 停止 · ? 帮助 ──────────┘
```

#### 窄屏模式（`columns < 100` 或用户按 `Ctrl+B` 收起侧边栏）
左侧边栏自动隐藏，主对话区占满 100% 宽度；按 `Ctrl+B` 或 `/conv` 弹出居中 `ConversationDrawerOverlay`（带模糊搜索与上下选择），选中后立即关闭并恢复输入焦点——彻底避免窄屏下每行文字被挤成竖条。

### 5.2 关键自研组件与算法细节

#### 1. `AlternateScreenTerminal`（终端生命周期与异常恢复守卫）
包装 `pi-tui` 的 `ProcessTerminal`，负责：
- 启动时写入：`\x1b[?1049h`（进入 Alternate Screen）+ `\x1b[?25l`（由组件控制光标可见性）+ `\x1b[?2004h`（启用 Bracketed Paste）。
- 退出时（正常退出、`SIGINT`、`SIGTERM`、`uncaughtException`、`unhandledRejection`）幂等执行恢复序列：`\x1b[?2004l` + `\x1b[?25h` + `\x1b[?1049l` + 退出 raw mode，**确保任何异常崩溃都不会把用户的宿主机终端留成黑屏或无回显状态**。

#### 2. `SplitPane`（双栏行合成容器）
解决 `pi-tui` 无内置横向分栏的问题，核心算法仅 ~70 行且严格处理 CJK 宽字符与 ANSI 序列：
- 按总宽度 `W` 分配：`leftWidth = clamp(Math.floor(W * 0.24), 24, 34)`，`rightWidth = W - leftWidth - 3`（中间 3 列为 ` │ `）。
- 分别调用 `left.render(leftWidth)` 与 `right.render(rightWidth)`，按屏幕可用高度 `H` 对齐行数（不足补空白行，超出按视图高度裁切）。
- 每行借助 `pi-tui` 导出的 `visibleWidth()` / `truncateToWidth()` 做 ANSI-safe 宽度补齐，严禁对带颜色转义码或中文字符的字符串直接用 `.length` 或 `.slice()`。

#### 3. `TranscriptViewport`（虚拟滚动 + `HistoryCell` 缓存）
直接吸收 OpenAI Codex 的 `HistoryCell` 与 `dsh-tui` 虚拟化实践：
- **Cell 缓存结构**：
  ```ts
  interface CachedCell {
    key: string;       // `${msg.id}:${width}:${reasoningExpanded}:${msg.status}:${msg.parts.length}`
    lines: string[];   // 已完成排版与 ANSI 着色的行数组
  }
  ```
  - 当 `msg.status !== "streaming"` 时，缓存永久有效（仅在终端 resize 或用户按 `Ctrl+O` 切换思考展开态时失效）。
  - 流式输出期间，历史 N-1 条消息 **0 次 Markdown 解析**，仅末尾正在生成的 `streaming` 消息按 30fps 重新生成行数组。
- **虚拟视口裁剪（Virtualization）**：
  - 将所有可见消息的 `lines` 拼接为逻辑行索引，仅切片 `[windowStart, windowStart + viewportHeight]` 输出给 `pi-tui`，无论历史对话累计 50 行还是 50,000 行，每帧输出行数恒等于当前终端高度。
- **智能吸底（Stick-to-Bottom）**：
  - 默认 `stickToBottom = true`，新 token 到达时自动滚到最底；
  - 用户按 `PageUp` / `Ctrl+U` / `↑` 上滚查看历史时，`stickToBottom` 置为 `false`（绝不把用户强行拉回底部），并在主区右下角叠加浮动提示 `↓ 新消息 (按 G 回底)`；
  - 滚动到底部或发送新消息时自动恢复 `stickToBottom = true`。

#### 4. 同构 `parts[]` 终端渲染规范
严格对齐 [api-spec.md](./api-spec.md) 的 `Part` 联合类型：

| `Part.type` | 流式阶段渲染 | 完成阶段渲染 | 交互操作 |
|---|---|---|---|
| `reasoning` | 琥珀色/灰暗斜体流式框：`▾ 思考中...`（若全局展开则实时显示内容；默认折叠时仅展示最新一行预览 + 字数） | 默认折叠：`▸ 思考过程 (N 字 · Ctrl+O 展开)`；展开后左侧加 `│` 灰线缩进展示 | `Ctrl+O` 切换全局或当前思考块展开/折叠 |
| `text` | 经 `pi-tui` `Markdown` 实时渲染（标题加粗着色、行内代码反色、代码块带语言标签与边框、列表自动缩进） | 冻结进入 `HistoryCell` 缓存 | `/copy` 复制最后一条正文或代码块 |
| `tool`（预留） | `◐ 调用工具 <name> ...` + `progress_text` | `✓ <name> (140ms)` 或 `✗ <name> 失败`（默认折叠 `input`/`output` JSON） | `Ctrl+T` 展开/折叠工具入参与输出详情 |
| `image`（预留） | — | `[图片: image/png · <url>]` 占位标签 | 兼容展示不报错 |

---

## 6. 交互状态机、快捷键与 Slash 命令规范

### 6.1 焦点与按键分发优先级
借鉴 `pi-tui` 与 `dsh-tui` 的焦点分层设计，定义 4 个互斥焦点域：
```ts
type FocusArea = "composer" | "sidebar" | "transcript" | "overlay";
```
按键输入严格按以下优先级路由：
1. **活跃 `Overlay`**：有模态弹窗（重命名、删除确认、Profile 选择、窄屏抽屉、帮助）时独占全部输入，`Esc` 固定关闭浮层并归还焦点；
2. **中断与紧急退出**：
   - `isStreaming === true` 时，按 **`Esc` 或 `Ctrl+C`** 立即触发 `store.stopGeneration()`（前端 `AbortController.abort()` + 后端 `POST /api/v1/conversations/:id/stop` 携带 `run_id` 精准中止），绝不直接退出进程；
   - `isStreaming === false` 时，按 `Ctrl+C`（若输入框非空则先清空输入，输入框为空再按一次或直接优雅退出）；
3. **全局快捷键**：`Tab`（在 `composer` ↔ `sidebar` ↔ `transcript` 间循环切焦点）、`Ctrl+B`（侧边栏开关/窄屏抽屉）、`Ctrl+N`（新对话）、`Ctrl+O`（思考块折叠/展开）、`Ctrl+T`（工具详情折叠/展开）、`PageUp`/`PageDown`（随时滚动对话区，无需切换焦点！）；
4. **当前焦点组件处理**：未命中的按键交由当前焦点组件（`Editor` 文本输入、`Sidebar` `j/k/Enter/p/r/d`、`TranscriptViewport` `j/k/g/G`）。

### 6.2 完整快捷键总表

| 快捷键 | 生效范围 | 行为 |
|---|---|---|
| `Enter` | Composer | 发送消息或执行 Slash 命令 |
| `Shift+Enter` / `Alt+Enter` | Composer | 输入框内换行 |
| `Esc` | 流式生成中 / Overlay | 流式时立即中止生成；有弹窗时关闭弹窗；否则切回 Composer 焦点 |
| `Ctrl+C` | 全局 | 流式时中止生成；空闲时优雅退出并恢复终端 |
| `Tab` | 全局 | 切换焦点（输入框 ↔ 侧边栏 ↔ 对话区） |
| `Ctrl+B` | 全局 | 宽屏切换侧边栏显隐；窄屏打开/关闭会话抽屉 Overlay |
| `Ctrl+N` | 全局 | 开启新草稿对话（懒创建，不发空会话请求） |
| `Ctrl+O` | 全局 | 展开/折叠思考过程（`reasoning`）块 |
| `Ctrl+T` | 全局 | 展开/折叠工具调用详情（`tool`）块 |
| `PageUp` / `PageDown` / `Ctrl+U` / `Ctrl+D` | 全局 | 上下翻页滚动对话历史（不打断输入框焦点） |
| `j` / `k` / `↑` / `↓` | Sidebar / Transcript | 上下移动选中会话 / 逐行滚动消息 |
| `n` / `p` / `r` / `d` | Sidebar | 新建 / 置顶切换 / 重命名 / 删除（弹确认框） |
| `1` ~ `4` | 空会话 WelcomeView | 直接发送对应的 `suggested_prompts[i]` |
| `g` / `G` | Transcript | 跳至会话顶部 / 回到底部并恢复吸底 |

### 6.3 内置 Slash 命令规范（支持 `/` 前缀自动补全）

| 命令 | 参数 | 说明 |
|---|---|---|
| `/new` | `[profile]` | 开启新对话（可选指定 Profile） |
| `/profile` | `[name]` | 无参弹出 `ProfilePickerOverlay`；带参直接切换当前 Profile |
| `/conv` | — | 打开会话切换抽屉（窄屏下尤其便捷） |
| `/rename` | `[title]` | 无参弹出重命名框；带参直接调用 `PATCH /conversations/:id` |
| `/pin` | — | 切换当前会话置顶状态 |
| `/delete` | — | 弹出确认框删除当前会话 |
| `/copy` | `[code]` | 复制最后一条助手回复（或 `code` 复制最后一个代码块）到系统剪贴板 |
| `/user` | `<user_id>` | 切换开发态 `X-User-ID` 并持久化配置、重新拉取会话列表 |
| `/server` | `<url>` | 切换 `MAgent-server` 地址并重连健康检查 |
| `/clear` | — | 仅清空草稿态输入与错误条（同 `/new` 区分，不删除远端历史） |
| `/help` | — | 打开快捷键与命令速查 Overlay |
| `/quit` / `/exit` | — | 优雅退出 TUI |

---

## 7. CLI 参数、配置管理与非交互模式（`ask`）

### 7.1 配置分层与优先级
优先级从高到低：**CLI 参数 > 环境变量 > `~/.config/magent/config.json` > 内置默认值**。

| 配置项 | CLI Flag | 环境变量 | 默认值 |
|---|---|---|---|
| 服务端地址 | `-s, --server <url>` | `MAGENT_SERVER_URL` | `http://127.0.0.1:8080` |
| 开发态用户 ID | `-u, --user <id>` | `MAGENT_USER_ID` | `dev-user-1`（与 Web 默认一致） |
| 鉴权 Token（M2 就绪） | `-t, --token <jwt>` | `MAGENT_TOKEN` | `""`（非空时自动带 `Authorization: Bearer`） |
| 默认 Profile | `-p, --profile <name>` | `MAGENT_PROFILE` | `assistant` |
| 启动直达会话 | `-c, --conv <id>` | — | `""` |
| 思考块默认展开 | `--show-reasoning` | `MAGENT_SHOW_REASONING` | `false` |

所有请求固定附加 `X-Channel: cli`；当 `token` 为空时附加 `X-User-ID: <user>`，当 `token` 非空时附加 `Authorization: Bearer <token>`，平滑过渡到 M2 正式鉴权。

### 7.2 非交互单次 / 管道模式（`magent ask`）
为弥补全屏 TUI 在脚本自动化、管道处理和服务端协议联调中的空白，提供极简 `ask` 子命令（直接复用 `createAgentClient` 的 `streamChat`，不启动 TUI）：

```bash
# 单次提问（直接流式打印到 stdout，可被终端原生选中/重定向）
magent ask "用通俗的例子解释一下 Go 的 context"

# 管道上下文输入
git diff | magent ask "帮我做一下 code review，指出潜在并发问题"

# 在指定历史会话中续聊（打印 conversation_id 到 stderr 便于串行脚本复用）
magent ask -c conv_m5ab1c2d "再给一个带 cancel 的例子"

# 服务端联调利器：打印每一帧原始 SSE 事件（含 run_id / part_id / usage）
magent ask --debug-sse "你好"

# 机器可读 JSON 输出（供 jq / CI 脚本消费）
magent ask --json "总结一下 Go 1.25 特性"
```

行为约定：
- 正文流式写入 `stdout`，元信息（`conversation_id`、思考过程提示、token 用量、错误信息）写入 `stderr`，确保 `magent ask "..." > answer.md` 产物纯净；
- 监听 `SIGINT`：收到 `Ctrl+C` 时立刻 `AbortController.abort()` + 调用 `stopRun(convId, runId)` 后以非零状态码 `130` 退出。

---

## 8. 终端工程红线与测试策略

### 8.1 必须守住的 6 条工程红线
1. **终端状态绝对可恢复**：任何正常退出、信号中断或未捕获异常都必须退出 Alternate Screen、关闭 Bracketed Paste、恢复光标与 cooked mode，绝不破坏用户原 Shell。
2. **CJK / Emoji 宽度零错位**：所有边框拼接、侧栏截断、标题省略统一使用 `pi-tui` 的 `visibleWidth` / `truncateToWidth`（底层 `get-east-asian-width`），严禁使用 `str.length` 算显示列宽。
3. **30fps 合并推帧 + 历史 Cell 缓存**：严禁在每次 SSE `text.delta` 回调中同步全量重排历史 Markdown。
4. **流式恢复与防重复提交**：切换到一个 `is_streaming: true` 的会话（例如在 Web 端正在生成、CLI 端切过去看）时，利用 `GET /messages` 返回的 `streaming_message` 正确渲染进行中快照；本端正在流式生成时禁止重复发送。
5. **无连接/断网降级体验**：启动时若 `MAgent-server` 不可达，不直接白屏崩溃，而是进入 TUI 并在顶栏显示 `○ Disconnected` + 温和错误条，允许用户直接用 `/server <url>` 修改地址或按 `r` 重试连接。
6. **`@muxi/agent-client` 零 DOM 守卫不放松**：新增的 `./vanilla` 子路径继续受 `lib: ["ES2022"]` 约束，不引入 `node:*` 或 `DOM` 类型。

### 8.2 测试策略（Vitest，无网络确定性运行）

| 测试层级 | 覆盖范围 | 实现方式 |
|---|---|---|
| **共享包单测**（`packages/agent-client`） | `createAgentVanillaStore` 全状态流转（懒建会话、流式拼接、中止、恢复） | 复用现有 Vitest + Mock `FetchLike`，验证脱离 React 可直接运行 |
| **布局与组件单测**（`apps/cli`） | `SplitPane` 中英文混排宽度对齐、`TranscriptViewport` 虚拟滚动与吸底逻辑、`HistoryCell` 缓存命中、`SlashCommand` 解析与补全、`ConfigStore` 优先级合并 | 纯函数 + 确定性断言 |
| **TUI 帧快照集成测试**（`apps/cli`） | 完整启动 `TUI` + `VirtualTerminal`（实现 `pi-tui` `Terminal` 接口）+ Scripted Mock `AgentClient`，模拟「首句懒建会话 → 思考流 → 正文流 → `Ctrl+O` 展开思考 → `Esc` 中止 → 切会话」 | 断言虚拟终端输出帧内容、宽度边界与无残留异常 |
| **`ask` 模式单测**（`apps/cli`） | 单次提问、管道输入、`--debug-sse`、`--json`、中断退出码 | Mock `AgentClient` + 捕获流输出 |
| **端到端联调验收** | 对接本地 `MAgent-server`（`:8080`）与 `MAgent-web`（`:3000`） | 验证 Web 创建会话 CLI 立即可见、CLI 中止生成后端 `MAgent` 立刻停流、宽窄屏 resize 流畅无花屏 |

---

## 9. 分阶段实施路线图

| 阶段 | 核心交付 | 验收标准 |
|---|---|---|
| **P1：状态层解耦与基础框架** | 1. `@muxi/agent-client` 新增 `./vanilla` 子路径导出 `createAgentVanillaStore`；<br>2. 搭建 `MAgent-web/apps/cli` 脚手架（`package.json`、`rslib.config.ts`、`config/`、`cli-args.ts`）；<br>3. 完成 `magent ask`（含管道、`--debug-sse`、`--json`、`Ctrl+C` 中止） | `pnpm turbo run typecheck test build` 全绿；`magent ask --debug-sse "你好"` 联调本地 `MAgent-server` 跑通 |
| **P2：全屏 TUI 核心闭环** | 1. `AlternateScreenTerminal` + `FrameScheduler`（30fps）+ `SplitPane`；<br>2. `StatusBar` / `FooterBar` / `Sidebar` / `WelcomePanel`；<br>3. `TranscriptViewport`（虚拟滚动 + `HistoryCell` 缓存 + `ReasoningCell` + `MarkdownCell` + `ToolCell`）；<br>4. `Composer`（`pi-tui` `Editor` + Slash 补全）+ 5 个核心 Overlays + 全部快捷键与内置命令 | 宽屏双栏/窄屏抽屉自适应正常；流式 Markdown & 思考块零闪烁；`Esc`/`Ctrl+C` 精准中止；全套 Vitest 帧测试通过；与 Web 端会话互通 |
| **P3：进阶体验与 Phase 2/3 协议对齐** | 1. `/copy` 剪贴板增强（自动识别最近代码块 + OSC 52 远程 SSH 兼容）；<br>2. 会话侧边栏搜索过滤与游标分页加载更多；<br>3. 对接 `api-spec.md` Phase 2 预留能力（`/regenerate`、运行中 `/steer` 插话、高风险工具 `approval.required` 审批弹窗）；<br>4. **Backlog（协议校验增强）**：评估在 `@muxi/agent-client` 的 REST/SSE 边界引入 `zod`（或 `zod/mini`）运行时 Schema 校验（当前 M1 仅在 `apps/cli` 配置层使用 `zod@^4`，避免在 M1 过早增加 `ccnubox_rn` 客户端包体；待 M2/M3 引入复杂 Tool Schema、多模态与第三方扩展时统一在协议边界补齐） | 随服务端 M2/M3 能力同步开放，零重构 UI 核心框架 |
