@AGENTS.md

## Claude Code 快速指引

- 修改协议类型或接口调用前，先阅读 `docs/api-spec.md` 与 `docs/web-design.md`。
- 严禁向 `packages/agent-client` 引入任何浏览器 DOM API 或 React/UI 运行时依赖（必须保持能直接被 Expo / React Native `ccnubox_rn` 安装复用）。
- `apps/web` 组件样式统一使用 Tailwind CSS v4 utility classes，不要手写大段组件 CSS；修改后务必运行 `pnpm turbo run typecheck test build` 验证全绿。
