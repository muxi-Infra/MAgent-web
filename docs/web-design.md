# `MAgent-web` 前端 Turborepo 与 `@muxi/agent-client` 架构设计（Web Design）

> [!NOTE]
> 本文档定义独立前端 GitHub 仓库 **`muxi-Infra/MAgent-web`**（纯 TS **Turborepo + pnpm** Monorepo，本地目录 `/Users/shanyujia/code/Muxi-agent/MAgent-web`）的工程架构：
> 1. **独立 npm 包 `@muxi/agent-client`**（`MAgent-web/packages/agent-client`）：零 DOM 依赖、独立发版，封装协议类型、SSE 解析器、API 客户端、Zustand 5 状态机与 `assistant-ui` 转换器；
> 2. **独立 Web 应用**（`MAgent-web/apps/web`）：**React 19 + TypeScript + Rspack + `@assistant-ui/react`**，直连 `MAgent-server`，通过 `workspace:*` 消费 `@muxi/agent-client`；
> 3. **华师匣子 App 复用**（[ccnubox_rn](file:///Users/shanyujia/code/ccnubox_rn/package.json)，Expo 56 + `@assistant-ui/react-native`）：直接 `pnpm add @muxi/agent-client` 100% 复用全部协议与状态逻辑。
> - 关联文档：[整体架构总览](file:///Users/shanyujia/.gemini/antigravity/brain/e9fb0be5-826a-4fa0-8b61-9565acb490e4/architecture.md) ｜ [统一接口规范（API Spec）](file:///Users/shanyujia/.gemini/antigravity/brain/e9fb0be5-826a-4fa0-8b61-9565acb490e4/api-spec.md) ｜ [Server 服务端设计文档](file:///Users/shanyujia/.gemini/antigravity/brain/e9fb0be5-826a-4fa0-8b61-9565acb490e4/server-design.md)

---

## 1. 总体架构与双端共享策略

Web 端直连独立 Agent 服务（不经过华师匣子 `bff`），Web 与 `ccnubox_rn` 均以标准 npm 依赖方式消费 `@muxi/agent-client`，仅在最上层的 UI 原语渲染层分叉：

```mermaid
flowchart TB
    subgraph Pkg["独立 npm 包：@muxi/agent-client (packages/agent-client，Rslib 构建)"]
        Types["types.ts / errors.ts (对齐 api-spec.md 强类型协议)"]
        SSE["sse.ts (ReadableStream SSE 解析器，支持注入 FetchLike)"]
        API["api.ts (createAgentClient，AbortController + /stop 双保险)"]
        Store["store.ts (createAgentStore，Zustand 5 状态机)"]
        SubPath["./assistant-ui 子路径 (toThreadMessageLike 纯转换器)"]
    end

    subgraph Web["MAgent-web / apps/web (React 19 + Rspack)"]
        WebNet["window.fetch + Web Auth (M1: X-User-ID / 生产: JWT)"]
        WebRT["@assistant-ui/react (useExternalStoreRuntime)"]
        WebUI["DOM UI (Sidebar / ChatThread / MarkdownText / ReasoningBlock)"]
    end

    subgraph Mobile["ccnubox_rn (Expo 56 + React 19.2 + RN 0.85)"]
        RNNet["expo/fetch + 匣子 JWT (走 ccnubox-be/bff 透传)"]
        RNRT["@assistant-ui/react-native (useExternalStoreRuntime)"]
        RNUI["Native UI (FlatList Thread / Native Composer / SafeArea)"]
    end

    WebNet --> API
    RNNet --> API
    API --> SSE
    API --> Store
    Types --> Store
    Store --> SubPath
    SubPath --> WebRT --> WebUI
    SubPath --> RNRT --> RNUI
```

### 为什么选 `Zustand 5 + useExternalStoreRuntime`（而非 `useLocalRuntime`）？
1. **唯一真相源在服务端**：会话树与持久化由 Go 后端 `MAgent` 维护，前端不应每次把全量历史 `messages[]` 发给后端。
2. **无缝对齐 `ccnubox_rn`**：[ccnubox_rn/package.json](file:///Users/shanyujia/code/ccnubox_rn/package.json#L86) 已内置 `zustand ^5` 和 `react 19.2.3`，`@muxi/agent-client` 将 `zustand` 声明为 `peerDependencies`，保证双端不打包重复实例。
3. **精细控制流式体验**：由 Zustand 直接消费 `run.started`、`reasoning.delta`、`text.delta`、`conversation.updated`、`run.completed`，轻松实现首句懒建会话、侧边栏标题实时刷新、流中刷新恢复与 `run_id` 精确停止。

---

## 2. `MAgent-web` Turborepo 目录与依赖规划

`MAgent-web` 是纯粹的 TypeScript Turborepo Monorepo（零 Go 混杂），采用经典 `apps/` + `packages/` 分层：

```text
MAgent-web/                           # 独立纯 TS GitHub 仓库（muxi-Infra/MAgent-web）
├── turbo.json                        # Turborepo 任务拓扑与缓存（build / dev / typecheck / test）
├── pnpm-workspace.yaml               # workspaces: ["apps/*", "packages/*"]
├── package.json                      # 根脚本（turbo run build / test / typecheck）
├── packages/
│   └── agent-client/                 # 【独立 npm 包：@muxi/agent-client】
│       ├── package.json              # exports、peerDependencies、files、publishConfig
│       ├── tsconfig.json             # lib: ["ES2022"]（编译期强制禁止 DOM API！）
│       ├── rslib.config.ts           # Rslib (基于 Rspack) 输出 ESM + CJS + .d.ts
│       └── src/
│           ├── index.ts              # 主入口：导出 types / errors / sse / api / store
│           ├── types.ts              # Conversation, Message, Part, SSEEvent
│           ├── errors.ts             # AgentApiError 结构化错误类
│           ├── sse.ts                # 通用 SSE 流式解析器（零 DOM 依赖）
│           ├── api.ts                # createAgentClient（依赖注入 FetchLike / getHeaders）
│           ├── store.ts              # createAgentStore（Zustand 5 工厂函数）
│           └── assistant-ui/
│               └── index.ts          # 子路径导出 @muxi/agent-client/assistant-ui
└── apps/
    └── web/                          # 【独立 Web 应用：React 19 + Rspack】
        ├── package.json              # "@muxi/agent-client": "workspace:*"
        ├── tsconfig.json
        ├── rspack.config.ts          # Rspack 构建、SWC、React Refresh、CSS 与 /api 代理
        ├── index.html
        └── src/
            ├── main.tsx              # React 19 createRoot 挂载
            ├── App.tsx               # 顶层布局（响应式侧边栏 + 对话主区）
            ├── styles/
            │   └── globals.css       # 主题变量、排版、Markdown 与代码块样式
            ├── runtime/
            │   ├── agentStore.ts     # 实例化 @muxi/agent-client (注入 Web fetch + headers)
            │   └── useWebAgentRuntime.ts # 桥接 Store -> @assistant-ui/react useExternalStoreRuntime
            └── components/
                ├── Sidebar.tsx       # 左侧会话列表（新对话、置顶、重命名、删除、加载更多）
                ├── ChatHeader.tsx    # 顶部栏（移动端抽屉按钮、当前会话标题、模型标识）
                ├── ChatThread.tsx    # @assistant-ui/react ThreadPrimitive + ComposerPrimitive
                ├── MessageItem.tsx   # 用户气泡 & 助手回复（复制、状态/错误提示）
                ├── ReasoningBlock.tsx# 思考过程折叠卡片（流式思考中自动展开）
                ├── MarkdownText.tsx  # @assistant-ui/react-markdown（GFM 表格 + 代码复制）
                └── WelcomeView.tsx   # 空会话欢迎页 + 快捷推荐提问
```

### Web 端核心依赖清单（`apps/web/package.json`）

| 分类 | 包名 | 用途 |
|---|---|---|
| **共享客户端** | `@muxi/agent-client` (`workspace:*`) | 协议类型、SSE 解析、API 客户端、Zustand Store 与转换器 |
| **框架与状态** | `react@^19`, `react-dom@^19`, `zustand@^5` | 与 `ccnubox_rn` 版本完全对齐 |
| **Chat UI 组件** | `@assistant-ui/react`, `@assistant-ui/react-markdown`, `remark-gfm` | 对话流原语、自动滚底、流式 Markdown 渲染 |
| **图标与样式** | `lucide-react`, `tailwindcss`（或轻量 CSS 变量） | 现代清爽的界面图标与样式系统 |
| **Rspack 工具链** | `@rspack/core`, `@rspack/cli`, `@rspack/plugin-react-refresh`, `react-refresh`, `typescript` | 极速编译、HMR 热更新、内置 SWC 与 CSS 处理 |

---

## 3. Rspack 构建与本地联调配置（`apps/web/rspack.config.ts`）

1. **SWC 编译 TypeScript + React 19**：使用 Rspack 内置 `builtin:swc-loader`（零 Babel 依赖），开发态自动启用 `@rspack/plugin-react-refresh`。
2. **原生 CSS 管道**：开启 `experiments: { css: true }`，结合 LightningCSS 压缩，构建产物极小。
3. **本地开发代理（SSE 零缓冲关键配置）**：
   ```ts
   devServer: {
     port: 3000,
     historyApiFallback: true,
     compress: false, // 关键：禁用 devServer Gzip，避免本地联调 SSE 被缓冲攒包
     proxy: [
       {
         context: ["/api"],
         target: "http://127.0.0.1:8080",
         changeOrigin: true,
       },
     ],
   }
   ```
4. **环境变量注入**：通过 `rspack.DefinePlugin` 支持可选 `PUBLIC_API_BASE`（默认空字符串走同源 `/api`，独立部署时可指向 Agent 服务域名）。

---

## 4. 独立 npm 包 `@muxi/agent-client` 详细设计

### 4.1 包契约与编译期零 DOM 守卫

> [!IMPORTANT]
> **编译期硬约束（不止靠人工约定）**：在 `packages/agent-client/tsconfig.json` 中显式声明 `"lib": ["ES2022"]`（**不引入 `"DOM"`**），只要任何代码误用了 `window` / `document` / `localStorage`，`tsc` 与构建阶段立刻报错阻断！

#### `packages/agent-client/package.json` 规范
```json
{
  "name": "@muxi/agent-client",
  "version": "0.1.0",
  "type": "module",
  "sideEffects": false,
  "files": ["dist", "README.md"],
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "require": "./dist/index.cjs"
    },
    "./assistant-ui": {
      "types": "./dist/assistant-ui/index.d.ts",
      "import": "./dist/assistant-ui/index.js",
      "require": "./dist/assistant-ui/index.cjs"
    }
  },
  "scripts": {
    "build": "rslib build",
    "dev": "rslib build --watch",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "peerDependencies": {
    "zustand": ">=5.0.0"
  },
  "devDependencies": {
    "@rslib/core": "^0.16.0",
    "typescript": "^5.8.0",
    "vitest": "^3.0.0",
    "zustand": "^5.0.0"
  }
}
```
- **构建工具选型（Rslib）**：Rspack 官方出品的 TypeScript 库构建工具，与 `web/` 的 Rspack 同源，零配置生成双格式产物（ESM `.js` + CJS `.cjs`）和 `.d.ts` 类型声明；
- **子路径隔离**：主入口 `@muxi/agent-client` 不绑定任何 UI 框架；`@muxi/agent-client/assistant-ui` 提供结构兼容 `assistant-ui` 的纯数据转换函数（不引入 `@assistant-ui/react` 或 `@assistant-ui/react-native` 运行时依赖，Web 和 RN 均可安全 import）；
- **发包与本地联动**：
  - 本仓库 `apps/web` 直接通过 `"@muxi/agent-client": "workspace:*"` 实时联动；
  - `ccnubox_rn` 开发期可通过 `"@muxi/agent-client": "file:../Muxi-agent/MAgent-web/packages/agent-client"` 或 `pnpm link` 联调，发布后直接从 npm / GitHub Packages 安装指定语义化版本。

### 4.2 跨平台最小网络抽象（`FetchLike`）与 SSE 解析器（`src/sse.ts`）
为避免浏览器 `DOM` `Fetch` 类型与 Expo 56 `expo/fetch` 类型声明细微差异导致 TS 报错，包内定义极简跨平台 `FetchLike` 接口：

```ts
export interface ReadableStreamLike {
  getReader(): {
    read(): Promise<{ done: boolean; value?: Uint8Array }>;
    releaseLock(): void;
  };
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStreamLike | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  }
) => Promise<FetchResponseLike>;
```

`src/sse.ts` 基于 `ReadableStreamLike` 实现标准 SSE 解析：
- 使用 `TextDecoder("utf-8")`（`{ stream: true }`）避免中文多字节字符被分包截断乱码；
- 兼容 `\n\n` 与 `\r\n\r\n` 帧分隔，自动跳过 `: ping` 心跳注释帧；
- 遇到 `data: [DONE]` 正常结束流，并释放 `reader.releaseLock()`；
- 异常 JSON 帧触发结构化回调而不导致整个解析循环未捕获崩溃。

### 4.3 API 客户端工厂（`src/api.ts`）
```ts
export interface AgentClientConfig {
  baseUrl: string;                                  // Web: "" 或服务域名；RN: BFF URL
  fetchImpl?: FetchLike;                            // 默认取 globalThis.fetch；RN 传入 expo/fetch
  getHeaders: () => Promise<Record<string, string>> | Record<string, string>;
}
```
封装全部接口（严格对齐 [api-spec.md](file:///Users/shanyujia/.gemini/antigravity/brain/e9fb0be5-826a-4fa0-8b61-9565acb490e4/api-spec.md)）：
- `getProfiles()`
- `listConversations(cursor?, limit?)`
- `createConversation(profile?, title?)`
- `getConversation(id)`
- `updateConversation(id, patch)`
- `deleteConversation(id)`
- `listMessages(conversationId, before?, limit?)`
- `streamChat(req, { signal, onEvent })`
- `stopRun(conversationId, runId?)`

### 4.4 Zustand 5 状态机工厂（`src/store.ts`）

通过 `createAgentStore(client)` 工厂创建独立 Store 实例（不在模块顶层硬编码单例，方便测试与多实例隔离）：

#### 核心 State 结构
```ts
export interface AgentState {
  profiles: Profile[];
  selectedProfile: string;

  conversations: Conversation[];
  conversationsCursor: string;
  hasMoreConversations: boolean;
  loadingConversations: boolean;

  // null 代表处于“新对话”草稿态，尚未在后端建会话
  activeConversationId: string | null;

  // 按会话 ID 缓存消息列表（草稿态发首句前暂存 "__draft__" 键）
  messagesByConv: Record<string, Message[]>;
  loadingMessages: boolean;

  // 当前在途流式运行状态
  isStreaming: boolean;
  activeRunId: string | null;
  abortController: AbortController | null;
  lastError: string | null;
}
```

#### 关键状态流转
1. **点击“新对话” (`startNewConversation`)**：
   - 不调后端创建空会话；仅设置 `activeConversationId = null`、`lastError = null`，界面立即展示 `WelcomeView`。
2. **发送消息 (`sendMessage(text)`)**：
   - 乐观插入一条临时 `user` 消息与一条空的 `assistant` 占位消息（`status: "streaming"`, `parts: []`）；
   - 建立 `AbortController`，调用 `api.streamChat(...)`；
   - **收到 `run.started`**：
     - 若 `is_new_conversation === true`：把暂存在 `"__draft__"` 的消息迁移到真实 `conversation_id` 下，将新 `Conversation` 插入侧边栏顶部，并更新 `activeConversationId`（Web 端同步更新 URL `/c/:id`）；
     - 记录 `activeRunId = ev.run_id`。
   - **收到 `reasoning.start` / `reasoning.delta` / `text.start` / `text.delta`**：
     - 在当前末尾 `assistant` 消息的 `parts` 数组中，按 `part_id` 查找或创建对应块并原地追加 `delta`（保持引用不可变更新以触发 React 19 精准重渲染）。
   - **收到 `conversation.updated`**：
     - 原地更新侧边栏中该会话的 `title` 与 `updated_at`，无需刷新列表。
   - **收到 `run.completed` / `run.error`**：
     - 将末尾 `assistant` 消息状态置为 `completed` / `aborted` / `error`，记录 `usage`，清空 `isStreaming` 与 `activeRunId`。
3. **点击“停止” (`stopGeneration`)**：
   - 立即执行 `abortController?.abort()`（前端瞬时停字）；
   - 同时异步调用 `api.stopRun(activeConversationId, activeRunId)`，确保后端 `MAgent` 立刻中断上游 LLM 节省 Token。
4. **切换会话 / 刷新页面 (`selectConversation(id)`)**：
   - 切换 `activeConversationId`，调用 `api.listMessages(id)` 拉取历史；
   - 若后端返回 `is_streaming: true` 且 `streaming_message != null`，将 `streaming_message` 追加至末尾展示。

---

## 5. `assistant-ui` 运行时桥接与 UI 设计

### 5.1 桥接代码模式（`apps/web/src/runtime/useWebAgentRuntime.ts`）
直接从 `@muxi/agent-client/assistant-ui` 引入转换器，Web 与 RN 桥接代码几乎完全一致：

```ts
import { useExternalStoreRuntime } from "@assistant-ui/react";
import { toThreadMessageLike } from "@muxi/agent-client/assistant-ui";
import { selectActiveMessages } from "@muxi/agent-client";
import { useWebAgentStore } from "./agentStore";

export function useWebAgentRuntime() {
  const messages = useWebAgentStore(selectActiveMessages);
  const isRunning = useWebAgentStore((s) => s.isStreaming);
  const sendMessage = useWebAgentStore((s) => s.sendMessage);
  const stopGeneration = useWebAgentStore((s) => s.stopGeneration);

  return useExternalStoreRuntime({
    messages,
    isRunning,
    convertMessage: toThreadMessageLike,
    onNew: async (appendMessage) => {
      const text = appendMessage.content
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("\n")
        .trim();
      if (text) await sendMessage(text);
    },
    onCancel: async () => {
      await stopGeneration();
    },
  });
}
```

### 5.2 界面与交互设计规范
- **整体布局**：经典现代 Chat App 两栏布局——左侧可折叠会话侧边栏（桌面端 `260px` 固定，移动端 `< 768px` 自动切为滑出抽屉），右侧主对话区（顶部极简 Header + 居中可读宽度 `max-w-3xl` 消息流 + 底部悬浮圆角输入框）。
- **核心交互细节**：
  - **自动吸底滚动**：使用 `ThreadPrimitive.Viewport` + `ThreadPrimitive.ScrollToBottom`，用户上滑看历史时不强制拉回，点击悬浮回底按钮一键回到最新；
  - **思考块（`ReasoningBlock`）**：浅灰柔和边框卡片，生成中显示呼吸脉冲图标并自动展开，思考结束后可折叠查看；
  - **输入区（`ComposerPrimitive`）**：支持 `Enter` 发送、`Shift+Enter` 换行、自适应高度增长；生成中“发送”按钮平滑切换为红色“停止”方块按钮（`ComposerPrimitive.Cancel`）；
  - **异常与断网提示**：握手失败或 `run.error` 在消息下方显示温和的错误提示条与重试引导。

---

## 6. `ccnubox_rn` 原生 App 接入复用指南（Phase 2）

基于对 [ccnubox_rn/package.json](file:///Users/shanyujia/code/ccnubox_rn/package.json)（Expo 56 / React 19.2.3 / RN 0.85.3 / Expo Router / Zustand 5 / pnpm 11）的现状核对，接入步骤极简：

1. **安装依赖**（切勿安装 `@assistant-ui/react`）：
   ```bash
   pnpm add @assistant-ui/react-native @muxi/agent-client
   ```
   *(本地联调阶段可用 `"@muxi/agent-client": "file:../Muxi-agent/MAgent-web/packages/agent-client"`，正式发版走私有 npm / GitHub Packages。)*
2. **初始化 `@muxi/agent-client`（注入 `expo/fetch` 与匣子 JWT）**：
   ```ts
   import { fetch as expoFetch } from "expo/fetch";
   import { createAgentClient, createAgentStore } from "@muxi/agent-client";

   const client = createAgentClient({
     baseUrl: `${CCNUBOX_BFF_BASE}/api/v1/agent`,
     fetchImpl: expoFetch,
     getHeaders: async () => ({
       Authorization: `Bearer ${getAuthToken()}`,
       "X-Channel": "ccnubox",
     }),
   });

   export const useAppAgentStore = createAgentStore(client);
   ```
3. **原生 UI 组装**：
   - 使用 `@assistant-ui/react-native` 的 `AssistantRuntimeProvider` + `useExternalStoreRuntime` + `@muxi/agent-client/assistant-ui` 的 `toThreadMessageLike`；
   - 组合原生 `ThreadPrimitive`（底层 `FlatList`）、`MessagePrimitive`、`ComposerPrimitive`，并套用项目已有的 `react-native-safe-area-context` 与键盘避让组件。

---

## 7. M1 联调与验收清单

- [ ] 在 `MAgent-web` 根目录执行 `pnpm turbo run typecheck test build` 全绿（含 `@muxi/agent-client` 零 DOM 编译守卫、`vitest` 单测与 `rslib build` 产物校验）；
- [ ] `pnpm --filter web dev` 启动 Rspack 开发服务器（端口 `3000`），代理 `/api` 至本地 `MAgent-server`（端口 `8080`）无 CORS 与 SSE 缓冲问题；
- [ ] 点“新对话”不发创建请求；发出第一句话后自动创建会话，侧边栏实时出现会话并自动更新标题；
- [ ] 流式回复逐字流畅渲染 Markdown（含代码块、列表、加粗）；若上游模型返回思考内容，`ReasoningBlock` 正常展开与折叠；
- [ ] 多轮上下文记忆正常；刷新浏览器后通过 `GET /conversations/:id/messages` 完整还原历史记录；
- [ ] 点击侧边栏切换、重命名、删除会话正常；
- [ ] 生成中途点击“停止”按钮，前端立即停字且后端 `MAgent` 成功中止。
