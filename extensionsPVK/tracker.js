/**
 * FocusNet - tracker.js
 * ---------------------
 * Implements Module 2 (Active Tab & Window Detection) and
 * Module 3 (Eligible Active Browsing-Time Tracking).
 *
 * Important Engineering Principle:
 * Instead of running a 1-second setInterval timer (which breaks when Chrome
 * suspends the Manifest V3 service worker), FocusNet records exact start and
 * end timestamps (Date.now()) whenever the browser state changes.
 *
 * Note on Terminology:
 * Browsing time recorded here is "eligible active browsing time" — it shows
 * that Chrome was focused, the user was not idle, and a study session was active.
 * It does NOT claim to prove cognitive attention.
 */

import {
  STORAGE_KEYS,
  createDefaultActiveTracking,
  createDefaultBrowserState,
  createDefaultSession,
  createDefaultSettings,
  createDefaultUsage,
  ensureTodayUsage,
  getStateSlice,
  runSerialized,
  setStateSlice
} from "./storage.js";

const MAX_TITLE_LENGTH = 120;
const MAX_STORED_INTERVALS = 500;
const WINDOW_ID_NONE = -1;

/**
 * Parses a Chrome tab URL and extracts only the privacy-safe domain (hostname).
 * Internal browser pages (chrome://, edge://, chrome-extension://, about:, file://)
 * are marked ineligible so we never track or expose internal browser screens.
 */
export function inspectTabUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { eligible: false, domain: null, reason: "No tab URL available" };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { eligible: false, domain: null, reason: "Invalid URL format" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      eligible: false,
      domain: null,
      reason: `Internal or non-web page (${parsed.protocol.replace(":", "")})`
    };
  }

  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname) {
    return { eligible: false, domain: null, reason: "Empty hostname" };
  }

  return {
    eligible: true,
    domain: hostname,
    reason: "Eligible web page"
  };
}

/**
 * Sanitizes tab titles for display without storing huge strings.
 */
