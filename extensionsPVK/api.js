/**
 * FocusNet - api.js
 * -----------------
 * Implements Module 8 (Backend Integration Using HTTPS) and
 * Module 9 (Privacy & Security for API communication).
 *
 * IMPORTANT:
 * Endpoints below (/api/sessions/active, /api/rules, /api/usage,
 * /api/sessions/start, /api/sessions/end) are PROPOSED contracts to be
 * confirmed with the backend developer. Do not assume they exist live until
 * configured and verified.
 *
 * Security Rules:
 * - Enforces HTTPS for any non-localhost server URL.
 * - Allows http://localhost or http://127.0.0.1 only for local FastAPI dev.
 * - Never hardcodes passwords, secrets, or tokens.
 * - Never prints auth tokens in console logs.
 */

import {
  STORAGE_KEYS,
  createDefaultSettings,
  createDefaultSync,
  getStateSlice,
  runSerialized,
  setStateSlice
} from "./storage.js";

const REQUEST_TIMEOUT_MS = 8000;
const MAX_PENDING_QUEUE = 100;
const MAX_PROCESSED_KEYS = 300;
const MAX_RETRY_ATTEMPTS = 8;

/**
 * Validates the configured backend URL.
 * Production URLs must use HTTPS; localhost may use HTTP or HTTPS during dev.
 */
export function validateApiBaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { valid: false, error: "Backend URL cannot be empty." };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: "Invalid backend URL format." };
  }

  const isLocalhost =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";

  if (parsed.protocol === "https:") {
    return {
      valid: true,
      normalizedUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ""),
      isLocalhost
    };
  }

  if (parsed.protocol === "http:" && isLocalhost) {
    return {
      valid: true,
      normalizedUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ""),
      isLocalhost: true,
      devWarning: "Using HTTP on localhost (development mode only)."
    };
  }

  return {
    valid: false,
    error: "HTTPS is required for non-localhost backend communication."
  };
}

/**
 * Performs an HTTP/HTTPS JSON request with timeout and safe error handling.
 * Auth tokens (if configured at runtime) are attached to Authorization header
 * and NEVER logged to console.
 */
