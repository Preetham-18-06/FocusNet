/**
 * FocusNet - background.js
 * ------------------------
 * Manifest V3 Service Worker (ES Module).
 *
 * Responsibilities:
 * - Registers all Chrome API event listeners synchronously at top level.
 * - Preserves active tab detection and relays events to tracker.js.
 * - Handles service worker wakeup, browser startup, window focus, idle state,
 *   alarms, and popup UI commands safely.
 */

import {
  STORAGE_KEYS,
  clearUsageData,
  createDefaultSession,
  createDefaultSettings,
  ensureStorageInitialized,
  getAllState,
  getStateSlice,
  runSerialized,
  setStateSlice
} from "./storage.js";
import {
  checkpointRunningInterval,
  handleIdleStateChange,
  handleTabRemoved,
  handleTabSnapshot,
  handleWindowFocusChange,
  reconcileBrowserStateFromChrome,
  syncTrackingState
} from "./tracker.js";
import {
  addDomainRule,
  addUrlPatternRule,
  recordBlockedAttempt,
  removeDomainRule,
  removeUrlPatternRule
} from "./rules.js";
import {
  ALARM_NAMES,
  endSession,
  pauseSession,
  reconcileSessionOnStartup,
  resumeSession,
  startBreak,
  startSession,
  syncWithBackend
} from "./session.js";
import { flushPendingSyncQueue, validateApiBaseUrl } from "./api.js";

console.log("FocusNet background script loaded!");

async function configureIdleAndPeriodicAlarm() {
  try {
    const settings = await getStateSlice(
      STORAGE_KEYS.SETTINGS,
      createDefaultSettings
    );
    const threshold = Math.max(
      15,
      Number(settings.idleThresholdSeconds) || 60
    );
    if (chrome.idle?.setDetectionInterval) {
      chrome.idle.setDetectionInterval(threshold);
    }
    if (chrome.alarms?.create) {
      const existing = await chrome.alarms.get(ALARM_NAMES.PERIODIC_TICK);
      if (!existing) {
        chrome.alarms.create(ALARM_NAMES.PERIODIC_TICK, {
          periodInMinutes: 1
        });
      }
    }
  } catch (error) {
    console.warn("[FocusNet] Setup warning:", error?.message);
  }
}

async function bootstrapServiceWorker(reason) {
  await ensureStorageInitialized();
  await configureIdleAndPeriodicAlarm();
  await reconcileSessionOnStartup();
  console.log(`[FocusNet] Service worker ready (${reason}).`);
}

/* ---------- Lifecycle Events ---------- */

chrome.runtime.onInstalled.addListener(async () => {
  console.log("FocusNet installed successfully!");
  await bootstrapServiceWorker("onInstalled");
});

chrome.runtime.onStartup.addListener(async () => {
  await bootstrapServiceWorker("onStartup");
});

/* ---------- Tab & Window Monitoring (Module 2) ---------- */

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    await ensureStorageInitialized();
    const [tab, win] = await Promise.all([
      chrome.tabs.get(activeInfo.tabId),
      chrome.windows.get(activeInfo.windowId)
    ]);

    // Always log active tab detection (preserved from initial implementation).
    console.log("Active Tab Changed!");
    console.log("Tab Title:", tab.title);
    console.log("Tab Domain:", tab.url ? new URL(tab.url).hostname : "none");

    // Multi-window guard: only count tab switches inside the focused window.
    if (win?.focused) {
      await handleTabSnapshot(tab, "onActivated");
    }
  } catch (error) {
    console.error("Active tab error:", error?.message || error);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    if (!tab?.active) {
      return;
    }
    if (!changeInfo.url && !changeInfo.title && changeInfo.status !== "complete") {
      return;
    }

    const win = await chrome.windows.get(tab.windowId);
    if (!win?.focused) {
      return;
    }

    await ensureStorageInitialized();
    await handleTabSnapshot(tab, "onUpdated");
  } catch (error) {
    // Tab or window might close mid-update; fail safely.
    console.warn("[FocusNet] onUpdated ignored:", error?.message);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  try {
    await ensureStorageInitialized();
    await handleTabRemoved(tabId);
  } catch (error) {
    console.warn("[FocusNet] onRemoved error:", error?.message);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  try {
    await ensureStorageInitialized();
    await handleWindowFocusChange(windowId);
  } catch (error) {
    console.warn("[FocusNet] onFocusChanged error:", error?.message);
  }
});

/* ---------- Idle Detection (Module 3) ---------- */

chrome.idle.onStateChanged.addListener(async (newState) => {
  try {
    await ensureStorageInitialized();
    await handleIdleStateChange(newState);
  } catch (error) {
    console.warn("[FocusNet] idle.onStateChanged error:", error?.message);
  }
});

/* ---------- Alarms for MV3 Suspension Recovery ---------- */

