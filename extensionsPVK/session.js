/**
 * FocusNet - session.js
 * ---------------------
 * Implements Module 4 (Study Session Management) + Local Demo Mode.
 *
 * Coordinates:
 * - Starting, pausing, resuming, taking breaks, and ending study sessions.
 * - Scheduling Chrome alarms (chrome.alarms) so session expiration is handled
 *   accurately even if the MV3 service worker is suspended.
 * - Applying and removing blocking rules via rules.js.
 * - Updating active browsing tracking via tracker.js.
 * - Notifying backend (or operating cleanly in Local Demo Mode) via api.js.
 */

import {
  STORAGE_KEYS,
  createDefaultSession,
  createDefaultSettings,
  createDefaultUsage,
  getStateSlice,
  runSerialized,
  setStateSlice
} from "./storage.js";
import {
  reconcileBrowserStateFromChrome,
  syncTrackingState
} from "./tracker.js";
import {
  applyBackendRulesPayload,
  applyBlockingRules,
  clearBlockingRules
} from "./rules.js";
import {
  fetchActiveSessionFromBackend,
  fetchRulesFromBackend,
  sendSessionEndEvent,
  sendSessionStartEvent,
  sendUsageSummary
} from "./api.js";

export const ALARM_NAMES = {
  SESSION_END: "focusnet_session_end",
  BREAK_END: "focusnet_break_end",
  PERIODIC_TICK: "focusnet_periodic_tick"
};

export const DEMO_SESSION_PRESETS = [
  {
    id: "demo-pomodoro-25",
    name: "CSE Mini Project – Deep Study (Demo)",
    durationMinutes: 25,
    breakMinutes: 5
  },
  {
    id: "demo-cn-50",
    name: "Computer Networks Revision (Demo)",
    durationMinutes: 50,
    breakMinutes: 10
  },
  {
    id: "demo-quick-test-2",
    name: "Quick 2-Minute Demo Test",
    durationMinutes: 2,
    breakMinutes: 1
  }
];

/**
 * Computes remaining session milliseconds safely across active, paused,
 * break, idle, and completed states.
 */
export function getSessionRemainingMs(session, now = Date.now()) {
  if (!session) return 0;

  if (session.status === "active" && session.endsAt) {
    return Math.max(0, session.endsAt - now);
  }

  if (session.status === "paused" || session.status === "break") {
    return Math.max(0, session.remainingMsWhenPaused || 0);
  }

  if (session.status === "idle") {
    return (session.durationSeconds || 25 * 60) * 1000;
  }

  return 0;
}

async function scheduleAlarm(name, whenTimestamp) {
  try {
    if (chrome.alarms?.create) {
      await chrome.alarms.clear(name);
      await chrome.alarms.create(name, { when: whenTimestamp });
    }
  } catch (error) {
    console.warn(`[FocusNet session] Failed to schedule alarm ${name}:`, error);
  }
}

async function clearSessionAlarms() {
  try {
    if (chrome.alarms?.clear) {
      await chrome.alarms.clear(ALARM_NAMES.SESSION_END);
      await chrome.alarms.clear(ALARM_NAMES.BREAK_END);
    }
  } catch (error) {
    console.warn("[FocusNet session] Failed to clear alarms:", error);
  }
}

/**
 * Starts a new study session (either from Local Demo Mode or Backend data).
 */
