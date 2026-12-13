import { analytics, dayPatterns, navigation, recommendations } from "./data.js";
import { store } from "./store.js";

const app = document.querySelector("#app");
const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  chart: '<path d="M4 19V5m0 14h17"/><path d="m7 15 4-4 3 2 6-7"/>',
  sparkles: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.8 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.8-1l-1.7.7-1.4-2.4L7.1 15a8 8 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.8-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.8 1l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1 0 2Z"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  play: '<path d="m8 5 12 7-12 7V5Z"/>',
  pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M5 20h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  edit: '<path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/>',
  trash: '<path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
};

const icon = (name, size = 20) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name] || iconPaths.sparkles}</svg>`;
const safe = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const statusClass = (status) => status === "active" ? "status-active" : status === "paused" ? "status-paused" : "status-done";
const readable = (value) => value.charAt(0).toUpperCase() + value.slice(1);

function sidebar(state) {
  return `<aside class="sidebar" id="sidebar">
    <a class="brand" href="#" data-page="dashboard" aria-label="FocusNet home"><span class="brand-mark">f<span>.</span></span><span class="brand-name">focus<span>net</span></span></a>
    <div class="workspace-label">YOUR WORKSPACE</div>
    <nav class="main-nav" aria-label="Main navigation">
      ${navigation.map((item) => `<button class="nav-link ${state.page === item.id ? "selected" : ""}" data-page="${item.id}" ${state.page === item.id ? 'aria-current="page"' : ""}>${icon(item.icon)}<span>${item.label}</span>${item.id === "activity" && !state.extensionConnected ? '<i class="nav-dot"></i>' : ""}</button>`).join("")}
    </nav>
    <div class="sidebar-bottom">
      <div class="extension-mini"><span class="connection-dot disconnected"></span><span><strong>Extension</strong><small>Not connected</small></span><button class="icon-button mini-settings" data-page="settings" aria-label="Extension settings">${icon("settings", 17)}</button></div>
      <button class="profile-button" data-page="settings"><span class="avatar">${safe(state.profile.initials)}</span><span class="profile-name"><strong>${safe(state.profile.name)}</strong><small>${safe(state.profile.course)}</small></span><span class="profile-more">···</span></button>
    </div>
  </aside>`;
}

function topbar(state, title, description) {
  const date = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(new Date());
  return `<header class="topbar"><button class="icon-button mobile-menu" data-action="menu" aria-label="Open navigation">${icon("menu")}</button><div class="page-heading"><h1>${title}</h1><p>${description}</p></div><div class="topbar-right"><span class="today-date">${date}</span><button class="icon-button notification-button" aria-label="Notifications">${icon("sparkles", 19)}<span></span></button><button class="avatar top-avatar" data-page="settings" aria-label="Open profile settings">${safe(state.profile.initials)}</button></div></header>`;
}

function shell(state, title, subtitle, content) {
  return `${sidebar(state)}<div class="main-shell">${topbar(state, title, subtitle)}<main class="content" id="main-content" tabindex="-1">${content}</main><footer class="footer">A little more focus, one session at a time <span>✦</span></footer></div><div class="mobile-scrim" data-action="menu-close"></div><div id="modal-root"></div>`;
}

function progressRing(percent, label, value, caption) {
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - percent / 100);
  return `<div class="focus-ring" role="img" aria-label="${safe(label)} ${safe(value)}"><svg viewBox="0 0 150 150" aria-hidden="true"><circle class="ring-track" cx="75" cy="75" r="${radius}"/><circle class="ring-value" data-session-ring cx="75" cy="75" r="${radius}" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/></svg><div class="ring-center"><span>${safe(label)}</span><strong data-session-timer>${safe(value)}</strong><small>${safe(caption)}</small></div></div>`;
}

function dashboard(state) {
  const session = state.session;
  const time = `${String(Math.floor(session.remaining / 60)).padStart(2, "0")}:${String(session.remaining % 60).padStart(2, "0")}`;
  const statusLabel = readable(session.status);
  const blockedCount = state.rules.filter((rule) => rule.type === "blocked" && rule.enabled).length;
  const currentAnalytics = analytics.week;
  return `<section class="welcome-row"><div><div class="eyebrow"><span class="eyebrow-sparkle">✦</span> YOUR FOCUS SPACE</div><h2>Hey, ${safe(state.profile.name.split(" ")[0])} <span class="wave">✦</span></h2><p>Small steps add up. Ready to make today count?</p></div><button class="button button-primary" data-action="new-session">${icon("play", 17)} Start study session</button></section>
    <section class="hero-grid">
      <article class="card focus-card"><div class="focus-card-top"><div><div class="card-kicker">YOUR CURRENT SESSION</div><div class="session-title">${safe(session.name || "No session in progress")}</div></div><span class="status-pill ${statusClass(session.status)}"><i></i>${statusLabel}</span></div><div class="focus-main">${progressRing(session.duration ? Math.max(0, Math.round(100 * (session.duration * 60 - session.remaining) / (session.duration * 60))) : 0, "TIME LEFT", time, session.status === "active" ? "Stay in your flow" : session.status === "paused" ? "Take your time" : "Your next focus block awaits") }<div class="focus-details"><div class="mode-label"><span class="mode-icon">${icon("sparkles", 17)}</span><span><small>FOCUS MODE</small><strong>${session.mode === "deep" ? "Deep focus" : "Normal study"}</strong></span></div><div class="focus-divider"></div><div class="mode-label"><span class="mode-icon lavender">${icon("clock", 17)}</span><span><small>SESSION LENGTH</small><strong>${session.duration} minutes</strong></span></div><div class="focus-controls">${session.status === "active" ? `<button class="button button-soft" data-action="toggle-session">${icon("pause", 15)} Pause</button>` : session.status === "paused" ? `<button class="button button-primary" data-action="toggle-session">${icon("play", 15)} Resume</button>` : `<button class="button button-soft" data-action="new-session">${icon("play", 15)} Start a session</button>`}${session.status !== "completed" ? `<button class="button button-quiet" data-action="end-session" aria-label="End current session">${icon("stop", 16)}</button>` : ""}</div></div></div></article>
      <article class="card today-card"><div class="card-heading"><div><div class="card-kicker">YOUR DAY, AT A GLANCE</div><h3>Looking good so far</h3></div><span class="today-icon">${icon("sun", 20)}</span></div><div class="stat-row"><div class="stat-icon mint">${icon("clock", 18)}</div><div class="stat-copy"><span>Study time</span><strong>2h 40m</strong></div><span class="stat-trend">↗ 18%</span></div><div class="stat-row"><div class="stat-icon blue">${icon("globe", 18)}</div><div class="stat-copy"><span>Browsing time</span><strong>4h 18m</strong></div><span class="stat-muted">today</span></div><div class="split-stat"><div class="split-heading"><span>Productive browsing</span><strong>3h 12m</strong></div><div class="split-bar"><span style="width:74%"></span></div><div class="split-legend"><span>3h 12m · 74% productive</span><span>1h 06m · 26% distracting</span></div></div></article>
    </section>
    <section class="dashboard-bottom">
      <article class="card blocked-card"><div class="section-title-row"><div><div class="card-kicker">YOUR GUARDRAILS</div><h3>Blocked websites <span class="count-badge">${blockedCount}</span></h3></div><button class="text-link" data-page="websites">Manage rules ${icon("arrow", 15)}</button></div><p class="card-description">These sites stay out of your way while you focus.</p><div class="blocked-sites">${state.rules.filter((rule) => rule.type === "blocked" && rule.enabled).slice(0, 3).map((rule) => `<div class="blocked-site"><span class="site-favicon ${rule.host.includes("youtube") ? "youtube" : rule.host.includes("instagram") ? "instagram" : "reddit"}">${rule.host.includes("youtube") ? "▶" : rule.host.includes("instagram") ? "◎" : "r"}</span><span><strong>${safe(rule.label)}</strong><small>${safe(rule.host)}</small></span><span class="blocked-label">Blocked</span></div>`).join("") || '<div class="empty-state compact">No active blocked rules yet.</div>'}</div><button class="add-website" data-page="websites">${icon("plus", 16)} Add a website rule</button></article>
      <article class="card week-card"><div class="section-title-row"><div><div class="card-kicker">YOUR MOMENTUM</div><h3>This week</h3></div><button class="icon-button chart-link" data-page="analytics" aria-label="See all analytics">${icon("arrow", 17)}</button></div><div class="week-summary"><strong>${currentAnalytics.total}</strong><span>focused this week <i>↗ 12%</i></span></div>${miniChart(currentAnalytics)}<div class="chart-legend"><span><i class="legend-dot productive"></i>Productive</span><span><i class="legend-dot distracting"></i>Distracting</span></div></article>
    </section>
    <section class="bottom-cta"><span class="cta-icon">${icon("sparkles", 20)}</span><div><strong>Make your next session count</strong><p>A quick 25-minute focus block is a great place to start.</p></div><button class="text-link" data-action="quick-start">Start a quick session ${icon("arrow", 15)}</button></section>`;
}

function miniChart(data) {
  const max = Math.max(...data.productive.map((v, i) => v + data.distracting[i]));
  return `<div class="mini-chart" role="img" aria-label="Weekly productive and distracting browsing chart">${data.labels.map((label, index) => `<div class="mini-column"><div class="mini-bars"><span class="productive-bar" style="height:${Math.max(3, data.productive[index] / max * 74)}px"></span><span class="distracting-bar" style="height:${Math.max(3, data.distracting[index] / max * 74)}px"></span></div><small>${label}</small></div>`).join("")}</div>`;
}

function sessionScreen(state) {
  const session = state.session;
  const time = `${String(Math.floor(session.remaining / 60)).padStart(2, "0")}:${String(session.remaining % 60).padStart(2, "0")}`;
  return `<section class="page-intro"><div><span class="eyebrow">MAKE SPACE FOR WHAT MATTERS</span><h2>Study sessions</h2><p>Set an intention, choose your focus, and let the rest wait.</p></div></section>
    <div class="session-layout"><article class="card session-form-card"><div class="section-title-row"><div><div class="card-kicker">NEW FOCUS BLOCK</div><h3>Set up your session</h3></div><span class="step-badge">01</span></div>
    <form id="session-form">
      <label class="field-label" for="session-name">What are you working on?</label><input id="session-name" name="name" class="text-input" value="Revise Computer Networks" placeholder="e.g. Revise Computer Networks" required maxlength="70" />
      <fieldset class="field-group"><legend class="field-label">Choose a duration</legend><div class="duration-options">${[25, 50, 60].map((minutes) => `<label class="duration-option"><input type="radio" name="duration" value="${minutes}" ${minutes === 50 ? "checked" : ""}><span><strong>${minutes}</strong><small>min</small></span></label>`).join("")}<label class="duration-option custom-duration"><input type="radio" name="duration" value="custom"><span><strong>Custom</strong><small>minutes</small></span></label></div><div class="custom-duration-field" hidden><label class="sr-only" for="custom-minutes">Custom duration in minutes</label><input id="custom-minutes" name="custom-minutes" class="text-input small-input" type="number" min="1" max="240" value="40"><span>minutes</span></div></fieldset>
      <fieldset class="field-group"><legend class="field-label">Pick your study mode</legend><div class="mode-options"><label class="mode-option"><input type="radio" name="mode" value="deep" checked><span class="mode-option-icon focus-purple">${icon("sparkles", 20)}</span><span><strong>Deep focus</strong><small>Block distractions for a quiet, uninterrupted session.</small></span><i class="radio-check"></i></label><label class="mode-option"><input type="radio" name="mode" value="normal"><span class="mode-option-icon focus-green">${icon("sun", 20)}</span><span><strong>Normal study</strong><small>Keep your allowed study websites within reach.</small></span><i class="radio-check"></i></label></div></fieldset>
      <fieldset class="field-group site-choices"><legend class="field-label">Choose your guardrails <span class="optional-note">Optional</span></legend><div class="choice-columns"><div><strong class="choice-heading"><span class="choice-dot blocked-dot"></span>Block during session</strong>${["Instagram", "YouTube", "Reddit", "Social media", "Video streaming"].map((site) => `<label class="check-option"><input type="checkbox" name="blocked" value="${site}" ${["Instagram", "YouTube", "Reddit"].includes(site) ? "checked" : ""}><span>${site}</span></label>`).join("")}</div><div><strong class="choice-heading"><span class="choice-dot allowed-dot"></span>Keep available</strong>${["Google", "Stack Overflow", "Google Docs"].map((site) => `<label class="check-option"><input type="checkbox" name="allowed" value="${site}" checked><span>${site}</span></label>`).join("")}</div></div></fieldset>
      <button class="button button-primary button-wide" type="submit">${icon("play", 17)} Start this session</button>
      <p class="form-note">${icon("shield", 14)} Your settings are only a local prototype; no sites are actually blocked.</p>
    </form></article>
    <div class="session-side"><article class="card active-session-card"><div class="section-title-row"><div><div class="card-kicker">SESSION STATUS</div><h3>Right now</h3></div><span class="status-pill ${statusClass(session.status)}"><i></i>${readable(session.status)}</span></div><div class="big-timer" data-session-timer>${time}</div><p class="timer-caption">${session.status === "active" ? safe(session.name) : session.status === "paused" ? `${safe(session.name)} is paused` : "Ready for your next study block"}</p><div class="timer-track"><span data-session-progress style="width:${session.duration ? Math.max(0, 100 * (session.duration * 60 - session.remaining) / (session.duration * 60)) : 0}%"></span></div><div class="timer-meta"><span>${session.duration} min goal</span><span>${session.mode === "deep" ? "Deep focus" : "Normal study"}</span></div><div class="session-action-row">${session.status === "active" ? `<button class="button button-soft" data-action="toggle-session">${icon("pause", 15)} Pause</button>` : session.status === "paused" ? `<button class="button button-primary" data-action="toggle-session">${icon("play", 15)} Resume</button>` : `<button class="button button-soft" data-action="new-session">${icon("play", 15)} Start one</button>`}${session.status !== "completed" ? `<button class="button button-quiet" data-action="end-session">End session</button>` : ""}</div></article><article class="card guardrail-summary"><div class="card-kicker">SESSION GUARDRAILS</div><div><span class="choice-dot blocked-dot"></span><strong>Blocking</strong><p>${session.blockedSites?.length ? session.blockedSites.map(safe).join(", ") : "No selected sites"}</p></div><div><span class="choice-dot allowed-dot"></span><strong>Allowed</strong><p>${session.allowedSites?.length ? session.allowedSites.map(safe).join(", ") : "No selected sites"}</p></div><small>Mock rules only · no sites are actually blocked</small></article><article class="gentle-note"><span class="gentle-icon">${icon("sparkles", 18)}</span><p><strong>A small reminder</strong><br>It’s okay to take breaks. Your focus is a practice, not a race.</p></article></div></div>`;
}

function websiteScreen(state) {
  const ruleCard = (rule) => `<article class="rule-item ${rule.enabled ? "" : "rule-disabled"}"><span class="site-favicon ${rule.host.includes("youtube") ? "youtube" : rule.host.includes("instagram") ? "instagram" : rule.type === "allowed" ? "search" : "reddit"}">${rule.host.includes("youtube") ? "▶" : rule.host.includes("instagram") ? "◎" : rule.type === "allowed" ? "↗" : "r"}</span><span class="rule-info"><strong>${safe(rule.label)}</strong><small>${safe(rule.host)} <i>·</i> ${rule.kind === "pattern" ? "URL pattern" : "Domain"}</small></span><span class="scope-tag ${rule.scope === "session" ? "scope-session" : ""}">${rule.scope === "session" ? "Session override" : "Global"}</span><label class="toggle-switch" title="${rule.enabled ? "Disable" : "Enable"} ${safe(rule.label)}"><input type="checkbox" data-toggle-rule="${rule.id}" ${rule.enabled ? "checked" : ""} aria-label="${rule.enabled ? "Disable" : "Enable"} ${safe(rule.label)}"><span></span></label><button class="icon-button rule-edit" data-edit-rule="${rule.id}" aria-label="Edit ${safe(rule.label)}">${icon("edit", 16)}</button><button class="icon-button rule-delete" data-delete-rule="${rule.id}" aria-label="Remove ${safe(rule.label)}">${icon("trash", 16)}</button></article>`;
  const blocked = state.rules.filter((rule) => rule.type === "blocked");
  const allowed = state.rules.filter((rule) => rule.type === "allowed");
  return `<section class="page-intro split-intro"><div><span class="eyebrow">A LITTLE LESS NOISE</span><h2>Website management</h2><p>Choose what’s welcome in your focus space.</p></div><button class="button button-primary" data-action="add-rule">${icon("plus", 17)} Add website rule</button></section>
    <div class="rules-note">${icon("shield", 17)} <span><strong>Your rules, your choice.</strong> Rules shown here are mock data and won't affect your browser yet.</span></div>
    <div class="rules-grid"><section class="card rule-list-card"><div class="rule-list-heading"><div class="rule-list-icon blocked-rule-icon">${icon("lock", 18)}</div><div><h3>Blocked websites</h3><p>Out of sight while you're studying</p></div><span class="rule-total">${blocked.length}</span></div><div class="rules-list">${blocked.map(ruleCard).join("") || '<div class="empty-state">No blocked websites yet. Add one to set a boundary.</div>'}</div></section>
    <section class="card rule-list-card"><div class="rule-list-heading"><div class="rule-list-icon allowed-rule-icon">${icon("check", 19)}</div><div><h3>Allowed websites</h3><p>Helpful sites always within reach</p></div><span class="rule-total">${allowed.length}</span></div><div class="rules-list">${allowed.map(ruleCard).join("") || '<div class="empty-state">No allowed websites yet. Add a site you use to study.</div>'}</div></section></div>
    <section class="rule-help"><span>${icon("sparkles", 19)}</span><div><strong>Global rules & session overrides</strong><p>Global rules apply to all focus sessions. Session overrides only apply when you choose them for a particular study block.</p></div><button class="text-link" data-action="add-rule">Add a rule ${icon("arrow", 15)}</button></section>`;
}

function activityScreen(state) {
  return `<section class="page-intro"><div><span class="eyebrow">A CLEAR PICTURE, IN REAL TIME</span><h2>Live activity</h2><p>See what’s happening across your study session.</p></div></section>
    <section class="card connection-banner"><div class="connection-illustration">${icon("pulse", 24)}</div><div class="connection-copy"><div class="connection-heading"><h3>Chrome extension not connected</h3><span class="status-pill status-paused"><i></i>Disconnected</span></div><p>Live browsing data needs the FocusNet Chrome extension. Your sample activity below is here to preview the experience.</p><button class="text-link" data-page="settings">Extension & tracking settings ${icon("arrow", 15)}</button></div></section>
    <div class="activity-summary-grid"><article class="card activity-summary"><div class="card-kicker">TRACKING STATUS</div><strong class="activity-status"><i class="connection-dot ${state.tracking === "active" ? "connected" : "disconnected"}"></i>${readable(state.tracking)}</strong><small>${state.tracking === "active" ? "Ready when an extension connects" : "Tracking is currently paused"}</small></article><article class="card activity-summary"><div class="card-kicker">CURRENT WEBSITE</div><strong class="activity-current">${state.extensionConnected ? "Connected browser tab" : "No live tab data"}</strong><small>${state.extensionConnected ? "Waiting for activity…" : "Connect the extension to see this"}</small></article><article class="card activity-summary"><div class="card-kicker">CURRENT SESSION</div><strong class="activity-current">${safe(state.session.name || "No active session")}</strong><small>${readable(state.session.status)}${state.session.status === "active" ? ` · ${Math.floor(state.session.remaining / 60)} min left` : ""}</small></article></div>
    <div class="activity-lists"><section class="card"><div class="section-title-row"><div><div class="card-kicker">SESSION BROWSING</div><h3>Recent activity</h3></div><span class="sample-tag">SAMPLE</span></div><div class="activity-table">${state.activity.filter((item) => item.kind !== "blocked").map((item) => `<div class="activity-row"><span class="activity-site-icon ${item.kind}">${item.kind === "productive" ? "↗" : "•"}</span><span class="activity-site"><strong>${safe(item.site)}</strong><small>${safe(item.title)}</small></span><span class="activity-duration">${safe(item.duration)}</span><span class="activity-time">${safe(item.time)}</span></div>`).join("")}</div><p class="mock-footnote">Sample entries only · live data requires the Chrome extension</p></section>
    <section class="card attempts-card"><div class="section-title-row"><div><div class="card-kicker">DISTRACTIONS CAUGHT</div><h3>Blocked attempts</h3></div><span class="attempt-count">${state.activity.filter((item) => item.kind === "blocked").length}</span></div>${state.activity.filter((item) => item.kind === "blocked").map((item) => `<div class="attempt-item"><span class="attempt-icon">${icon("shield", 17)}</span><div><strong>${safe(item.site)}</strong><small>${safe(item.time)} · while focusing</small></div><span class="blocked-label">Blocked</span></div>`).join("") || '<div class="empty-state">Blocked website attempts will show up here.</div>'}<p class="mock-footnote">Sample data · not collected from your browser</p></section></div>`;
}

function analyticsScreen(state) {
  const data = analytics[state.period];
  return `<section class="page-intro split-intro"><div><span class="eyebrow">NOTICE YOUR PROGRESS</span><h2>Analytics & reports</h2><p>Understand your habits, without the judgment.</p></div><button class="button button-soft" data-action="export">${icon("download", 17)} Export report</button></section>
    <div class="period-switch" role="group" aria-label="Report period"><button data-period="day" class="${state.period === "day" ? "active" : ""}" aria-pressed="${state.period === "day"}">Daily</button><button data-period="week" class="${state.period === "week" ? "active" : ""}" aria-pressed="${state.period === "week"}">Weekly</button></div>
    <div class="analytics-stats"><article class="card analytics-stat"><span class="stat-icon mint">${icon("clock", 18)}</span><div><small>STUDY TIME</small><strong>${state.period === "week" ? "19h 42m" : "2h 40m"}</strong><span class="stat-change">↗ ${state.period === "week" ? "12%" : "8%"} vs. previous ${state.period}</span></div></article><article class="card analytics-stat"><span class="stat-icon blue">${icon("globe", 18)}</span><div><small>TOTAL BROWSING</small><strong>${data.browsing}</strong><span class="stat-change neutral-change">Across ${state.period === "week" ? "7 days" : "today"}</span></div></article><article class="card analytics-stat"><span class="stat-icon lavender">${icon("sparkles", 18)}</span><div><small>PRODUCTIVE BROWSING</small><strong>${data.productiveTime}</strong><span class="stat-change">${data.productivePercent}% of your time online</span></div></article></div>
    <div class="analytics-grid">    <section class="card usage-chart-card"><div class="section-title-row"><div><div class="card-kicker">BROWSING PATTERNS</div><h3>Productive vs. distracting</h3></div><span class="chart-period">${state.period === "week" ? "This week" : "Today"}</span></div>${barChart(data, state.period)}<div class="chart-legend"><span><i class="legend-dot productive"></i>Productive browsing</span><span><i class="legend-dot distracting"></i>Distracting browsing</span></div></section><section class="card website-usage-card"><div class="section-title-row"><div><div class="card-kicker">WHERE YOUR TIME GOES</div><h3>Website usage</h3></div><button class="icon-button" data-page="websites" aria-label="Manage website rules">${icon("arrow", 17)}</button></div><div class="usage-sites">${data.sites.map((site, index) => `<div class="usage-site"><div class="usage-site-top"><span><i class="usage-rank rank-${index + 1}">${index + 1}</i><strong>${safe(site.name)}</strong></span><span>${safe(site.time)}</span></div><div class="usage-track"><span class="${site.type}" style="width:${site.percent}%"></span></div><small>${safe(site.host)}</small></div>`).join("")}</div></section></div>
    <section class="card history-card"><div class="section-title-row"><div><div class="card-kicker">SHOWING UP FOR YOURSELF</div><h3>Recent study sessions</h3></div><button class="text-link" data-page="sessions">View sessions ${icon("arrow", 15)}</button></div><div class="history-table"><div class="history-row history-head"><span>SESSION</span><span>DATE</span><span>DURATION</span><span>FOCUS MODE</span><span>STATUS</span></div><div class="history-row"><strong>Revise Computer Networks</strong><span>Today, 11:10 AM</span><span>50 min</span><span>Deep focus</span><span class="history-complete">${icon("check", 14)} Completed</span></div><div class="history-row"><strong>Data Structures review</strong><span>Yesterday, 2:30 PM</span><span>25 min</span><span>Normal study</span><span class="history-complete">${icon("check", 14)} Completed</span></div><div class="history-row"><strong>Operating Systems notes</strong><span>Mon, 9:05 AM</span><span>42 min</span><span>Deep focus</span><span class="history-complete">${icon("check", 14)} Completed</span></div></div><p class="mock-footnote">Example history for preview · session records stay on this device</p></section>`;
}

function barChart(data, period) {
  const max = Math.max(...data.productive.map((value, index) => value + data.distracting[index]));
  const scaleLabel = (value) => value === 0 ? "0" : `${value.toFixed(1)}h`;
  return `<div class="bar-chart" role="img" aria-label="${period === "week" ? "Weekly" : "Daily"} productive and distracting browsing, hours"><div class="y-axis"><span>${scaleLabel(max)}</span><span>${scaleLabel(max * .66)}</span><span>${scaleLabel(max * .33)}</span><span>0</span></div><div class="chart-columns">${data.labels.map((label, index) => { const p = data.productive[index] / max * 100; const d = data.distracting[index] / max * 100; return `<div class="chart-column"><div class="chart-stack" title="${data.productive[index]} hours productive, ${data.distracting[index]} hours distracting"><span class="productive" style="height:${p}%"></span><span class="distracting" style="height:${d}%"></span></div><small>${label}</small></div>`; }).join("")}</div></div>`;
}

function recommendationsScreen() {
  const maxStudyMinutes = Math.max(...dayPatterns.map((item) => item.minutes));
  return `<section class="page-intro"><div><span class="eyebrow">GENTLE GUIDANCE, JUST FOR YOU</span><h2>Recommendations</h2><p>Small ideas to help your study routine feel a little easier.</p></div></section>
    <section class="recommendation-hero"><div class="recommendation-orb">${icon("sparkles", 29)}</div><div><span class="recommendation-label">YOUR FOCUS FORECAST</span><h3>Good things grow with a little consistency.</h3><p>We're just getting to know your routine. These starter suggestions can help you find your rhythm.</p></div><span class="limited-badge">${icon("sparkles", 13)} Limited data</span></section>
    <div class="recommendation-grid">${recommendations.map((item, index) => `<article class="card recommendation-card"><span class="rec-icon rec-${index}">${icon(item.icon, 20)}</span><div class="card-kicker">${safe(item.eyebrow)}</div><h3>${safe(item.title)}</h3><p>${safe(item.detail)}</p><span class="rec-tag">${safe(item.tag)}</span></article>`).join("")}</div>
    <section class="card day-pattern-card"><div class="section-title-row"><div><div class="card-kicker">A WEEK IN YOUR RHYTHM</div><h3>Day-wise study pattern</h3></div><span class="sample-tag">SAMPLE</span></div><p>Example focused minutes by day. With more study history, these patterns can become more personal.</p><div class="day-pattern-chart" role="img" aria-label="Sample focused minutes per day">${dayPatterns.map((item) => `<div class="day-pattern-column"><div class="day-pattern-value">${item.minutes}m</div><span style="height:${item.minutes / maxStudyMinutes * 76}px"></span><small>${item.day}</small></div>`).join("")}</div></section>
    <section class="recommendation-note">${icon("shield", 18)} <p><strong>Your pace is your own.</strong> Recommendations are optional suggestions, not rules. More personalized insights will be available when you choose to connect your study history.</p></section>`;
}

function settingsScreen(state) {
  return `<section class="page-intro"><div><span class="eyebrow">MAKE FOCUSNET YOURS</span><h2>Settings</h2><p>Your profile, preferences, and privacy choices.</p></div></section>
    <div class="settings-layout"><div class="settings-main">
    <section class="card settings-card"><div class="settings-card-heading"><div class="settings-card-icon profile-settings-icon">${icon("sun", 18)}</div><div><h3>Your profile</h3><p>A few details to make this space yours.</p></div></div><form id="profile-form" class="profile-form"><div class="profile-avatar-large">${safe(state.profile.initials)}</div><div class="profile-fields"><label class="field-label" for="profile-name">Your name</label><input class="text-input" id="profile-name" name="name" value="${safe(state.profile.name)}" required maxlength="60"><label class="field-label" for="profile-email">Email address</label><input class="text-input" id="profile-email" name="email" type="email" value="${safe(state.profile.email)}" required><div class="profile-fields-row"><div><label class="field-label" for="profile-course">Course</label><input class="text-input" id="profile-course" name="course" value="${safe(state.profile.course)}"></div><div><label class="field-label" for="profile-year">Year of study</label><input class="text-input" id="profile-year" name="year" value="${safe(state.profile.year)}"></div></div><div class="form-footer"><span class="save-feedback" id="profile-feedback" aria-live="polite"></span><button class="button button-soft" type="submit">Save changes</button></div></div></form></section>
    <section class="card settings-card extension-settings"><div class="settings-card-heading"><div class="settings-card-icon extension-settings-icon">${icon("globe", 18)}</div><div><h3>Chrome extension</h3><p>Connect your browser to see real-time activity.</p></div></div><div class="extension-status-row"><span class="extension-logo">f.</span><div><strong>FocusNet for Chrome</strong><small>Not connected · Mock integration</small></div><span class="status-pill status-paused"><i></i>Disconnected</span></div><div class="settings-hint">${icon("sparkles", 16)} A real extension is not connected in this prototype. Your browsing data is not being read.</div></section>
    <section class="card settings-card tracking-settings"><div class="settings-card-heading"><div class="settings-card-icon tracking-settings-icon">${icon("pulse", 18)}</div><div><h3>Browsing tracking</h3><p>Choose how this prototype displays tracking status.</p></div></div><div class="tracking-options"><label class="tracking-option"><span><strong>Enable tracking</strong><small>Mark mock activity tracking as on</small></span><input type="radio" name="tracking" value="active" ${state.tracking === "active" ? "checked" : ""} aria-label="Enable tracking"></label><label class="tracking-option"><span><strong>Pause tracking</strong><small>Temporarily stop tracking in the prototype</small></span><input type="radio" name="tracking" value="paused" ${state.tracking === "paused" ? "checked" : ""} aria-label="Pause tracking"></label><label class="tracking-option"><span><strong>Disable tracking</strong><small>Turn tracking off in the prototype</small></span><input type="radio" name="tracking" value="disabled" ${state.tracking === "disabled" ? "checked" : ""} aria-label="Disable tracking"></label></div></section></div>
    <aside class="settings-side"><section class="card privacy-card"><div class="privacy-lock">${icon("shield", 21)}</div><div class="card-kicker">YOUR DATA, YOUR CALL</div><h3>Privacy & consent</h3><p>FocusNet is designed to help, not watch. In this prototype, all profile, session, and sample browsing data stays in your browser's local storage.</p><ul><li>${icon("check", 14)} No real browsing activity is collected</li><li>${icon("check", 14)} No server or extension is connected</li><li>${icon("check", 14)} You choose what to track</li></ul></section><section class="card data-actions"><div class="card-kicker">YOUR DATA</div><h3>Take it or clear it</h3><p>Your sample activity belongs to you.</p><button class="data-action-button" data-action="export">${icon("download", 16)} Export browsing history</button><button class="data-action-button delete-data" data-action="delete-history">${icon("trash", 16)} Delete browsing history</button></section></aside></div>`;
}

