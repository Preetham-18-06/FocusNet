# FocusNet – Smart Study Internet Manager (Chrome Extension)

**Project Type:** 5th Semester CSE Mini Project  
**Component:** Member 2 – Chrome Extension Development & Computer Networks  
**Platform:** Google Chrome (Manifest V3)

---

## 1. Project Overview

FocusNet is a Chrome Manifest V3 extension designed to help students manage study sessions inside the browser by:

1. Monitoring the active browser tab and window focus reliably across multiple windows.
2. Measuring **eligible active browsing time** per domain using timestamp intervals (without pretending to measure cognitive attention).
3. Managing study sessions (Start, Pause, Resume, Break, End) with persistence across service worker suspension and browser restarts.
4. Enforcing browser-level website blocking and URL-pattern filtering during active study sessions using `chrome.declarativeNetRequest`.
5. Communicating securely over **HTTPS** with a FastAPI backend (with a built-in **Local Demo Mode** for testing without a backend).

---

## 2. Folder Structure

```text
FocusNet/
├── manifest.json         # Manifest V3 configuration, permissions, service worker & icons
├── background.js         # Service worker: registers Chrome listeners & message router
├── storage.js            # Persistent chrome.storage.local wrapper & serialized updates
├── tracker.js            # Active tab/window/idle monitoring & interval time calculation
├── session.js            # Study session lifecycle, alarms, breaks & startup recovery
├── rules.js              # Domain & URL-pattern filtering via declarativeNetRequest
├── api.js                # HTTPS FastAPI client, retry queue & idempotency deduplication
├── popup.html            # Extension popup UI markup
├── popup.css             # Clean, responsive CSS (no external frameworks)
├── popup.js              # Popup state rendering, live timer & user controls
├── blocked.html          # Study reminder page shown when a main-frame URL is blocked
├── blocked.js            # Logs blocked attempts & navigates back safely
├── assets/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── tests/
│   └── focusnet.test.mjs # Automated Node.js unit tests with mocked Chrome MV3 APIs
└── README.md             # Setup, architecture, testing checklist & CN documentation
```

---

## 3. Beginner-Friendly Code Walkthrough (For Viva & Review)

### `manifest.json`
- Uses `"manifest_version": 3` and `"type": "module"` for the background service worker.
- **Permissions used (minimal set):**
  - `tabs`: read active tab `url` (hostname only) and `title`.
  - `storage`: persist session, tracking intervals, rules, and sync queue in `chrome.storage.local`.
  - `idle`: detect when the student steps away from the keyboard (`chrome.idle`).
  - `declarativeNetRequest`: block or redirect distracting domains/URLs inside Chrome without reading page contents.
  - `alarms`: wake up the service worker when a study session/break ends or for periodic checkpoints.

### `storage.js`
- `runSerialized(task)`: chains storage updates sequentially so two simultaneous browser events (e.g., tab switch + window focus change) never overwrite each other.
- `clearUsageData()`: privacy control that clears local domain totals and interval history while keeping rules and settings.

### `tracker.js`
- `inspectTabUrl(rawUrl)`: extracts **only** `http:`/`https:` hostnames (`developer.chrome.com`) and ignores internal browser tabs (`chrome://`, `about:`, `chrome-extension://`).
- `evaluateTrackingEligibility(...)`: verifies all 5 conditions before counting time:
  1. Study session status is `"active"`
  2. Chrome window is focused
  3. Active tab is an eligible web page
  4. User idle state is `"active"`
  5. Tracking is not manually paused and not on break
- `syncTrackingState(now)` & `finalizeOpenInterval(...)`: closes any open interval using `Date.now() - intervalStartedAt`, prevents duplicate intervals via unique IDs (`sessionId:domain:startMs`), and opens a new interval if still eligible.

### `session.js`
- `startSession`, `pauseSession`, `resumeSession`, `startBreak`, `endSession`: manage session timestamps and schedule `chrome.alarms` so timers still finish accurately if Chrome suspends `background.js`.
- `reconcileSessionOnStartup()`: if Chrome was closed while a session expired, finalizes the session at `endsAt` and removes temporary blocking rules.

### `rules.js`
- `normalizeDomain` & `normalizeUrlPattern`: validates user input and rejects unsafe wildcards (`*`).
- `buildDeclarativeNetRules`:
  - Uses `requestDomains` for exact domain + subdomain matching (blocking `instagram.com` will **not** accidentally block `myinstagram.com`).
  - Uses `urlFilter: "||host/path"` for URL-level rules (e.g. `youtube.com/shorts/`).
  - Resolves conflicts via priority: Base Block (`10`) < URL Block (`20`) < Allowlist (`100`) < Session Overrides (`200+`).
