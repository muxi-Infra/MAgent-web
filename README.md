# MAgent-web

Pure TypeScript Turborepo + pnpm monorepo containing:

- `packages/agent-client` (`@muxi/agent-client`): zero-DOM (`lib: ["ES2022"]`) API client, streaming SSE parser, Zustand 5 state machine (including zero-React `@muxi/agent-client/vanilla`), and `@muxi/agent-client/assistant-ui` pure message converter built with Rslib (ESM + CJS + `.d.ts`).
- `apps/web` (`web`): React 19 + Rspack + `@assistant-ui/react` chat application consuming `@muxi/agent-client` via `workspace:*`.
- `apps/cli` (`@muxi/agent-cli`, bin: `magent`): full-screen terminal TUI (`@mariozechner/pi-tui`, zero React) + `magent ask` pipe/debug mode consuming `@muxi/agent-client/vanilla` via `workspace:*`.

## Commands

```bash
# Install dependencies
pnpm install

# Run full workspace typecheck, unit tests, and production builds
pnpm turbo run typecheck test build

# Start Web dev server (port 3000, proxying /api -> http://127.0.0.1:8080)
pnpm --filter web dev

# Start full-screen terminal TUI (connects to http://127.0.0.1:8080 by default)
pnpm --filter @muxi/agent-cli dev

# One-shot / pipe / SSE debug mode
pnpm --filter @muxi/agent-cli start -- ask --debug-sse "你好"
```
