/**
 * FocusNet - rules.js
 * -------------------
 * Implements Module 5 (Website Blocking) and Module 6 (URL-Level Filtering)
 * using Chrome's Manifest V3 chrome.declarativeNetRequest API.
 *
 * Key Concepts:
 * 1. Domain matching uses `requestDomains` (not substring text matching), so
 *    blocking `instagram.com` blocks `instagram.com` and `www.instagram.com`,
 *    without accidentally blocking `myinstagram.com` or `?q=instagram.com`.
 * 2. URL-pattern matching uses `urlFilter` with anchored domain+path syntax
 *    (`||youtube.com/shorts/`), rejecting unsafe global wildcards like `*`.
 * 3. Priorities resolve conflicts deterministically:
 *    - Priority 10: Base domain block
 *    - Priority 20: Base URL-pattern block
 *    - Priority 100: Base domain/URL allowlist
 *    - Priority 200: Active session override (allow or block)
 */

import {
  STORAGE_KEYS,
  createDefaultRules,
  getStateSlice,
  runSerialized,
  setStateSlice
} from "./storage.js";

export const RULE_ID_MIN = 1000;
export const RULE_ID_MAX = 9999;

const SUBRESOURCE_TYPES = [
  "sub_frame",
  "xmlhttprequest",
  "media",
  "websocket",
  "other"
];

const ALL_FILTERED_RESOURCE_TYPES = ["main_frame", ...SUBRESOURCE_TYPES];

const DOMAIN_REGEX =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/**
 * Validates and normalizes a domain string (e.g. "https://www.Instagram.com/feed"
 * -> "instagram.com", while keeping intentional subdomains like "developer.chrome.com").
 */
export function normalizeDomain(rawInput) {
  if (!rawInput || typeof rawInput !== "string") {
    return { valid: false, error: "Domain cannot be empty." };
  }

  let candidate = rawInput.trim().toLowerCase();
  if (!candidate) {
    return { valid: false, error: "Domain cannot be empty." };
  }

  if (candidate.includes("*") || /\s/.test(candidate)) {
    return {
      valid: false,
      error: "Wildcards and spaces are not allowed in domain rules."
    };
  }

  // Strip protocol if user pasted a full URL.
  if (candidate.includes("://")) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.hostname.toLowerCase();
    } catch {
      return { valid: false, error: "Invalid domain or URL format." };
    }
  } else {
    // Strip path/query/port if user typed e.g. "instagram.com/explore".
    candidate = candidate.split("/")[0].split("?")[0].split("#")[0].split(":")[0];
  }

  if (candidate.startsWith("www.")) {
    candidate = candidate.slice(4);
  }

  if (!DOMAIN_REGEX.test(candidate)) {
    return {
      valid: false,
      error: `Invalid domain "${rawInput}". Example: instagram.com`
    };
  }

  return { valid: true, domain: candidate };
}

/**
 * Validates and normalizes a URL pattern for URL-level filtering.
 * Examples: "youtube.com/shorts/", "https://www.reddit.com/r/memes"
 * Rejects bare domains without paths (use domain rules for those) and unsafe wildcards.
 */