- `applyBlockingRules()` / `clearBlockingRules()`: activates rules when a session starts and deletes temporary dynamic rules when it ends.

### `api.js`
- `validateApiBaseUrl`: enforces `https://` for production servers; allows `http://localhost` / `http://127.0.0.1` only for local FastAPI development.
- `postWithSafeRetry` & `flushPendingSyncQueue`: attaches `X-Idempotency-Key` headers and queues failed `POST` requests locally so offline periods never lose or duplicate usage summaries.

---

## 4. Installation Instructions (Google Chrome)

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select the folder `C:\Users\Admin\Documents\FocusNet`.
4. Pin **FocusNet** from the Chrome Extensions toolbar icon for easy access.
5. Click the FocusNet icon to open the popup (Local Demo Mode is enabled by default).

---

## 5. Computer Networks Documentation

### 5.1 Scope Clarification (Browser Layer vs. Network Layer)
**Important:** FocusNet operates strictly inside the **Google Chrome browser** at the Application/Request layer using Chrome's extension APIs (`chrome.declarativeNetRequest`, `chrome.tabs`, `fetch`).  
It is **not** a router-level firewall, packet sniffer, DNS sinkhole, or device-wide OS blocker. Other browsers (Edge, Firefox) or mobile/desktop apps outside Chrome are unaffected.

### 5.2 Client–Server Architecture
- **Client:** The FocusNet Chrome Extension (Popup UI + Background Service Worker) running on the student's machine.
- **Server:** The team's FastAPI backend (and database), serving study session schedules, allow/block rule lists, and receiving aggregated usage summaries.

### 5.3 HTTP and HTTPS Communication
- Production API communication uses **HTTPS** (HTTP over TLS), encrypting request paths, headers (including Bearer authentication tokens), and JSON payloads in transit to prevent eavesdropping or tampering on campus/public Wi-Fi.
- Plain `http://` is permitted **only** for loopback addresses (`localhost` / `127.0.0.1`) during local development.

### 5.4 Domain Names and DNS
- Users configure human-readable domain names (e.g., `instagram.com`, `developer.chrome.com`).
- When Chrome initiates an HTTP/HTTPS request, Chrome normally resolves the domain name to an IP address via **DNS** before opening a TCP/QUIC connection.
- Because `declarativeNetRequest` evaluates rules *before* the network request leaves the browser, blocked requests are cancelled or redirected locally before transmitting page data to the remote server.

### 5.5 URL Structure and URL Matching
A standard URL follows: `scheme://host:port/path?query#fragment` (e.g., `https://www.youtube.com/shorts/abc123?feature=share`).
- **Domain-level rules** match only the `host` portion (`requestDomains: ["instagram.com"]`), preventing false positives on URLs like `https://example.com/?ref=instagram.com`.
- **URL-level rules** match `host + path` using anchored DNR filter syntax (`||youtube.com/shorts/`), allowing `youtube.com/watch?v=...` while blocking `youtube.com/shorts/...`.

### 5.6 Browser-Level Request Filtering & Chrome Declarative Net Request
- In Manifest V3, extensions no longer intercept raw request bodies synchronously via blocking `webRequest` (for performance and privacy).
- Instead, FocusNet registers declarative rule objects (`id`, `priority`, `condition`, `action`) inside Chrome's native C++ network stack via `chrome.declarativeNetRequest.updateDynamicRules`.
- Chrome evaluates each outgoing browser request (`main_frame`, `sub_frame`, `xmlhttprequest`, `media`, `websocket`, `other`) directly against those rules.

### 5.7 API Communication & Proposed Contracts
FocusNet's `api.js` prepares JSON-over-HTTPS calls (pending final confirmation with the backend member):
- `GET /api/sessions/active` – fetch scheduled/active study session.
- `GET /api/rules` – fetch allowlist, blocklist, and URL-pattern rules.
- `POST /api/sessions/start` – notify backend of session start.
- `POST /api/usage` – upload domain-level eligible browsing intervals.
- `POST /api/sessions/end` – notify backend of session completion.

### 5.8 Data Synchronization & Idempotency
- Network links can drop at any time. FocusNet stores completed browsing intervals in `chrome.storage.local` first, then sends them in batches.
- Each `POST` request carries a deterministic `idempotencyKey` (`X-Idempotency-Key` header) so if a retry occurs after a timeout, the backend can safely ignore duplicates.

### 5.9 Network Error Handling
- Uses `AbortController` timeouts (8 seconds) so hung connections never stall the service worker.
- Checks `navigator.onLine` and HTTP status codes:
  - `5xx` / `429` / `408` / network timeout -> transient error -> queued in `pendingQueue` and retried via `chrome.alarms`.
  - `4xx` validation/auth errors -> logged safely without infinite retry loops.

