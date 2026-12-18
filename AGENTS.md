# MAgent-web 开发与架构约束

本文件面向所有人类开发者与 AI 编程助手，用于守住 `MAgent-web`（Turborepo + pnpm Monorepo）与独立 npm 包 `@muxi/agent-client` 的核心架构边界与工程规范。

## 1. 仓库定位与目录结构

`MAgent-web` 是纯 TypeScript 前端 Monorepo（零 Go 混杂），采用经典 `apps/` + `packages/` 分层：

```text
turbo.json                        # Turborepo 任务编排与缓存（typecheck / test / build / dev）
pnpm-workspace.yaml               # ["apps/*", "packages/*"]
docs/                             # architecture.md / api-spec.md / web-design.md
packages/
└── agent-client/                 # 【独立 npm 包：@muxi/agent-client】Rslib 构建，供 Web 与 ccnubox_rn 共用
    └── src/
        ├── platform.ts           # 跨平台最小网络抽象（FetchLike / ReadableStreamLike）
        ├── types.ts              # 对齐 docs/api-spec.md 的协议模型
        ├── errors.ts             # AgentApiError
        ├── sse.ts                # 通用 ReadableStream SSE 解析器
        ├── api.ts                # createAgentClient（依赖注入 fetchImpl / getHeaders）
        ├── store.ts              # createAgentStore（Zustand 5 状态机）
        └── assistant-ui/         # 子路径 @muxi/agent-client/assistant-ui（纯转换器）
apps/
└── web/                          # 【独立 Web 应用】React 19 + Rspack + Tailwind CSS v4 + @assistant-ui/react
```

## 2. 核心架构红线（严禁破坏）

1. **`packages/agent-client` 严格零 DOM 依赖（编译期硬守卫）**
   - `packages/agent-client/tsconfig.json` 必须保持 `"lib": ["ES2022"]` 且 `"types": []`（**严禁加入 `"DOM"`**）。
   - 包内禁止任何 `window`、`document`、`localStorage`、`navigator` 或浏览器专属 API；网络请求必须通过 `FetchLike` 依赖注入，保证 Web（`window.fetch`）与华师匣子 App `ccnubox_rn`（Expo 56 `expo/fetch`）均可零改动复用。
2. **`packages/agent-client` 零 UI 框架耦合**
   - 严禁在 `packages/agent-client/package.json` 的 `dependencies` 中引入 `react`、`react-dom`、`react-native`、`@assistant-ui/react` 或 `@assistant-ui/react-native`。
   - `zustand` 必须保持在 `peerDependencies`（`>=5.0.0`），避免 Web 与 `ccnubox_rn` 打包进多份 Zustand 实例。
   - 保持双入口导出（`.` 与 `./assistant-ui`），产物由 Rslib 生成 ESM + CJS + `.d.ts`。
3. **`apps/web` 样式规范（Tailwind CSS v4）**
   - 所有组件样式一律使用 **Tailwind CSS v4 utility classes**（配合 `@tailwindcss/typography` `prose` 渲染 Markdown），禁止在 `src/styles/globals.css` 堆砌大段手写组件 CSS（`globals.css` 仅保留 `@import "tailwindcss";`、`@theme` 设计 Token、极简 `@layer base` 与必要的 scoped 代码块规则）。
   - `apps/web/rspack.config.ts` 的 `devServer` 必须保持 `compress: false`，禁止 devServer Gzip 压缩缓冲本地联调的 SSE 流。
4. **独立直连与服务端真相源**
   - `apps/web` 直连 `MAgent-server`（本地通过 `/api` 代理到 `127.0.0.1:8080`），**不经过华师匣子 `ccnubox-be/bff`**。
   - 会话树与历史唯一真相源在服务端，坚持 **`Zustand 5 + useExternalStoreRuntime`** 桥接 `@assistant-ui/react`，不要改成前端传全量历史 `messages[]` 给后端。
   - 任何协议模型、SSE 事件或接口路径变更，必须先对齐 `docs/api-spec.md` 与 `MAgent-server/contracts/api-spec.md`。

## 3. 常用命令与提交前验证基线

所有修改在提交前必须通过 Turborepo 全量检查：

```bash
pnpm turbo run typecheck test build
```

单独调试命令：

```bash
pnpm --filter @muxi/agent-client test       # 运行 SSE 与 Zustand Store Vitest 单测
pnpm --filter @muxi/agent-client typecheck  # 校验零 DOM ES2022 类型边界
pnpm --filter @muxi/agent-client build      # Rslib 构建 ESM + CJS + .d.ts
pnpm --filter web dev                       # 启动 Rspack 本地开发服务器 (http://localhost:3000)
```