export async function startSession({
  id = null,
  name = "FocusNet Study Session",
  durationMinutes = 25,
  breakMinutes = 5,
  source = "demo"
} = {}) {
  const safeMinutes = Math.max(1, Math.min(240, Number(durationMinutes) || 25));
  const safeBreakMinutes = Math.max(1, Math.min(60, Number(breakMinutes) || 5));
  const now = Date.now();
  const durationSeconds = Math.round(safeMinutes * 60);
  const endsAt = now + durationSeconds * 1000;

  const newSession = {
    id: id || `${source}-${now}`,
    name: (name || "FocusNet Study Session").trim(),
    durationSeconds,
    breakDurationSeconds: Math.round(safeBreakMinutes * 60),
    status: "active",
    startedAt: now,
    endsAt,
    pausedAt: null,
    remainingMsWhenPaused: 0,
    breakStartedAt: null,
    breakEndsAt: null,
    source,
    completedAt: null
  };

  await runSerialized(async () => {
    const usage = await getStateSlice(STORAGE_KEYS.USAGE, createDefaultUsage);
    await Promise.all([
      setStateSlice(STORAGE_KEYS.SESSION, newSession),
      setStateSlice(STORAGE_KEYS.USAGE, {
        ...usage,
        currentSessionEligibleMs: 0
      })
    ]);
  });

  await clearSessionAlarms();
  await scheduleAlarm(ALARM_NAMES.SESSION_END, endsAt);
  await applyBlockingRules();
  await reconcileBrowserStateFromChrome();

  // Notify backend asynchronously if live backend mode is enabled.
  sendSessionStartEvent(newSession).catch((err) =>
    console.warn("[FocusNet session] Session start sync skipped/deferred:", err)
  );

  return newSession;
}

/**
 * Pauses an active study session and stops active browsing-time tracking.
 */
export async function pauseSession() {
  const now = Date.now();
  let updatedSession = null;

  // Flush any running tracking interval up to `now` before changing status.
  await syncTrackingState(now);

  await runSerialized(async () => {
    const session = await getStateSlice(
      STORAGE_KEYS.SESSION,
      createDefaultSession
    );
    if (session.status !== "active") {
      updatedSession = session;
      return;
    }

    const remainingMs = Math.max(0, (session.endsAt || now) - now);
    updatedSession = {
      ...session,
      status: "paused",
      pausedAt: now,
      remainingMsWhenPaused: remainingMs
    };
    await setStateSlice(STORAGE_KEYS.SESSION, updatedSession);
  });

  await clearSessionAlarms();
  await syncTrackingState(now);
  return updatedSession;
}

/**
 * Resumes a paused study session (or ends a study break early).
 */
export async function resumeSession() {
  const now = Date.now();
  let updatedSession = null;

  await runSerialized(async () => {
    const session = await getStateSlice(
      STORAGE_KEYS.SESSION,
      createDefaultSession
    );
    if (session.status !== "paused" && session.status !== "break") {
      updatedSession = session;
      return;
    }

    const remainingMs = Math.max(1000, session.remainingMsWhenPaused || 0);
    updatedSession = {
      ...session,
      status: "active",
      endsAt: now + remainingMs,
      pausedAt: null,
      breakStartedAt: null,
      breakEndsAt: null
    };
    await setStateSlice(STORAGE_KEYS.SESSION, updatedSession);
  });

  if (updatedSession?.status === "active") {
    await clearSessionAlarms();
    await scheduleAlarm(ALARM_NAMES.SESSION_END, updatedSession.endsAt);
    await applyBlockingRules();
    await reconcileBrowserStateFromChrome();
  }

  return updatedSession;
}

/**
 * Starts a short study break while remembering remaining session time.
 */
export async function startBreak() {
  const now = Date.now();
  let updatedSession = null;

  await syncTrackingState(now);

  await runSerialized(async () => {
    const session = await getStateSlice(
      STORAGE_KEYS.SESSION,
      createDefaultSession
    );
    if (session.status !== "active") {
      updatedSession = session;
      return;
    }

    const remainingMs = Math.max(0, (session.endsAt || now) - now);
    const breakMs = (session.breakDurationSeconds || 300) * 1000;
    updatedSession = {
      ...session,
      status: "break",
      pausedAt: now,
      remainingMsWhenPaused: remainingMs,
      breakStartedAt: now,
      breakEndsAt: now + breakMs
    };
    await setStateSlice(STORAGE_KEYS.SESSION, updatedSession);
  });

  if (updatedSession?.status === "break") {
    await clearSessionAlarms();
    await scheduleAlarm(ALARM_NAMES.BREAK_END, updatedSession.breakEndsAt);
    // Remove blocking temporarily during the authorized break.
    await clearBlockingRules({ clearSessionOverrides: false });
    await syncTrackingState(now);
  }

  return updatedSession;
}

/**
 * Ends the active/paused/break study session, removes temporary blocking rules,
 * closes any running tracking interval, and queues/sends usage summary.
 */