### 5.10 Privacy & Secure Communication
- Never reads or transmits webpage HTML/DOM content or form inputs.
- Never stores full URLs or query parameters in browsing-time logs (stores only `hostname` and interval timestamps).
- Never hardcodes credentials or logs authentication tokens in `console.log`.

---

## 6. Testing Checklist

### Automated Unit Tests (`node --test tests/focusnet.test.mjs`)
Run locally with Node.js (mocking Chrome MV3 APIs):

| # | Test Case | Status | Verification Method |
|---|-----------|--------|---------------------|
| 1 | Extension manifest & file structure valid | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 2 | URL inspection skips `chrome://` & keeps hostname only | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 3 | Domain & URL rule validation, priorities & conflict resolution | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 4 | Time tracking across domain switches & window focus loss | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 5 | Duplicate interval prevention | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 6 | Session pause, resume, end & rule cleanup | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 7 | Startup reconciliation of expired sessions | **Executed & Passed** | `tests/focusnet.test.mjs` |
| 8 | HTTPS validation, offline retry queue & sync deduplication | **Executed & Passed** | `tests/focusnet.test.mjs` |

### Manual Browser Testing Checklist (Perform in Google Chrome)
*(Do not mark passed until executed interactively in Chrome.)*

1. **Extension Loads Successfully:** Open `chrome://extensions`, load unpacked `C:\Users\Admin\Documents\FocusNet`, verify zero Errors badge.
2. **Active Tab Detection:** Open Service Worker DevTools (`Inspect views: service worker`), switch tabs, verify `Active Tab Changed!` and domain logs appear.
3. **Start Session (Demo Mode):** Open FocusNet popup -> select `2 min (Quick Test)` -> click **Start Session** -> verify countdown starts and status shows `Tracking`.
4. **Domain Time Separation:** Browse `developer.chrome.com` for ~10s, switch to `stackoverflow.com` for ~10s -> reopen popup -> verify both domains appear separately under **Today's Breakdown by Domain**.
5. **Window Focus Loss:** While session is active, click onto Windows Desktop or another app for 10s -> return to Chrome -> verify time did not increase during unfocused period.
6. **Idle Detection:** Leave Chrome untouched for 60s (or set Idle Threshold to `15`s in Backend & Privacy tab) -> verify status switches to `Idle` and resumes to `Tracking` on mouse/keyboard activity.
7. **Tab Closing:** Close the active tab -> verify extension switches cleanly to the newly active tab without errors.
8. **Blocked Domain:** During active session, visit `https://instagram.com` -> verify redirect to `blocked.html` and **Blocked Attempts** counter increments.
9. **Allowed Domain:** Visit `https://google.com` and `https://developer.chrome.com` -> verify pages load normally.
10. **Subdomain Non-Collision:** Add `example.com` to blocklist -> verify `notexample.com` is not blocked.
11. **URL-Level Filtering:** Visit `https://www.youtube.com/shorts/` directly (or reload on a Shorts URL) -> verify redirect to `blocked.html`, while `https://www.youtube.com/` loads normally.
12. **Rules Removed on End:** Click **End Session** -> verify **Website Blocking** shows `Disabled (0 rules)` and `instagram.com` loads again.
13. **Service Worker Restart Survival:** Start a session, browse for 15s, go to `chrome://serviceworker-internals` and click **Stop** on FocusNet's worker, browse another tab, reopen popup -> verify accumulated time is preserved.
14. **Backend Error Handling:** Uncheck Local Demo Mode, enter `http://localhost:8000` (with no server running), click **Sync Now** -> verify badge shows `Disconnected` without crashing the extension.

---

## 7. Known Limitations & Pending Items

1. **Single-Page Application (SPA) Navigation:** When a user is already on `youtube.com` and clicks a Shorts link internally, YouTube changes the URL via JavaScript (`history.pushState`) without firing a new `main_frame` HTTP request. `chrome.declarativeNetRequest` blocks direct loads/reloads and sub-requests to `/shorts/`, whereas client-side SPA transitions require a page reload (or an optional future `tabs.onUpdated` redirect check if strictly required).
2. **Live FastAPI Backend Integration:** Pending confirmation from the backend teammate on:
   - Exact deployed HTTPS base URL
   - Final JSON schema for sessions, rules, and usage endpoints
   - Authentication mechanism (JWT Bearer token vs. session cookie / API key)
3. **Manual Chrome Verification & Screenshots:** Live browser screenshots and the manual Chrome checklist items above await interactive execution in Chrome.