const pageMap = {
  dashboard: ["Your dashboard", "A calm corner to check in, reset, and refocus", dashboard],
  sessions: ["Make it a focus day", "Choose a goal and give it your full attention", sessionScreen],
  websites: ["A kinder kind of browsing", "Choose what gets your attention", websiteScreen],
  activity: ["A mindful moment", "A live view of your digital space", activityScreen],
  analytics: ["Your progress, in perspective", "See the little wins adding up", analyticsScreen],
  recommendations: ["A little guidance", "Suggestions that meet you where you are", recommendationsScreen],
  settings: ["Your space, your way", "Simple controls for your FocusNet experience", settingsScreen],
};

function render(state = store.get()) {
  const [title, subtitle, view] = pageMap[state.page] || pageMap.dashboard;
  const activeElement = document.activeElement;
  const activeId = activeElement?.id;
  const selectionStart = activeElement?.selectionStart;
  const selectionEnd = activeElement?.selectionEnd;
  app.innerHTML = shell(state, title, subtitle, view(state));
  if (activeId) {
    const restored = document.getElementById(activeId);
    if (restored) {
      restored.focus({ preventScroll: true });
      if (typeof selectionStart === "number" && restored.setSelectionRange) restored.setSelectionRange(selectionStart, selectionEnd);
    }
  }
}