export function normalizeUrlPattern(rawInput) {
  if (!rawInput || typeof rawInput !== "string") {
    return { valid: false, error: "URL pattern cannot be empty." };
  }

  let candidate = rawInput.trim();
  if (!candidate) {
    return { valid: false, error: "URL pattern cannot be empty." };
  }

  if (candidate.includes("*") || /\s/.test(candidate)) {
    return {
      valid: false,
      error: "Unsafe wildcards (*) and spaces are not allowed in URL rules."
    };
  }

  const withScheme = candidate.includes("://")
    ? candidate
    : `https://${candidate}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return {
      valid: false,
      error: `Invalid URL pattern "${rawInput}". Example: youtube.com/shorts/`
    };
  }

  let host = parsed.hostname.toLowerCase();
  if (host.startsWith("www.")) {
    host = host.slice(4);
  }

  if (!DOMAIN_REGEX.test(host)) {
    return {
      valid: false,
      error: `Invalid host in URL pattern "${rawInput}".`
    };
  }

  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  if (!pathAndQuery || pathAndQuery === "/") {
    return {
      valid: false,
      error:
        "URL pattern must include a path (e.g. youtube.com/shorts/). Use a domain rule for whole sites."
    };
  }

  return {
    valid: true,
    pattern: `${host}${pathAndQuery}`
  };
}

/**
 * Deduplicates lists and detects domain overlaps between allowlist and blocklist.
 */
export function sanitizeRuleCollections(rulesState) {
  const allowSet = new Set();
  for (const item of rulesState.allowlist || []) {
    const res = normalizeDomain(item);
    if (res.valid) allowSet.add(res.domain);
  }

  const blockSet = new Set();
  for (const item of rulesState.blocklist || []) {
    const res = normalizeDomain(item);
    if (res.valid) blockSet.add(res.domain);
  }

  const conflicts = [...blockSet].filter((domain) => allowSet.has(domain));

  const seenUrlKeys = new Set();
  const cleanUrlRules = [];
  for (const rule of rulesState.urlRules || []) {
    const norm = normalizeUrlPattern(rule?.pattern);
    if (!norm.valid) continue;
    const action = rule.action === "allow" ? "allow" : "block";
    const scope = rule.scope === "session" ? "session" : "global";
    const key = `${action}:${scope}:${norm.pattern}`;
    if (seenUrlKeys.has(key)) continue;
    seenUrlKeys.add(key);
    cleanUrlRules.push({
      id: rule.id || `url-${cleanUrlRules.length + 1}`,
      pattern: norm.pattern,
      action,
      scope,
      enabled: rule.enabled !== false
    });
  }

  const overrideAllowSet = new Set();
  for (const item of rulesState.sessionOverrides?.allow || []) {
    const res = normalizeDomain(item);
    if (res.valid) overrideAllowSet.add(res.domain);
  }

  const overrideBlockSet = new Set();
  for (const item of rulesState.sessionOverrides?.block || []) {
    const res = normalizeDomain(item);
    if (res.valid) overrideBlockSet.add(res.domain);
  }

  return {
    allowlist: [...allowSet],
    blocklist: [...blockSet],
    urlRules: cleanUrlRules,
    sessionOverrides: {
      allow: [...overrideAllowSet],
      block: [...overrideBlockSet]
    },
    conflicts
  };
}

/**
 * Builds Chrome declarativeNetRequest dynamic rule objects from FocusNet rules.
 * Every rule receives a unique integer ID inside [RULE_ID_MIN, RULE_ID_MAX].
 */
export function buildDeclarativeNetRules(rulesState) {
  const sanitized = sanitizeRuleCollections(rulesState);
  const dnrRules = [];
  let nextId = RULE_ID_MIN;

  const pushBlockPair = (conditionBase, priority, targetType, targetLabel) => {
    const redirectPath = `/blocked.html?type=${encodeURIComponent(
      targetType
    )}&target=${encodeURIComponent(targetLabel)}`;

    // 1) Redirect full page navigations (main_frame) to FocusNet's study reminder page.
    dnrRules.push({
      id: nextId++,
      priority,
      action: {
        type: "redirect",
        redirect: { extensionPath: redirectPath }
      },
      condition: {
        ...conditionBase,
        resourceTypes: ["main_frame"]
      }
    });

    // 2) Block embedded frames & background network requests directly.
    dnrRules.push({
      id: nextId++,
      priority,
      action: { type: "block" },
      condition: {
        ...conditionBase,
        resourceTypes: SUBRESOURCE_TYPES
      }
    });
  };

  // Base blocklist domains (Priority 10)
  for (const domain of sanitized.blocklist) {
    pushBlockPair({ requestDomains: [domain] }, 10, "domain", domain);
  }

  // Base allowlist domains (Priority 100 - overrides base blocklist)
  for (const domain of sanitized.allowlist) {
    dnrRules.push({
      id: nextId++,
      priority: 100,
      action: { type: "allow" },
      condition: {
        requestDomains: [domain],
        resourceTypes: ALL_FILTERED_RESOURCE_TYPES
      }
    });
  }

  // URL-pattern rules (Priority 20 for block, 110 for allow, 210 if session-scoped)
  for (const rule of sanitized.urlRules) {
    if (!rule.enabled) continue;
    const urlFilter = `||${rule.pattern}`;
    if (rule.action === "allow") {
      dnrRules.push({
        id: nextId++,
        priority: rule.scope === "session" ? 210 : 110,
        action: { type: "allow" },
        condition: {
          urlFilter,
          resourceTypes: ALL_FILTERED_RESOURCE_TYPES
        }
      });
    } else {
      pushBlockPair(
        { urlFilter },
        rule.scope === "session" ? 205 : 20,
        "url",
        rule.pattern
      );
    }
  }

  // Session-specific domain overrides (Priority 200)
  for (const domain of sanitized.sessionOverrides.block) {
    pushBlockPair({ requestDomains: [domain] }, 200, "session-domain", domain);
  }

  for (const domain of sanitized.sessionOverrides.allow) {
    dnrRules.push({
      id: nextId++,
      priority: 220,
      action: { type: "allow" },
      condition: {
        requestDomains: [domain],
        resourceTypes: ALL_FILTERED_RESOURCE_TYPES
      }
    });
  }

  return { dnrRules, sanitized };
}

/**
 * Installs active blocking rules into Chrome's declarativeNetRequest engine.
 */
export async function applyBlockingRules() {
  return runSerialized(async () => {
    const currentRulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );
    const { dnrRules, sanitized } = buildDeclarativeNetRules(currentRulesState);

    const existingDynamic =
      await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingDynamic
      .map((r) => r.id)
      .filter((id) => id >= RULE_ID_MIN && id <= RULE_ID_MAX);

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: dnrRules
    });

    const updatedState = {
      ...currentRulesState,
      allowlist: sanitized.allowlist,
      blocklist: sanitized.blocklist,
      urlRules: sanitized.urlRules,
      sessionOverrides: sanitized.sessionOverrides,
      activeRuleCount: dnrRules.length,
      blockingEnabled: dnrRules.length > 0
    };

    await setStateSlice(STORAGE_KEYS.RULES, updatedState);
    return {
      activeRuleCount: dnrRules.length,
      conflicts: sanitized.conflicts
    };
  });
}

/**
 * Removes all FocusNet dynamic blocking rules when a study session ends.
 */
export async function clearBlockingRules({ clearSessionOverrides = true } = {}) {
  return runSerialized(async () => {
    const currentRulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );

    const existingDynamic =
      await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingDynamic
      .map((r) => r.id)
      .filter((id) => id >= RULE_ID_MIN && id <= RULE_ID_MAX);

    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds,
        addRules: []
      });
    }

    const updatedState = {
      ...currentRulesState,
      urlRules: clearSessionOverrides
        ? (currentRulesState.urlRules || []).filter(
            (r) => r.scope !== "session"
          )
        : currentRulesState.urlRules,
      sessionOverrides: clearSessionOverrides
        ? { allow: [], block: [] }
        : currentRulesState.sessionOverrides,
      activeRuleCount: 0,
      blockingEnabled: false
    };

    await setStateSlice(STORAGE_KEYS.RULES, updatedState);
    return updatedState;
  });
}

export async function addDomainRule(listType, rawDomain, isSessionActive = false) {
  const normalized = normalizeDomain(rawDomain);
  if (!normalized.valid) {
    return { ok: false, error: normalized.error };
  }

  await runSerialized(async () => {
    const rulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );
    const targetKey = listType === "allow" ? "allowlist" : "blocklist";
    const updatedList = Array.from(
      new Set([...(rulesState[targetKey] || []), normalized.domain])
    );

    await setStateSlice(STORAGE_KEYS.RULES, {
      ...rulesState,
      [targetKey]: updatedList
    });
  });

  if (isSessionActive) {
    await applyBlockingRules();
  }
  return { ok: true, domain: normalized.domain };
}

export async function removeDomainRule(
  listType,
  domain,
  isSessionActive = false
) {
  await runSerialized(async () => {
    const rulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );
    const targetKey = listType === "allow" ? "allowlist" : "blocklist";
    const updatedList = (rulesState[targetKey] || []).filter(
      (item) => item !== domain
    );

    await setStateSlice(STORAGE_KEYS.RULES, {
      ...rulesState,
      [targetKey]: updatedList
    });
  });

  if (isSessionActive) {
    await applyBlockingRules();
  }
  return { ok: true };
}

export async function addUrlPatternRule(
  { pattern, action = "block", scope = "global" },
  isSessionActive = false
) {
  const normalized = normalizeUrlPattern(pattern);
  if (!normalized.valid) {
    return { ok: false, error: normalized.error };
  }

  const newRule = {
    id: `url-${Date.now()}`,
    pattern: normalized.pattern,
    action: action === "allow" ? "allow" : "block",
    scope: scope === "session" ? "session" : "global",
    enabled: true
  };

  await runSerialized(async () => {
    const rulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );
    await setStateSlice(STORAGE_KEYS.RULES, {
      ...rulesState,
      urlRules: [...(rulesState.urlRules || []), newRule]
    });
  });

  if (isSessionActive) {
    await applyBlockingRules();
  }
  return { ok: true, rule: newRule };
}

export async function removeUrlPatternRule(ruleId, isSessionActive = false) {
  await runSerialized(async () => {
    const rulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );
    await setStateSlice(STORAGE_KEYS.RULES, {
      ...rulesState,
      urlRules: (rulesState.urlRules || []).filter((r) => r.id !== ruleId)
    });
  });

  if (isSessionActive) {
    await applyBlockingRules();
  }
  return { ok: true };
}

export async function applyBackendRulesPayload(payload, isSessionActive = false) {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Invalid backend rules payload." };
  }

  await runSerialized(async () => {
    const current = await getStateSlice(STORAGE_KEYS.RULES, createDefaultRules);
    const merged = {
      ...current,
      allowlist: Array.isArray(payload.allowlist)
        ? payload.allowlist
        : current.allowlist,
      blocklist: Array.isArray(payload.blocklist)
        ? payload.blocklist
        : current.blocklist,
      urlRules: Array.isArray(payload.urlRules)
        ? payload.urlRules
        : current.urlRules,
      sessionOverrides:
        payload.sessionOverrides && typeof payload.sessionOverrides === "object"
          ? {
              allow: Array.isArray(payload.sessionOverrides.allow)
                ? payload.sessionOverrides.allow
                : [],
              block: Array.isArray(payload.sessionOverrides.block)
                ? payload.sessionOverrides.block
                : []
            }
          : current.sessionOverrides
    };

    const sanitized = sanitizeRuleCollections(merged);
    await setStateSlice(STORAGE_KEYS.RULES, {
      ...merged,
      allowlist: sanitized.allowlist,
      blocklist: sanitized.blocklist,
      urlRules: sanitized.urlRules,
      sessionOverrides: sanitized.sessionOverrides
    });
  });

  if (isSessionActive) {
    await applyBlockingRules();
  }
  return { ok: true };
}

export async function recordBlockedAttempt({ target, ruleType }) {
  return runSerialized(async () => {
    const rulesState = await getStateSlice(
      STORAGE_KEYS.RULES,
      createDefaultRules
    );
    const nextState = {
      ...rulesState,
      blockedAttempts: (rulesState.blockedAttempts || 0) + 1,
      lastBlocked: {
        target: target || "restricted site",
        ruleType: ruleType || "domain",
        timestamp: Date.now()
      }
    };
    await setStateSlice(STORAGE_KEYS.RULES, nextState);
    return nextState;
  });
}
