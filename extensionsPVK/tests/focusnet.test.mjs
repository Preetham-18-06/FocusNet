import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const PROJECT_DIR = "C:\\Users\\Admin\\Documents\\FocusNet";

/**
 * Creates a clean in-memory Chrome MV3 API mock for automated unit testing.
 * Note: Automated unit tests verify JavaScript logic against mocked Chrome APIs;
 * real browser integration still requires manual Chrome testing per the checklist.
 */
function createChromeMock() {
  const store = {};
  let dynamicRules = [];
  const alarms = new Map();
  let focusedWindow = {
    id: 1,
    focused: true,
    tabs: [
      {
        id: 101,
        windowId: 1,
        active: true,
        url: "https://developer.chrome.com/docs/extensions",
        title: "Chrome Extensions Docs"
      }
    ]
  };
  let idleState = "active";

  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          if (typeof keys === "string") {
            return { [keys]: store[keys] };
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) {
              if (k in store) out[k] = store[k];
            }
            return out;
          }
          return { ...store };
        },
        async set(obj) {
          Object.assign(store, structuredClone(obj));
        }
      }
    },
    declarativeNetRequest: {
      async getDynamicRules() {
        return structuredClone(dynamicRules);
      },
      async updateDynamicRules({ removeRuleIds = [], addRules = [] }) {
        const removeSet = new Set(removeRuleIds);
        dynamicRules = dynamicRules.filter((r) => !removeSet.has(r.id));
        dynamicRules.push(...structuredClone(addRules));
      }
    },
    windows: {
      WINDOW_ID_NONE: -1,
      async getLastFocused() {
        return structuredClone(focusedWindow);
      },
      async get(windowId) {
        if (focusedWindow && focusedWindow.id === windowId) {
          return structuredClone(focusedWindow);
        }
        return { id: windowId, focused: false, tabs: [] };
      }
    },
    idle: {
      setDetectionInterval() {},
      async queryState() {
        return idleState;
      }
    },
    alarms: {
      async create(name, info) {
        alarms.set(name, info);
      },
      async get(name) {
        return alarms.get(name) || null;
      },
      async clear(name) {
        alarms.delete(name);
      }
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener() {} }
    },
    tabs: {
      onActivated: { addListener() {} },
      onUpdated: { addListener() {} },
      onRemoved: { addListener() {} }
    }
  };

  return {
    store,
    getDynamicRules: () => dynamicRules,
    getAlarms: () => alarms,
    setFocusedWindow: (win) => {
      focusedWindow = win;
    },
    setIdleState: (state) => {
      idleState = state;
    }
  };
}

const mockEnv = createChromeMock();

const storage = await import("../storage.js");
const tracker = await import("../tracker.js");
const rules = await import("../rules.js");
const session = await import("../session.js");
const api = await import("../api.js");

test("Manifest V3 and required project files exist and are valid", () => {
  const manifestPath = path.join(PROJECT_DIR, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.type, "module");
  assert.ok(manifest.permissions.includes("tabs"));
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("idle"));
  assert.ok(manifest.permissions.includes("declarativeNetRequest"));
  assert.ok(manifest.permissions.includes("alarms"));

  for (const rel of [
    "background.js",
    "storage.js",
    "tracker.js",
    "session.js",
    "rules.js",
    "api.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "blocked.html",
    "blocked.js",
    "assets/icon16.png",
    "assets/icon48.png",
    "assets/icon128.png"
  ]) {
    assert.ok(fs.existsSync(path.join(PROJECT_DIR, rel)), `Missing file: ${rel}`);
  }
});

test("URL inspection extracts hostname only and skips internal Chrome pages", () => {
  const valid = tracker.inspectTabUrl(
    "https://Developer.Chrome.com/docs/extensions?secret=abc#section"
  );
  assert.equal(valid.eligible, true);
  assert.equal(valid.domain, "developer.chrome.com");

  for (const internalUrl of [
    "chrome://extensions",
    "chrome-extension://abcdef/popup.html",
    "about:blank",
    "file:///C:/test.html",
    ""
  ]) {
    const res = tracker.inspectTabUrl(internalUrl);
    assert.equal(res.eligible, false);
    assert.equal(res.domain, null);
  }
});

