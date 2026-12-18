import { useStore, type StoreApi, type UseBoundStore } from "zustand";
import type { AgentClient } from "./api";
import {
  createAgentVanillaStore,
  type AgentStore,
} from "./vanilla/store";

export {
  DRAFT_CONVERSATION_KEY,
  createAgentVanillaStore,
  selectActiveMessages,
  type AgentActions,
  type AgentState,
  type AgentStore,
  type AgentVanillaStore,
} from "./vanilla/store";

export type AgentStoreHook = UseBoundStore<StoreApi<AgentStore>>;

export function createAgentStore(client: AgentClient): AgentStoreHook {
  const api = createAgentVanillaStore(client);
  const useBoundStore = ((selector?: (state: AgentStore) => unknown) =>
    useStore(api, selector as never)) as AgentStoreHook;
  Object.assign(useBoundStore, api);
  return useBoundStore;
}