function openRuleModal(rule) {
  const modalRoot = document.querySelector("#modal-root");
  const editing = Boolean(rule);
  const item = rule || { label: "", host: "", type: "blocked", kind: "domain", scope: "global" };
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="rule-modal-title"><button class="icon-button modal-close" data-action="close-modal" aria-label="Close dialog">${icon("close", 19)}</button><div class="modal-kicker">${editing ? "UPDATE YOUR RULE" : "MAKE A LITTLE SPACE"}</div><h2 id="rule-modal-title">${editing ? "Edit website rule" : "Add a website rule"}</h2><p>Decide whether a website is welcome in your focus space.</p><form id="rule-form" data-rule-id="${editing ? safe(rule.id) : ""}"><label class="field-label" for="rule-label">Website name</label><input class="text-input" id="rule-label" name="label" placeholder="e.g. Instagram" value="${safe(item.label)}" required maxlength="60"><label class="field-label" for="rule-host">Domain or URL pattern</label><input class="text-input" id="rule-host" name="host" placeholder="instagram.com or youtube.com/shorts/*" value="${safe(item.host)}" required><div class="profile-fields-row modal-select-row"><div><label class="field-label" for="rule-type">Rule type</label><select class="text-input" id="rule-type" name="type"><option value="blocked" ${item.type === "blocked" ? "selected" : ""}>Blocked</option><option value="allowed" ${item.type === "allowed" ? "selected" : ""}>Allowed</option></select></div><div><label class="field-label" for="rule-kind">Match type</label><select class="text-input" id="rule-kind" name="kind"><option value="domain" ${item.kind === "domain" ? "selected" : ""}>Domain</option><option value="pattern" ${item.kind === "pattern" ? "selected" : ""}>URL pattern</option></select></div></div><label class="field-label" for="rule-scope">Applies to</label><select class="text-input" id="rule-scope" name="scope"><option value="global" ${item.scope === "global" ? "selected" : ""}>Global — all sessions</option><option value="session" ${item.scope === "session" ? "selected" : ""}>Session-specific override</option></select><div class="modal-actions"><button class="button button-soft" type="button" data-action="close-modal">Cancel</button><button class="button button-primary" type="submit">${editing ? "Save rule" : "Add rule"}</button></div></form></section></div>`;
  document.querySelector("#rule-label")?.focus();
}

function showToast(message) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.innerHTML = `${icon("check", 17)}<span>${safe(message)}</span>`;
  document.body.append(toast);
  window.setTimeout(() => toast.remove(), 3000);
}

function exportCsv() {
  const rows = [
    ["Date", "Website", "Category", "Time spent"],
    ["Today", "docs.google.com", "Productive", "1h 46m"],
    ["Today", "stackoverflow.com", "Productive", "48 min"],
    ["Today", "youtube.com", "Distracting", "38 min"],
    ["Today", "instagram.com", "Distracting", "22 min"],
  ];
  const csv = rows.map((row) => row.map((field) => `"${field.replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "focusnet-sample-report.csv";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Your sample report is ready to download.");
}

