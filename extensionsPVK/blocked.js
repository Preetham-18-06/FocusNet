/**
 * FocusNet - blocked.js
 * ---------------------
 * Runs on FocusNet's blocked.html reminder page when declarativeNetRequest
 * redirects a distracting main-frame navigation during an active study session.
 */

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const ruleType = params.get("type") || "domain";
  const target = params.get("target") || "restricted destination";

  const targetEl = document.getElementById("blockedTarget");
  const sessionEl = document.getElementById("sessionInfo");
  const goBackBtn = document.getElementById("goBackBtn");

  targetEl.textContent =
    ruleType === "url"
      ? `Blocked URL Pattern: ${target}`
      : `Blocked Domain: ${target}`;

  // Ask background service worker to record the blocked attempt and return session info.
  chrome.runtime.sendMessage(
    {
      type: "RECORD_BLOCKED_ATTEMPT",
      target,
      ruleType
    },
    (response) => {
      if (chrome.runtime.lastError || !response) {
        sessionEl.textContent = "Study session active";
        return;
      }
      if (response.sessionName) {
        sessionEl.textContent = `Active Session: ${response.sessionName} • Total Blocked Attempts: ${response.blockedAttempts ?? 1}`;
      }
    }
  );

  goBackBtn.addEventListener("click", () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.close();
    }
  });
});