test("Rules validation, domain matching, URL filtering, and conflict priority", () => {
  assert.equal(rules.normalizeDomain("https://www.Instagram.com/reels").domain, "instagram.com");
  assert.equal(rules.normalizeDomain("*.instagram.com").valid, false);
  assert.equal(rules.normalizeDomain("not valid").valid, false);

  assert.equal(rules.normalizeUrlPattern("youtube.com/shorts/").pattern, "youtube.com/shorts/");
  assert.equal(rules.normalizeUrlPattern("youtube.com").valid, false);
  assert.equal(rules.normalizeUrlPattern("youtube.com/*").valid, false);

  const { dnrRules, sanitized } = rules.buildDeclarativeNetRules({
    allowlist: ["google.com", "instagram.com"],
    blocklist: ["instagram.com", "instagram.com", "facebook.com"],
    urlRules: [
      { id: "u1", pattern: "youtube.com/shorts/", action: "block", scope: "global", enabled: true }
    ],
    sessionOverrides: { allow: [], block: [] }
  });

  // Deduplication and conflict detection
  assert.deepEqual(sanitized.blocklist, ["instagram.com", "facebook.com"]);
  assert.deepEqual(sanitized.conflicts, ["instagram.com"]);

  // Verify requestDomains (not substring match) and priority order
  const fbBlock = dnrRules.find(
    (r) => r.action.type === "redirect" && r.condition.requestDomains?.[0] === "facebook.com"
  );
  const igAllow = dnrRules.find(
    (r) => r.action.type === "allow" && r.condition.requestDomains?.[0] === "instagram.com"
  );
  const ytShorts = dnrRules.find(
    (r) => r.action.type === "redirect" && r.condition.urlFilter === "||youtube.com/shorts/"
  );

  assert.ok(fbBlock);
  assert.ok(igAllow);
  assert.ok(ytShorts);
  assert.ok(igAllow.priority > fbBlock.priority);
});

test("Tracking conditions, domain separation, focus loss, idle, and duplicate prevention", async () => {
  await storage.ensureStorageInitialized();
  await storage.clearUsageData();

  // Start a session
  const started = await session.startSession({
    name: "Unit Test Study",
    durationMinutes: 25,
    source: "demo"
  });
  assert.equal(started.status, "active");
  assert.ok(mockEnv.getDynamicRules().length > 0);

  // Set deterministic interval start 5 seconds ago on developer.chrome.com
  const t0 = Date.now() - 5000;
  await storage.setStateSlice(storage.STORAGE_KEYS.ACTIVE_TRACKING, {
    isTracking: true,
    statusLabel: "Tracking",
    reason: "Tracking",
    tabId: 101,
    windowId: 1,
    domain: "developer.chrome.com",
    title: "Chrome Docs",
    intervalStartedAt: t0,
    lastCheckpointAt: t0
  });

  // Switch active tab to stackoverflow.com at t1 = t0 + 5000
  const t1 = t0 + 5000;
  await storage.setStateSlice(storage.STORAGE_KEYS.BROWSER_STATE, {
    windowFocused: true,
    focusedWindowId: 1,
    idleState: "active",
    activeTab: {
      tabId: 102,
      windowId: 1,
      domain: "stackoverflow.com",
      title: "Stack Overflow",
      eligible: true,
      reason: "Eligible"
    }
  });

  const switchRes = await tracker.syncTrackingState(t1);
  assert.equal(switchRes.recordedInterval.domain, "developer.chrome.com");
  assert.equal(switchRes.recordedInterval.durationMs, 5000);
  assert.equal(switchRes.activeTracking.domain, "stackoverflow.com");

  // Duplicate interval guard test
  const dupAttempt = tracker.finalizeOpenInterval({
    activeTracking: {
      isTracking: true,
      domain: "developer.chrome.com",
      intervalStartedAt: t0
    },
    usage: switchRes.usage,
    session: started,
    endTime: t1
  });
  assert.equal(dupAttempt.recordedInterval, null);

  // Window focus loss stops tracking and records stackoverflow.com duration
  const t2 = t1 + 3000;
  await storage.setStateSlice(storage.STORAGE_KEYS.BROWSER_STATE, {
    windowFocused: false,
    focusedWindowId: null,
    idleState: "active",
    activeTab: {
      tabId: 102,
      windowId: 1,
      domain: "stackoverflow.com",
      title: "Stack Overflow",
      eligible: true,
      reason: "Eligible"
    }
  });
  const blurRes = await tracker.syncTrackingState(t2);
  assert.equal(blurRes.activeTracking.isTracking, false);
  assert.equal(blurRes.activeTracking.statusLabel, "Window Unfocused");
  assert.equal(blurRes.usage.byDomain["developer.chrome.com"].totalMs, 5000);
  assert.equal(blurRes.usage.byDomain["stackoverflow.com"].totalMs, 3000);
  assert.equal(blurRes.usage.totalEligibleMs, 8000);

  // Pause & resume session
  const paused = await session.pauseSession();
  assert.equal(paused.status, "paused");
  const resumed = await session.resumeSession();
  assert.equal(resumed.status, "active");

  // End session removes DNR rules
  const ended = await session.endSession("manual");
  assert.equal(ended.status, "completed");
  assert.equal(mockEnv.getDynamicRules().length, 0);
});