chrome.alarms.onAlarm.addListener(async (alarm) => {
  try {
    await ensureStorageInitialized();
    if (alarm.name === ALARM_NAMES.SESSION_END) {
      await endSession("expired");
    } else if (alarm.name === ALARM_NAMES.BREAK_END) {
      await resumeSession();
    } else if (alarm.name === ALARM_NAMES.PERIODIC_TICK) {
      await reconcileSessionOnStartup();
      await checkpointRunningInterval(Date.now());
      await flushPendingSyncQueue();
    }
  } catch (error) {
    console.error("[FocusNet] Alarm handler error:", error);
  }
});

/* ---------- Popup & Blocked Page Message Bus ---------- */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) =>
      sendResponse({
        ok: false,
        error: error?.message || "Unexpected FocusNet background error."
      })
    );
  // Return true so Chrome keeps the message channel open for async response.
  return true;
});

async function handleMessage(message) {
  await ensureStorageInitialized();

  switch (message?.type) {
    case "GET_STATE": {
      // Refresh window/tab reality when popup opens so UI shows accurate live state.
      await reconcileSessionOnStartup();
      const state = await getAllState();
      return { state };
    }

    case "START_SESSION": {
      const session = await startSession(message.payload || {});
      const state = await getAllState();
      return { session, state };
    }

    case "PAUSE_SESSION": {
      const session = await pauseSession();
      const state = await getAllState();
      return { session, state };
    }

    case "RESUME_SESSION": {
      const session = await resumeSession();
      const state = await getAllState();
      return { session, state };
    }

    case "START_BREAK": {
      const session = await startBreak();
      const state = await getAllState();
      return { session, state };
    }

    case "END_SESSION": {
      const session = await endSession("manual");
      const state = await getAllState();
      return { session, state };
    }

    case "TOGGLE_TRACKING_PAUSE": {
      await runSerialized(async () => {
        const settings = await getStateSlice(
          STORAGE_KEYS.SETTINGS,
          createDefaultSettings
        );
        const nextPaused =
          typeof message.paused === "boolean"
            ? message.paused
            : !settings.trackingPaused;
        await setStateSlice(STORAGE_KEYS.SETTINGS, {
          ...settings,
          trackingPaused: nextPaused
        });
      });
      await syncTrackingState(Date.now());
      const state = await getAllState();
      return { state };
    }

    case "ADD_DOMAIN_RULE": {
      const session = await getStateSlice(
        STORAGE_KEYS.SESSION,
        createDefaultSession
      );
      const res = await addDomainRule(
        message.listType,
        message.domain,
        session.status === "active"
      );
      if (!res.ok) throw new Error(res.error);
      const state = await getAllState();
      return { state };
    }

    case "REMOVE_DOMAIN_RULE": {
      const session = await getStateSlice(
        STORAGE_KEYS.SESSION,
        createDefaultSession
      );
      await removeDomainRule(
        message.listType,
        message.domain,
        session.status === "active"
      );
      const state = await getAllState();
      return { state };
    }

    case "ADD_URL_RULE": {
      const session = await getStateSlice(
        STORAGE_KEYS.SESSION,
        createDefaultSession
      );
      const res = await addUrlPatternRule(
        message.rule || {},
        session.status === "active"
      );
      if (!res.ok) throw new Error(res.error);
      const state = await getAllState();
      return { state };
    }

    case "REMOVE_URL_RULE": {
      const session = await getStateSlice(
        STORAGE_KEYS.SESSION,
        createDefaultSession
      );
      await removeUrlPatternRule(message.ruleId, session.status === "active");
      const state = await getAllState();
      return { state };
    }

    case "UPDATE_SETTINGS": {
      const patch = message.settings || {};
      if (patch.apiBaseUrl !== undefined && !patch.demoMode) {
        const check = validateApiBaseUrl(patch.apiBaseUrl);
        if (!check.valid) {
          throw new Error(check.error);
        }
        patch.apiBaseUrl = check.normalizedUrl;
      }

      await runSerialized(async () => {
        const current = await getStateSlice(
          STORAGE_KEYS.SETTINGS,
          createDefaultSettings
        );
        await setStateSlice(STORAGE_KEYS.SETTINGS, { ...current, ...patch });
      });

      await configureIdleAndPeriodicAlarm();
      if (patch.demoMode === true) {
        await flushPendingSyncQueue();
      }
      const state = await getAllState();
      return { state };
    }

    case "SYNC_NOW": {
      const syncResult = await syncWithBackend();
      const flushResult = await flushPendingSyncQueue();
      const state = await getAllState();
      return { syncResult, flushResult, state };
    }

    case "CLEAR_USAGE_DATA": {
      await clearUsageData();
      await reconcileBrowserStateFromChrome();
      const state = await getAllState();
      return { state };
    }

    case "RECORD_BLOCKED_ATTEMPT": {
      const [rulesState, session] = await Promise.all([
        recordBlockedAttempt({
          target: message.target,
          ruleType: message.ruleType
        }),
        getStateSlice(STORAGE_KEYS.SESSION, createDefaultSession)
      ]);
      return {
        blockedAttempts: rulesState.blockedAttempts,
        sessionName: session.name
      };
    }

    default:
      throw new Error(`Unknown message type: ${message?.type}`);
  }
}