export function sanitizeTitle(title) {
  if (!title || typeof title !== "string") {
    return "";
  }
  const trimmed = title.trim();
  if (trimmed.length <= MAX_TITLE_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_TITLE_LENGTH - 3)}...`;
}

/**
 * Checks all 5 tracking conditions defined in Module 3:
 * 1. Study session must be active.
 * 2. Chrome window must be focused.
 * 3. A valid, eligible tab must be active.
 * 4. User must not be idle (idleState === "active").
 * 5. Tracking must not be paused and session must not be on break.
 */
export function evaluateTrackingEligibility({
  session,
  browserState,
  settings
}) {
  if (!session || session.status === "idle") {
    return {
      shouldTrack: false,
      statusLabel: "Idle",
      reason: "No active study session"
    };
  }

  if (session.status === "completed") {
    return {
      shouldTrack: false,
      statusLabel: "Session Completed",
      reason: "Study session completed"
    };
  }

  if (session.status === "paused") {
    return {
      shouldTrack: false,
      statusLabel: "Paused",
      reason: "Study session is paused"
    };
  }

  if (session.status === "break") {
    return {
      shouldTrack: false,
      statusLabel: "On Break",
      reason: "Study break in progress"
    };
  }

  if (settings?.trackingPaused) {
    return {
      shouldTrack: false,
      statusLabel: "Paused",
      reason: "Tracking manually paused by user"
    };
  }

  if (!browserState?.windowFocused) {
    return {
      shouldTrack: false,
      statusLabel: "Window Unfocused",
      reason: "Chrome window does not have focus"
    };
  }

  if (browserState.idleState !== "active") {
    return {
      shouldTrack: false,
      statusLabel: "Idle",
      reason: `User is ${browserState.idleState}`
    };
  }

  const activeTab = browserState.activeTab;
  if (!activeTab || !activeTab.eligible || !activeTab.domain) {
    return {
      shouldTrack: false,
      statusLabel: "Ineligible Tab",
      reason: activeTab?.reason || "No eligible active tab"
    };
  }

  return {
    shouldTrack: true,
    statusLabel: "Tracking",
    reason: `Tracking eligible time on ${activeTab.domain}`
  };
}

/**
 * Closes an open tracking interval cleanly, calculates duration, updates
 * per-domain and daily totals, and prevents duplicate interval records.
 */
export function finalizeOpenInterval({
  activeTracking,
  usage,
  session,
  endTime = Date.now()
}) {
  if (!activeTracking?.isTracking || !activeTracking.intervalStartedAt) {
    return {
      usage,
      recordedInterval: null,
      clearedTracking: {
        ...activeTracking,
        isTracking: false,
        intervalStartedAt: null,
        lastCheckpointAt: null
      }
    };
  }

  // Cap interval end at session end time if the session expired while SW was sleeping.
  const effectiveEnd =
    session?.endsAt && endTime > session.endsAt && session.status === "active"
      ? session.endsAt
      : endTime;

  const startMs = activeTracking.intervalStartedAt;
  const durationMs = Math.max(0, effectiveEnd - startMs);

  const clearedTracking = {
    ...activeTracking,
    isTracking: false,
    intervalStartedAt: null,
    lastCheckpointAt: null
  };

  if (durationMs <= 0 || !activeTracking.domain) {
    return { usage, recordedInterval: null, clearedTracking };
  }

  const domain = activeTracking.domain;
  const sessionId = session?.id || "no-session";
  const intervalId = `${sessionId}:${domain}:${startMs}`;

  // Duplicate prevention: verify this interval ID has not already been saved.
  const alreadyExists = (usage.intervals || []).some(
    (entry) => entry.id === intervalId
  );
  if (alreadyExists) {
    return { usage, recordedInterval: null, clearedTracking };
  }

  const recordedInterval = {
    id: intervalId,
    sessionId,
    domain,
    startedAt: startMs,
    endedAt: effectiveEnd,
    durationMs,
    synced: false
  };

  const prevDomainEntry = usage.byDomain?.[domain] || {
    totalMs: 0,
    lastVisitedAt: effectiveEnd,
    lastTitle: ""
  };

  const updatedByDomain = {
    ...(usage.byDomain || {}),
    [domain]: {
      totalMs: prevDomainEntry.totalMs + durationMs,
      lastVisitedAt: effectiveEnd,
      lastTitle: activeTracking.title || prevDomainEntry.lastTitle || ""
    }
  };

  const nextIntervals = [...(usage.intervals || []), recordedInterval];
  if (nextIntervals.length > MAX_STORED_INTERVALS) {
    nextIntervals.splice(0, nextIntervals.length - MAX_STORED_INTERVALS);
  }

  const updatedUsage = {
    ...usage,
    totalEligibleMs: (usage.totalEligibleMs || 0) + durationMs,
    currentSessionEligibleMs: (usage.currentSessionEligibleMs || 0) + durationMs,
    byDomain: updatedByDomain,
    intervals: nextIntervals
  };

  return { usage: updatedUsage, recordedInterval, clearedTracking };
}

/**
 * Core state machine transition called whenever tab, window, idle, or session
 * state changes. Runs inside runSerialized() to guarantee race-free updates.
 */
export async function syncTrackingState(now = Date.now()) {
  return runSerialized(async () => {
    const [settings, session, activeTracking, browserState, rawUsage] =
      await Promise.all([
        getStateSlice(STORAGE_KEYS.SETTINGS, createDefaultSettings),
        getStateSlice(STORAGE_KEYS.SESSION, createDefaultSession),
        getStateSlice(STORAGE_KEYS.ACTIVE_TRACKING, createDefaultActiveTracking),
        getStateSlice(STORAGE_KEYS.BROWSER_STATE, createDefaultBrowserState),
        getStateSlice(STORAGE_KEYS.USAGE, createDefaultUsage)
      ]);

    let usage = await ensureTodayUsage(rawUsage, now);
    const evaluation = evaluateTrackingEligibility({
      session,
      browserState,
      settings
    });

    const targetTab = browserState.activeTab;
    const isSameTrackTarget =
      activeTracking.isTracking &&
      evaluation.shouldTrack &&
      activeTracking.domain === targetTab?.domain &&
      activeTracking.tabId === targetTab?.tabId;

    if (isSameTrackTarget) {
      // Same domain and tab are still active: keep the open interval running,
      // refresh metadata (e.g. title update), and update the checkpoint.
      const refreshedTracking = {
        ...activeTracking,
        statusLabel: evaluation.statusLabel,
        reason: evaluation.reason,
        title: targetTab?.title || activeTracking.title,
        lastCheckpointAt: now
      };
      await Promise.all([
        setStateSlice(STORAGE_KEYS.ACTIVE_TRACKING, refreshedTracking),
        setStateSlice(STORAGE_KEYS.USAGE, usage)
      ]);
      return { activeTracking: refreshedTracking, usage, recordedInterval: null };
    }

    // Either tracking stopped OR the active domain/tab changed: close prior interval.
    const {
      usage: updatedUsage,
      recordedInterval,
      clearedTracking
    } = finalizeOpenInterval({
      activeTracking,
      usage,
      session,
      endTime: now
    });
    usage = updatedUsage;

    let nextTracking;
    if (evaluation.shouldTrack && targetTab) {
      nextTracking = {
        isTracking: true,
        statusLabel: evaluation.statusLabel,
        reason: evaluation.reason,
        tabId: targetTab.tabId,
        windowId: targetTab.windowId,
        domain: targetTab.domain,
        title: targetTab.title,
        intervalStartedAt: now,
        lastCheckpointAt: now
      };
    } else {
      nextTracking = {
        ...clearedTracking,
        isTracking: false,
        statusLabel: evaluation.statusLabel,
        reason: evaluation.reason,
        tabId: targetTab?.tabId ?? null,
        windowId: targetTab?.windowId ?? null,
        domain: targetTab?.domain ?? null,
        title: targetTab?.title ?? null,
        intervalStartedAt: null,
        lastCheckpointAt: null
      };
    }

    await Promise.all([
      setStateSlice(STORAGE_KEYS.ACTIVE_TRACKING, nextTracking),
      setStateSlice(STORAGE_KEYS.USAGE, usage)
    ]);

    return { activeTracking: nextTracking, usage, recordedInterval };
  });
}

/**
 * Updates browserState.activeTab from a Chrome Tab object and re-evaluates tracking.
 * Preserves clear console output for active tab detection (Module 2).
 */
export async function handleTabSnapshot(tab, sourceEvent = "tab-event") {
  if (!tab) {
    return updateBrowserActiveTab(null);
  }

  const urlInfo = inspectTabUrl(tab.url || tab.pendingUrl || "");
  const cleanTitle = sanitizeTitle(tab.title);

  // Preserve existing beginner-friendly console inspection without exposing full URLs/tokens.
  console.log(`[FocusNet] Active Tab (${sourceEvent}):`, {
    tabId: tab.id,
    windowId: tab.windowId,
    title: cleanTitle,
    domain: urlInfo.domain || "ineligible",
    eligible: urlInfo.eligible
  });

  return updateBrowserActiveTab({
    tabId: tab.id ?? null,
    windowId: tab.windowId ?? null,
    domain: urlInfo.domain,
    title: cleanTitle,
    eligible: urlInfo.eligible,
    reason: urlInfo.reason
  });
}

export async function updateBrowserActiveTab(activeTab) {
  await runSerialized(async () => {
    const browserState = await getStateSlice(
      STORAGE_KEYS.BROWSER_STATE,
      createDefaultBrowserState
    );
    await setStateSlice(STORAGE_KEYS.BROWSER_STATE, {
      ...browserState,
      activeTab
    });
  });
  return syncTrackingState(Date.now());
}

export async function handleWindowFocusChange(windowId) {
  const isFocused =
    typeof windowId === "number" &&
    windowId !== WINDOW_ID_NONE &&
    windowId !== chrome.windows?.WINDOW_ID_NONE;

  let activeTabInFocusedWindow = null;

  if (isFocused) {
    try {
      const win = await chrome.windows.get(windowId, { populate: true });
      if (win?.focused && Array.isArray(win.tabs)) {
        const activeTab = win.tabs.find((t) => t.active);
        if (activeTab) {
          const urlInfo = inspectTabUrl(
            activeTab.url || activeTab.pendingUrl || ""
          );
          activeTabInFocusedWindow = {
            tabId: activeTab.id ?? null,
            windowId: activeTab.windowId ?? windowId,
            domain: urlInfo.domain,
            title: sanitizeTitle(activeTab.title),
            eligible: urlInfo.eligible,
            reason: urlInfo.reason
          };
        }
      }
    } catch (error) {
      // Window may have closed between event firing and lookup.
      console.warn("[FocusNet] Could not query focused window:", error?.message);
    }
  }

  await runSerialized(async () => {
    const browserState = await getStateSlice(
      STORAGE_KEYS.BROWSER_STATE,
      createDefaultBrowserState
    );
    await setStateSlice(STORAGE_KEYS.BROWSER_STATE, {
      ...browserState,
      windowFocused: isFocused,
      focusedWindowId: isFocused ? windowId : null,
      activeTab: isFocused ? activeTabInFocusedWindow : browserState.activeTab
    });
  });

  return syncTrackingState(Date.now());
}

export async function handleIdleStateChange(newIdleState) {
  await runSerialized(async () => {
    const browserState = await getStateSlice(
      STORAGE_KEYS.BROWSER_STATE,
      createDefaultBrowserState
    );
    await setStateSlice(STORAGE_KEYS.BROWSER_STATE, {
      ...browserState,
      idleState: newIdleState || "active"
    });
  });

  return syncTrackingState(Date.now());
}

export async function handleTabRemoved(tabId) {
  let shouldClear = false;
  await runSerialized(async () => {
    const browserState = await getStateSlice(
      STORAGE_KEYS.BROWSER_STATE,
      createDefaultBrowserState
    );
    if (browserState.activeTab?.tabId === tabId) {
      shouldClear = true;
      await setStateSlice(STORAGE_KEYS.BROWSER_STATE, {
        ...browserState,
        activeTab: null
      });
    }
  });

  if (shouldClear) {
    return syncTrackingState(Date.now());
  }
  return null;
}

/**
 * Re-queries Chrome for the real current window, active tab, and idle state.
 * Essential after service worker restarts or browser startup so state is never stale.
 */
export async function reconcileBrowserStateFromChrome() {
  const settings = await getStateSlice(
    STORAGE_KEYS.SETTINGS,
    createDefaultSettings
  );

  let windowFocused = false;
  let focusedWindowId = null;
  let activeTab = null;

  try {
    const lastFocusedWin = await chrome.windows.getLastFocused({
      populate: true
    });
    if (lastFocusedWin && lastFocusedWin.focused) {
      windowFocused = true;
      focusedWindowId = lastFocusedWin.id ?? null;
      const tab = (lastFocusedWin.tabs || []).find((t) => t.active);
      if (tab) {
        const urlInfo = inspectTabUrl(tab.url || tab.pendingUrl || "");
        activeTab = {
          tabId: tab.id ?? null,
          windowId: tab.windowId ?? focusedWindowId,
          domain: urlInfo.domain,
          title: sanitizeTitle(tab.title),
          eligible: urlInfo.eligible,
          reason: urlInfo.reason
        };
      }
    }
  } catch (error) {
    console.warn("[FocusNet] Could not query last focused window:", error?.message);
  }

  let idleState = "active";
  try {
    if (chrome.idle?.queryState) {
      idleState = await chrome.idle.queryState(
        settings.idleThresholdSeconds || 60
      );
    }
  } catch (error) {
    console.warn("[FocusNet] Could not query idle state:", error?.message);
  }

  await runSerialized(async () => {
    await setStateSlice(STORAGE_KEYS.BROWSER_STATE, {
      windowFocused,
      focusedWindowId,
      idleState,
      activeTab
    });
  });

  return syncTrackingState(Date.now());
}

/**
 * Checkpoints an open interval safely (called periodically by chrome.alarms).
 * Closing and immediately reopening the interval persists accumulated time to
 * storage so even an abrupt browser crash loses at most one checkpoint interval.
 */
export async function checkpointRunningInterval(now = Date.now()) {
  return runSerialized(async () => {
    const [session, activeTracking, rawUsage] = await Promise.all([
      getStateSlice(STORAGE_KEYS.SESSION, createDefaultSession),
      getStateSlice(STORAGE_KEYS.ACTIVE_TRACKING, createDefaultActiveTracking),
      getStateSlice(STORAGE_KEYS.USAGE, createDefaultUsage)
    ]);

    if (!activeTracking.isTracking || !activeTracking.intervalStartedAt) {
      return null;
    }

    const usage = await ensureTodayUsage(rawUsage, now);
    const { usage: updatedUsage, recordedInterval } = finalizeOpenInterval({
      activeTracking,
      usage,
      session,
      endTime: now
    });

    const continuedTracking = {
      ...activeTracking,
      isTracking: true,
      intervalStartedAt: now,
      lastCheckpointAt: now
    };

    await Promise.all([
      setStateSlice(STORAGE_KEYS.USAGE, updatedUsage),
      setStateSlice(STORAGE_KEYS.ACTIVE_TRACKING, continuedTracking)
    ]);

    return { recordedInterval, activeTracking: continuedTracking };
  });
}