test("Service worker / browser startup reconciles expired study sessions", async () => {
  const pastStart = Date.now() - 120_000;
  const pastEnd = Date.now() - 60_000;

  await storage.setStateSlice(storage.STORAGE_KEYS.SESSION, {
    id: "expired-test-1",
    name: "Expired Session",
    durationSeconds: 60,
    breakDurationSeconds: 300,
    status: "active",
    startedAt: pastStart,
    endsAt: pastEnd,
    source: "demo"
  });

  const reconciled = await session.reconcileSessionOnStartup();
  assert.equal(reconciled.status, "completed");
  assert.equal(reconciled.completedAt, pastEnd);
  assert.equal(mockEnv.getDynamicRules().length, 0);
});

test("API module validates HTTPS, queues failed requests, and avoids duplicate syncs", async () => {
  assert.equal(api.validateApiBaseUrl("https://focusnet.example.com").valid, true);
  assert.equal(api.validateApiBaseUrl("http://focusnet.example.com").valid, false);
  assert.equal(api.validateApiBaseUrl("http://localhost:8000").valid, true);

  // Switch off demo mode with unreachable/500 backend simulation
  await storage.setStateSlice(storage.STORAGE_KEYS.SETTINGS, {
    trackingPaused: false,
    idleThresholdSeconds: 60,
    demoMode: false,
    apiBaseUrl: "https://api.focusnet.test",
    authToken: "",
    syncIntervalMinutes: 1
  });

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = async () => {
    fetchCalls++;
    return new Response(JSON.stringify({ error: "server down" }), {
      status: 503,
      headers: { "content-type": "application/json" }
    });
  };

  const failedStart = await api.sendSessionStartEvent({
    id: "sess-retry-1",
    name: "Retry Test",
    durationSeconds: 600,
    startedAt: 1000,
    endsAt: 601000
  });
  assert.equal(failedStart.ok, false);

  let syncState = await storage.getStateSlice(
    storage.STORAGE_KEYS.SYNC,
    storage.createDefaultSync
  );
  assert.equal(syncState.pendingQueue.length, 1);

  // Now backend recovers
  globalThis.fetch = async () => {
    fetchCalls++;
    return new Response(JSON.stringify({ status: "ok" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  const flushRes = await api.flushPendingSyncQueue();
  assert.equal(flushRes.flushed, 1);
  assert.equal(flushRes.remaining, 0);

  // Sending the same session start again must be deduplicated cleanly
  const prevCalls = fetchCalls;
  const dupStart = await api.sendSessionStartEvent({
    id: "sess-retry-1",
    name: "Retry Test",
    durationSeconds: 600,
    startedAt: 1000,
    endsAt: 601000
  });
  assert.equal(dupStart.deduplicated, true);
  assert.equal(fetchCalls, prevCalls);

  globalThis.fetch = originalFetch;
});
