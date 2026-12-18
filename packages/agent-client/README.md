# @muxi/agent-client

Cross-platform TypeScript SDK, streaming SSE parser, Zustand 5 state store, and `assistant-ui` message converter for `MAgent-server`.

- Zero DOM dependencies (`lib: ["ES2022"]`) — safe for Web, Node.js, and React Native / Expo (`expo/fetch`).
- Dual ESM + CJS + `.d.ts` build via Rslib.
- Subpath `@muxi/agent-client/assistant-ui` exports `toThreadMessageLike` with zero runtime dependency on `@assistant-ui/react` or `@assistant-ui/react-native`.
