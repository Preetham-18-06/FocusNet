/**
 * FocusNet - storage.js
 * ---------------------
 * Manages persistent extension state in chrome.storage.local.
 *
 * Why this exists:
 * Chrome Manifest V3 service workers can go to sleep (suspend) after ~30 seconds
 * of inactivity. Any data stored only in normal JavaScript variables is lost when
 * the service worker restarts. Storing state in chrome.storage.local ensures our
 * study session, active browsing-time totals, rules, and sync queue survive
 * both service worker restarts and browser restarts.
 */

export const STORAGE_KEYS = {
  SETTINGS: "focusnet_settings",
  SESSION: "focusnet_session",
  ACTIVE_TRACKING: "focusnet_active_tracking",
  BROWSER_STATE: "focusnet_browser_state",
  USAGE: "focusnet_usage",
  RULES: "focusnet_rules",
  SYNC: "focusnet_sync"
};

/**
 * Returns today's date string in local time (YYYY-MM-DD) so daily totals
 * reset cleanly at midnight without mixing yesterday's data into today's.
 */
export function getLocalDateKey(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function createDefaultSettings() {
  return {
    trackingPaused: false,
    idleThresholdSeconds: 60,
    demoMode: true,
    apiBaseUrl: "https://localhost:8000",
    authToken: "",
    syncIntervalMinutes: 1
  };
}

export function createDefaultSession() {
  return {
    id: null,
    name: "No Active Study Session",
    durationSeconds: 25 * 60,
    breakDurationSeconds: 5 * 60,
    status: "idle", // "idle" | "active" | "paused" | "break" | "completed"
    startedAt: null,
    endsAt: null,
    pausedAt: null,
    remainingMsWhenPaused: 0,
    breakStartedAt: null,
    breakEndsAt: null,
    source: "demo", // "demo" | "backend"
    completedAt: null
  };
}

export function createDefaultActiveTracking() {
  return {
    isTracking: false,
    statusLabel: "Idle", // "Tracking" | "Paused" | "Idle" | "Window Unfocused" | "On Break" | "Session Completed" | "Ineligible Tab"
    reason: "No active study session",
    tabId: null,
    windowId: null,
    domain: null,
    title: null,
    intervalStartedAt: null,
    lastCheckpointAt: null
  };
}

export function createDefaultBrowserState() {
  return {
    windowFocused: false,
    focusedWindowId: null,
    idleState: "active", // "active" | "idle" | "locked"
    activeTab: null // { tabId, windowId, domain, title, eligible, reason }
  };
}

export function createDefaultUsage(now = Date.now()) {
  return {
    dateKey: getLocalDateKey(now),
    totalEligibleMs: 0,
    currentSessionEligibleMs: 0,
    byDomain: {}, // { [domain]: { totalMs, lastVisitedAt, lastTitle } }
    intervals: [] // [{ id, sessionId, domain, startedAt, endedAt, durationMs, synced }]
  };
}

export function createDefaultRules() {
  return {
    allowlist: ["google.com", "stackoverflow.com", "developer.chrome.com"],
    blocklist: ["instagram.com", "facebook.com", "distracting.example"],
    urlRules: [
      {
        id: "default-yt-shorts",
        pattern: "youtube.com/shorts/",
        action: "block",
        scope: "global",
        enabled: true
      }
    ],
    sessionOverrides: {
      allow: [],
      block: []
    },
    activeRuleCount: 0,
    blockingEnabled: false,
    blockedAttempts: 0,
    lastBlocked: null
  };
}

export function createDefaultSync() {
  return {
    connectionStatus: "demo", // "demo" | "connected" | "disconnected" | "error"
    pendingQueue: [],
    processedIdempotencyKeys: [],
    lastSyncAt: null,
    lastError: null
  };
}

/**
 * Simple in-memory promise queue so multiple async events arriving at the
 * same millisecond (e.g., tab switch + window focus change) execute one after
 * another instead of overwriting each other's storage updates.
 */
let storageQueue = Promise.resolve();

export function runSerialized(task) {
  const next = storageQueue.then(() => task());
  // Keep the chain alive even if one task throws an error.
  storageQueue = next.catch(() => {});
  return next;
}

/**
 * Reads one key from chrome.storage.local and merges it with defaults
 * so missing or corrupted fields never crash the extension.
 */
export async function getStateSlice(key, defaultFactory) {
  const defaults = defaultFactory();
  try {
    const result = await chrome.storage.local.get(key);
    const stored = result?.[key];
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return defaults;
    }
    return { ...defaults, ...stored };
  } catch (error) {
    console.error(`[FocusNet storage] Failed to read ${key}:`, error);
    return defaults;
  }
}