function confirmDeleteHistory() {
  if (!window.confirm("Delete the sample browsing history from this device? This cannot be undone.")) return;
  store.update((state) => ({ ...state, activity: [] }));
  showToast("Browsing history cleared from this prototype.");
}

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-page], [data-action], [data-period], [data-edit-rule], [data-delete-rule]");
  if (!target) return;
  if (target.dataset.page) {
    event.preventDefault();
    store.navigate(target.dataset.page);
    document.querySelector("#sidebar")?.classList.remove("sidebar-open");
    document.querySelector(".mobile-scrim")?.classList.remove("visible");
    return;
  }
  if (target.dataset.period) {
    store.update((state) => ({ ...state, period: target.dataset.period }));
    return;
  }
  if (target.dataset.editRule) {
    openRuleModal(store.get().rules.find((rule) => rule.id === target.dataset.editRule));
    return;
  }
  if (target.dataset.deleteRule) {
    const rule = store.get().rules.find((item) => item.id === target.dataset.deleteRule);
    store.update((state) => ({ ...state, rules: state.rules.filter((item) => item.id !== target.dataset.deleteRule) }));
    showToast(`${rule?.label || "Website"} rule removed.`);
    return;
  }
  switch (target.dataset.action) {
    case "menu": {
      document.querySelector("#sidebar")?.classList.toggle("sidebar-open");
      document.querySelector(".mobile-scrim")?.classList.toggle("visible");
      break;
    }
    case "menu-close":
      document.querySelector("#sidebar")?.classList.remove("sidebar-open");
      document.querySelector(".mobile-scrim")?.classList.remove("visible");
      break;
    case "new-session":
      store.navigate("sessions");
      document.querySelector("#session-name")?.focus();
      break;
    case "quick-start":
      store.startSession({ name: "Quick focus session", duration: 25, mode: "deep", blockedSites: ["Instagram", "YouTube", "Reddit"], allowedSites: ["Google", "Stack Overflow", "Google Docs"] });
      showToast("Your 25-minute focus session has started.");
      break;
    case "toggle-session":
      store.toggleSession();
      showToast(store.get().session.status === "active" ? "Session resumed. You've got this!" : "Session paused. Take a breath.");
      break;
    case "end-session":
      store.endSession();
      showToast("Session complete. Nice work showing up.");
      break;
    case "add-rule":
      openRuleModal();
      break;
    case "close-modal":
      if (target.classList.contains("modal-backdrop") && event.target !== target) return;
      document.querySelector("#modal-root").innerHTML = "";
      break;
    case "export":
      exportCsv();
      break;
    case "delete-history":
      confirmDeleteHistory();
      break;
  }
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target.matches("[data-toggle-rule]")) {
    store.update((state) => ({ ...state, rules: state.rules.map((rule) => rule.id === target.dataset.toggleRule ? { ...rule, enabled: target.checked } : rule) }));
    showToast(`Rule ${target.checked ? "enabled" : "disabled"}.`);
  }
  if (target.name === "duration") {
    const custom = document.querySelector(".custom-duration-field");
    if (custom) custom.hidden = target.value !== "custom";
  }
  if (target.name === "tracking") {
    store.update((state) => ({ ...state, tracking: target.value }));
    showToast(`Mock tracking ${target.value}.`);
  }
});