export async function endSession(reason = "manual") {
  const now = Date.now();
  let completedSession = null;
  let usageSnapshot = null;

  // First record any remaining active interval before transitioning to completed.
  const syncResult = await syncTrackingState(now);
  usageSnapshot = syncResult?.usage;

  await runSerialized(async () => {
    const session = await getStateSlice(
      STORAGE_KEYS.SESSION,
      createDefaultSession
    );
    if (session.status === "idle" || session.status === "completed") {
      completedSession = session;
      return;
    }

    const completedAt =
      reason === "expired" && session.endsAt ? Math.min(now, session.endsAt) : now;

    completedSession = {
      ...session,
      status: "completed",
      completedAt,
      pausedAt: null,
      remainingMsWhenPaused: 0
    };

    await setStateSlice(STORAGE_KEYS.SESSION, completedSession);
  });

  await clearSessionAlarms();
  await clearBlockingRules({ clearSessionOverrides: true });
  await syncTrackingState(now);

  if (completedSession?.status === "completed") {
    const latestUsage =
      usageSnapshot ||
      (await getStateSlice(STORAGE_KEYS.USAGE, createDefaultUsage));
    sendUsageSummary(latestUsage, completedSession).catch(() => {});
    sendSessionEndEvent(
      completedSession,
      latestUsage.currentSessionEligibleMs || 0
    ).catch(() => {});
  }

  return completedSession;
}

/**
 * Restores session state after Chrome restarts or service worker wakes up.
 * - If an active session expired while Chrome was closed, finalizes it cleanly.
 * - If an active session still has time left, restores alarms & blocking rules.
 */
export async function reconcileSessionOnStartup() {
  const now = Date.now();
  const session = await getStateSlice(
    STORAGE_KEYS.SESSION,
    createDefaultSession
  );

  if (session.status === "active") {
    if (session.endsAt && now >= session.endsAt) {
      return endSession("expired");
    }
    if (session.endsAt) {
      await scheduleAlarm(ALARM_NAMES.SESSION_END, session.endsAt);
    }
    await applyBlockingRules();
    await reconcileBrowserStateFromChrome();
    return session;
  }

  if (session.status === "break") {
    if (session.breakEndsAt && now >= session.breakEndsAt) {
      return resumeSession();
    }
    if (session.breakEndsAt) {
      await scheduleAlarm(ALARM_NAMES.BREAK_END, session.breakEndsAt);
    }
    await reconcileBrowserStateFromChrome();
    return session;
  }

  // Idle, paused, or completed: ensure no leftover active blocking rules remain.
  if (session.status === "idle" || session.status === "completed") {
    await clearBlockingRules({ clearSessionOverrides: false });
  }
  await reconcileBrowserStateFromChrome();
  return session;
}

/**
 * Syncs session & rules from FastAPI backend when Demo Mode is disabled.
 * Falls back gracefully without crashing if backend is unavailable.
 */
export async function syncWithBackend() {
  const settings = await getStateSlice(
    STORAGE_KEYS.SETTINGS,
    createDefaultSettings
  );
  if (settings.demoMode) {
    return { ok: true, mode: "demo" };
  }

  const currentSession = await getStateSlice(
    STORAGE_KEYS.SESSION,
    createDefaultSession
  );
  const isSessionActive = currentSession.status === "active";

  const [rulesResp, sessionResp] = await Promise.all([
    fetchRulesFromBackend(),
    fetchActiveSessionFromBackend()
  ]);

  if (rulesResp.ok && rulesResp.data) {
    await applyBackendRulesPayload(rulesResp.data, isSessionActive);
  }

  if (sessionResp.ok && sessionResp.data && sessionResp.data.active) {
    const remote = sessionResp.data;
    if (currentSession.id !== remote.id && currentSession.status !== "active") {
      await startSession({
        id: remote.id,
        name: remote.name || "Backend Study Session",
        durationMinutes: Math.max(
          1,
          Math.round((remote.durationSeconds || 1500) / 60)
        ),
        source: "backend"
      });
    }
  }

  return {
    ok: Boolean(rulesResp.ok || sessionResp.ok),
    rulesError: rulesResp.ok ? null : rulesResp.error,
    sessionError: sessionResp.ok ? null : sessionResp.error
  };
}