export async function setStateSlice(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
    return value;
  } catch (error) {
    console.error(`[FocusNet storage] Failed to write ${key}:`, error);
    throw error;
  }
}

export async function getAllState() {
  const [settings, session, activeTracking, browserState, usage, rules, sync] =
    await Promise.all([
      getStateSlice(STORAGE_KEYS.SETTINGS, createDefaultSettings),
      getStateSlice(STORAGE_KEYS.SESSION, createDefaultSession),
      getStateSlice(STORAGE_KEYS.ACTIVE_TRACKING, createDefaultActiveTracking),
      getStateSlice(STORAGE_KEYS.BROWSER_STATE, createDefaultBrowserState),
      getStateSlice(STORAGE_KEYS.USAGE, createDefaultUsage),
      getStateSlice(STORAGE_KEYS.RULES, createDefaultRules),
      getStateSlice(STORAGE_KEYS.SYNC, createDefaultSync)
    ]);

  return { settings, session, activeTracking, browserState, usage, rules, sync };
}

/**
 * Initializes any missing storage keys on install or startup without
 * overwriting existing user data.
 */
export async function ensureStorageInitialized() {
  return runSerialized(async () => {
    const existing = await chrome.storage.local.get(Object.values(STORAGE_KEYS));
    const toWrite = {};

    const defaultsMap = {
      [STORAGE_KEYS.SETTINGS]: createDefaultSettings,
      [STORAGE_KEYS.SESSION]: createDefaultSession,
      [STORAGE_KEYS.ACTIVE_TRACKING]: createDefaultActiveTracking,
      [STORAGE_KEYS.BROWSER_STATE]: createDefaultBrowserState,
      [STORAGE_KEYS.USAGE]: createDefaultUsage,
      [STORAGE_KEYS.RULES]: createDefaultRules,
      [STORAGE_KEYS.SYNC]: createDefaultSync
    };

    for (const [key, factory] of Object.entries(defaultsMap)) {
      if (!existing[key] || typeof existing[key] !== "object") {
        toWrite[key] = factory();
      }
    }

    if (Object.keys(toWrite).length > 0) {
      await chrome.storage.local.set(toWrite);
    }
  });
}

/**
 * Ensures daily usage counters roll over cleanly when a new calendar day starts.
 */
export async function ensureTodayUsage(usage, now = Date.now()) {
  const todayKey = getLocalDateKey(now);
  if (usage.dateKey === todayKey) {
    return usage;
  }
  return {
    ...createDefaultUsage(now),
    // Keep current session time if a session crossed midnight, or reset daily total.
    currentSessionEligibleMs: usage.currentSessionEligibleMs || 0
  };
}

/**
 * Privacy control (Module 9): clears locally stored browsing usage data
 * while preserving the user's rule lists and backend/demo settings.
 */
export async function clearUsageData() {
  return runSerialized(async () => {
    const freshUsage = createDefaultUsage(Date.now());
    const activeTracking = await getStateSlice(
      STORAGE_KEYS.ACTIVE_TRACKING,
      createDefaultActiveTracking
    );

    // If an interval is currently running, restart its start timestamp from now
    // so cleared historical data does not get re-added when the interval closes.
    const updatedTracking = activeTracking.isTracking
      ? {
          ...activeTracking,
          intervalStartedAt: Date.now(),
          lastCheckpointAt: Date.now()
        }
      : activeTracking;

    await chrome.storage.local.set({
      [STORAGE_KEYS.USAGE]: freshUsage,
      [STORAGE_KEYS.ACTIVE_TRACKING]: updatedTracking
    });

    return { usage: freshUsage, activeTracking: updatedTracking };
  });
}
