/** Minimal in-memory mock of the chrome.* surface used by unit tests. */
export interface MockStore {
  data: Record<string, unknown>;
}

export interface DnrCall {
  method: string;
  arg?: unknown;
}

export function installChromeMock(): MockStore {
  const store: MockStore = { data: {} };
  const listeners: Array<(...args: unknown[]) => void> = [];
  const dnrState = {
    dynamicRules: [] as Array<Record<string, unknown>>,
    enabledRulesets: new Set<string>(["ads_static", "trackers_static"]),
    calls: [] as DnrCall[],
  };
  (store as MockStore & { dnr: typeof dnrState }).dnr = dnrState;

  const chromeMock = {
    storage: {
      local: {
        get: async (keys?: string | string[] | null) => {
          if (keys == null) return { ...store.data };
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of list) {
            if (k in store.data) out[k] = store.data[k];
          }
          return out;
        },
        set: async (items: Record<string, unknown>) => {
          Object.assign(store.data, items);
        },
        remove: async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) delete store.data[k];
        },
        clear: async () => {
          store.data = {};
        },
      },
      onChanged: { addListener: () => undefined },
    },
    runtime: {
      getManifest: () => ({}), // no update_url => unpacked
      sendMessage: async () => undefined,
      onMessage: { addListener: () => undefined },
      onInstalled: { addListener: (fn: () => void) => listeners.push(fn) },
      onStartup: { addListener: (fn: () => void) => listeners.push(fn) },
      openOptionsPage: async () => undefined,
      getURL: (path: string) => `chrome-extension://test/${path}`,
    },
    alarms: {
      create: async () => undefined,
      onAlarm: { addListener: () => undefined },
    },
    tabs: {
      query: async () => [{ url: "https://example.com/page" }],
    },
    declarativeNetRequest: {
      MAX_NUMBER_OF_DYNAMIC_RULES: 30_000,
      MAX_NUMBER_OF_REGEX_RULES: 1_000,
      MAX_NUMBER_OF_ENABLED_STATIC_RULESETS: 50,
      getAvailableStaticRuleCount: async () => 330_000,
      isRegexSupported: async ({ regex }: { regex: string }) => ({ isSupported: !regex.includes("(?=") && !regex.includes("\\1") }),
      getDynamicRules: async () => [...dnrState.dynamicRules],
      updateDynamicRules: async (opts: {
        removeRuleIds?: number[];
        addRules?: Array<Record<string, unknown>>;
      }) => {
        dnrState.calls.push({ method: "updateDynamicRules", arg: opts });
        const remove = new Set(opts.removeRuleIds ?? []);
        dnrState.dynamicRules = dnrState.dynamicRules.filter((r) => !remove.has(r["id"] as number));
        for (const rule of opts.addRules ?? []) dnrState.dynamicRules.push(rule);
      },
      updateEnabledRulesets: async (opts: { enableRulesetIds?: string[]; disableRulesetIds?: string[] }) => {
        dnrState.calls.push({ method: "updateEnabledRulesets", arg: opts });
        for (const id of opts.enableRulesetIds ?? []) dnrState.enabledRulesets.add(id);
        for (const id of opts.disableRulesetIds ?? []) dnrState.enabledRulesets.delete(id);
      },
    },
  };

  (globalThis as unknown as { chrome: unknown }).chrome = chromeMock;
  return store;
}

export function resetChromeMock(): MockStore {
  return installChromeMock();
}