app.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "session-form") {
    const form = event.target;
    const formData = new FormData(form);
    const name = String(formData.get("name") || "").trim();
    const duration = formData.get("duration") === "custom" ? Number(formData.get("custom-minutes")) : Number(formData.get("duration"));
    if (!name) {
      document.querySelector("#session-name")?.focus();
      showToast("Add a name for your study session.");
      return;
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 240) {
      document.querySelector("#custom-minutes")?.focus();
      showToast("Choose a session duration between 1 and 240 minutes.");
      return;
    }
    store.startSession({ name, duration, mode: formData.get("mode"), blockedSites: formData.getAll("blocked"), allowedSites: formData.getAll("allowed") });
    showToast(`${duration}-minute focus session started. You can do this!`);
  } else if (event.target.id === "rule-form") {
    const form = event.target;
    const formData = new FormData(form);
    const id = form.dataset.ruleId || `r${Date.now()}`;
    const rule = { id, label: formData.get("label").trim(), host: formData.get("host").trim(), type: formData.get("type"), kind: formData.get("kind"), scope: formData.get("scope"), enabled: true };
    const exists = store.get().rules.some((item) => item.id === id);
    store.update((state) => ({ ...state, rules: exists ? state.rules.map((item) => item.id === id ? { ...item, ...rule, enabled: item.enabled } : item) : [...state.rules, rule] }));
    document.querySelector("#modal-root").innerHTML = "";
    showToast(exists ? "Website rule updated." : "Website rule added.");
  } else if (event.target.id === "profile-form") {
    const values = Object.fromEntries(new FormData(event.target));
    const name = values.name.trim();
    store.update((state) => ({ ...state, profile: { ...state.profile, ...values, name, initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() } }));
    showToast("Profile saved. Nice to meet you!");
  }
});

store.subscribe(render);
render();
window.setInterval(() => {
  store.tick();
  const session = store.get().session;
  const time = `${String(Math.floor(session.remaining / 60)).padStart(2, "0")}:${String(session.remaining % 60).padStart(2, "0")}`;
  document.querySelectorAll("[data-session-timer]").forEach((element) => { element.textContent = time; });
  const progress = session.duration ? Math.max(0, 100 * (session.duration * 60 - session.remaining) / (session.duration * 60)) : 0;
  const circumference = 2 * Math.PI * 62;
  const ring = document.querySelector("[data-session-ring]");
  if (ring) {
    ring.setAttribute("stroke-dashoffset", String(circumference * (1 - progress / 100)));
    ring.closest(".focus-ring")?.setAttribute("aria-label", `TIME LEFT ${time}`);
  }
  const progressBar = document.querySelector("[data-session-progress]");
  if (progressBar) progressBar.style.width = `${progress}%`;
}, 1000);