async function requestJson(endpoint, { method = "GET", body = null, idempotencyKey = null } = {}) {
  const settings = await getStateSlice(
    STORAGE_KEYS.SETTINGS,
    createDefaultSettings
  );

  if (settings.demoMode) {
    return { ok: false, skipped: true, reason: "demo_mode" };
  }

  const urlCheck = validateApiBaseUrl(settings.apiBaseUrl);
  if (!urlCheck.valid) {
    return { ok: false, permanent: true, error: urlCheck.error };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, transient: true, error: "Browser is offline." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers = {
    Accept: "application/json"
  };

  if (body !== null) {
    headers["Content-Type"] = "application/json";
  }

  if (idempotencyKey) {
    headers["X-Idempotency-Key"] = idempotencyKey;
  }

  // Token is read only from user-configured storage if provided; never logged.
  if (settings.authToken) {
    headers.Authorization = `Bearer ${settings.authToken}`;
  }

  try {
    const response = await fetch(`${urlCheck.normalizedUrl}${endpoint}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    if (!response.ok) {
      const isRetryable = response.status >= 500 || response.status === 429 || response.status === 408;
      return {
        ok: false,
        status: response.status,
        transient: isRetryable,
        permanent: !isRetryable,
        error: `Backend returned HTTP ${response.status}`
      };
    }

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : null;

    await updateSyncStatus({
      connectionStatus: "connected",
      lastSyncAt: Date.now(),
      lastError: null
    });

    return { ok: true, status: response.status, data };
  } catch (error) {
    const isTimeout = error?.name === "AbortError";
    const message = isTimeout
      ? "Backend request timed out."
      : "Backend unreachable or network error.";
    await updateSyncStatus({
      connectionStatus: "disconnected",
      lastError: message
    });
    return { ok: false, transient: true, error: message };
  } finally {
    clearTimeout(timer);
  }
}

async function updateSyncStatus(patch) {
  return runSerialized(async () => {
    const current = await getStateSlice(STORAGE_KEYS.SYNC, createDefaultSync);
    const updated = { ...current, ...patch };
    await setStateSlice(STORAGE_KEYS.SYNC, updated);
    return updated;
  });
}

/**
 * Enqueues a failed POST payload safely with an idempotencyKey so retries never
 * produce duplicate backend records.
 */
export async function enqueuePendingSync({ endpoint, method = "POST", payload, idempotencyKey }) {
  return runSerialized(async () => {
    const sync = await getStateSlice(STORAGE_KEYS.SYNC, createDefaultSync);

    if ((sync.processedIdempotencyKeys || []).includes(idempotencyKey)) {
      return { queued: false, reason: "already_processed" };
    }

    const alreadyQueued = (sync.pendingQueue || []).some(
      (item) => item.idempotencyKey === idempotencyKey
    );
    if (alreadyQueued) {
      return { queued: false, reason: "already_queued" };
    }

    const nextQueue = [
      ...(sync.pendingQueue || []),
      {
        idempotencyKey,
        endpoint,
        method,
        payload,
        attempts: 1,
        createdAt: Date.now(),
        lastError: null
      }
    ];

    if (nextQueue.length > MAX_PENDING_QUEUE) {
      nextQueue.splice(0, nextQueue.length - MAX_PENDING_QUEUE);
    }

    await setStateSlice(STORAGE_KEYS.SYNC, {
      ...sync,
      pendingQueue: nextQueue
    });

    return { queued: true, queueLength: nextQueue.length };
  });
}

async function markIdempotencyProcessed(idempotencyKey) {
  if (!idempotencyKey) return;
  await runSerialized(async () => {
    const sync = await getStateSlice(STORAGE_KEYS.SYNC, createDefaultSync);
    const keys = Array.from(
      new Set([...(sync.processedIdempotencyKeys || []), idempotencyKey])
    );
    if (keys.length > MAX_PROCESSED_KEYS) {
      keys.splice(0, keys.length - MAX_PROCESSED_KEYS);
    }
    await setStateSlice(STORAGE_KEYS.SYNC, {
      ...sync,
      processedIdempotencyKeys: keys
    });
  });
}

/**
 * Sends a POST event or queues it automatically if backend is offline/failing.
 */
async function postWithSafeRetry({ endpoint, payload, idempotencyKey }) {
  const sync = await getStateSlice(STORAGE_KEYS.SYNC, createDefaultSync);
  if ((sync.processedIdempotencyKeys || []).includes(idempotencyKey)) {
    return { ok: true, deduplicated: true };
  }

  const result = await requestJson(endpoint, {
    method: "POST",
    body: payload,
    idempotencyKey
  });

  if (result.ok) {
    await markIdempotencyProcessed(idempotencyKey);
    return result;
  }

  if (result.skipped) {
    return result;
  }

  if (result.transient) {
    await enqueuePendingSync({ endpoint, method: "POST", payload, idempotencyKey });
  }

  return result;
}

/**
 * Retries queued items safely when connectivity returns or periodic alarm fires.
 */
export async function flushPendingSyncQueue() {
  const settings = await getStateSlice(
    STORAGE_KEYS.SETTINGS,
    createDefaultSettings
  );
  if (settings.demoMode) {
    await updateSyncStatus({ connectionStatus: "demo", lastError: null });
    return { flushed: 0, remaining: 0, mode: "demo" };
  }

  const sync = await getStateSlice(STORAGE_KEYS.SYNC, createDefaultSync);
  const queue = [...(sync.pendingQueue || [])];
  if (queue.length === 0) {
    return { flushed: 0, remaining: 0 };
  }

  const remaining = [];
  let flushed = 0;

  for (const item of queue) {
    if ((sync.processedIdempotencyKeys || []).includes(item.idempotencyKey)) {
      continue;
    }

    const res = await requestJson(item.endpoint, {
      method: item.method || "POST",
      body: item.payload,
      idempotencyKey: item.idempotencyKey
    });

    if (res.ok) {
      flushed++;
      await markIdempotencyProcessed(item.idempotencyKey);
    } else if (res.transient && item.attempts < MAX_RETRY_ATTEMPTS) {
      remaining.push({
        ...item,
        attempts: item.attempts + 1,
        lastError: res.error
      });
    } else if (!res.permanent) {
      remaining.push({
        ...item,
        attempts: item.attempts + 1,
        lastError: res.error
      });
    }
  }

  await updateSyncStatus({ pendingQueue: remaining });
  return { flushed, remaining: remaining.length };
}

/* ---------- Proposed Backend API Contract Methods (Pending Team Confirmation) ---------- */

export async function fetchActiveSessionFromBackend() {
  return requestJson("/api/sessions/active", { method: "GET" });
}

export async function fetchRulesFromBackend() {
  return requestJson("/api/rules", { method: "GET" });
}

export async function sendSessionStartEvent(session) {
  const idempotencyKey = `session-start:${session.id}`;
  return postWithSafeRetry({
    endpoint: "/api/sessions/start",
    idempotencyKey,
    payload: {
      sessionId: session.id,
      name: session.name,
      durationSeconds: session.durationSeconds,
      startedAt: session.startedAt,
      endsAt: session.endsAt
    }
  });
}

export async function sendUsageSummary(usage, session) {
  const unsyncedIntervals = (usage.intervals || []).filter(
    (entry) => !entry.synced
  );
  if (unsyncedIntervals.length === 0) {
    return { ok: true, empty: true };
  }

  const batchSignature = `${unsyncedIntervals[0].id}__${
    unsyncedIntervals[unsyncedIntervals.length - 1].id
  }`;
  const idempotencyKey = `usage:${batchSignature}`;

  const payload = {
    sessionId: session?.id || null,
    dateKey: usage.dateKey,
    totalEligibleMs: usage.totalEligibleMs,
    // Privacy-first: send only domain-level aggregates and timestamps, never page content.
    intervals: unsyncedIntervals.map((entry) => ({
      intervalId: entry.id,
      domain: entry.domain,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      durationMs: entry.durationMs
    }))
  };

  return postWithSafeRetry({
    endpoint: "/api/usage",
    idempotencyKey,
    payload
  });
}

export async function sendSessionEndEvent(session, totalSessionEligibleMs) {
  const idempotencyKey = `session-end:${session.id}`;
  return postWithSafeRetry({
    endpoint: "/api/sessions/end",
    idempotencyKey,
    payload: {
      sessionId: session.id,
      name: session.name,
      startedAt: session.startedAt,
      completedAt: session.completedAt || Date.now(),
      eligibleBrowsingMs: totalSessionEligibleMs
    }
  });
}
