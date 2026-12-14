export const navigation = [
  { id: "dashboard", label: "Dashboard", icon: "grid" },
  { id: "sessions", label: "Study sessions", icon: "clock" },
  { id: "websites", label: "Website management", icon: "globe" },
  { id: "activity", label: "Live activity", icon: "pulse" },
  { id: "analytics", label: "Analytics & reports", icon: "chart" },
  { id: "recommendations", label: "Recommendations", icon: "sparkles" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export const initialState = {
  page: "dashboard",
  profile: { name: "Alex Morgan", email: "alex.morgan@campus.edu", course: "Computer Science", year: "3rd year", initials: "AM" },
  tracking: "active",
  extensionConnected: false,
  session: { status: "completed", name: "Revise Computer Networks", mode: "deep", duration: 50, remaining: 0, startedAt: null, blockedSites: ["Instagram", "YouTube", "Reddit"], allowedSites: ["Google", "Stack Overflow", "Google Docs"] },
  rules: [
    { id: "r1", host: "google.com", label: "Google Search", type: "allowed", kind: "domain", scope: "global", enabled: true },
    { id: "r2", host: "stackoverflow.com", label: "Stack Overflow", type: "allowed", kind: "domain", scope: "global", enabled: true },
    { id: "r3", host: "docs.google.com", label: "Google Docs", type: "allowed", kind: "pattern", scope: "global", enabled: true },
    { id: "r4", host: "instagram.com", label: "Instagram", type: "blocked", kind: "domain", scope: "global", enabled: true },
    { id: "r5", host: "youtube.com", label: "YouTube", type: "blocked", kind: "domain", scope: "global", enabled: true },
    { id: "r6", host: "reddit.com", label: "Reddit", type: "blocked", kind: "domain", scope: "session", enabled: true },
  ],
  period: "week",
  activity: [
    { site: "docs.google.com", title: "Computer Networks — Study notes", time: "2:14 PM", duration: "18 min", kind: "productive" },
    { site: "stackoverflow.com", title: "TCP handshake explained", time: "1:42 PM", duration: "12 min", kind: "productive" },
    { site: "youtube.com", title: "A quick break", time: "1:26 PM", duration: "8 min", kind: "distracting" },
    { site: "instagram.com", title: "Blocked during focus session", time: "12:58 PM", duration: "Blocked", kind: "blocked" },
  ],
};

export const analytics = {
  week: {
    labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    productive: [2.4, 3.2, 2.8, 3.8, 3.1, 1.8, 2.6],
    distracting: [1.5, 1.3, 1.7, 1.2, 1.8, 2.1, 2.0],
    total: "19h 42m",
    browsing: "31h 18m",
    productiveTime: "19h 42m",
    productivePercent: 63,
    sites: [
      { name: "Google Docs", host: "docs.google.com", time: "6h 24m", percent: 86, type: "productive" },
      { name: "YouTube", host: "youtube.com", time: "3h 12m", percent: 51, type: "distracting" },
      { name: "Stack Overflow", host: "stackoverflow.com", time: "2h 46m", percent: 42, type: "productive" },
      { name: "Instagram", host: "instagram.com", time: "1h 38m", percent: 27, type: "distracting" },
    ],
  },
  day: {
    labels: ["8 AM", "10 AM", "12 PM", "2 PM", "4 PM", "6 PM", "8 PM"],
    productive: [0.4, 0.7, 0.2, 0.6, 0.5, 0.5, 0.3],
    distracting: [0.2, 0.3, 0.5, 0.3, 0.6, 0.8, 0.8],
    total: "4h 18m",
    browsing: "6h 42m",
    productiveTime: "3h 12m",
    productivePercent: 48,
    sites: [
      { name: "Google Docs", host: "docs.google.com", time: "1h 46m", percent: 86, type: "productive" },
      { name: "Stack Overflow", host: "stackoverflow.com", time: "48 min", percent: 42, type: "productive" },
      { name: "YouTube", host: "youtube.com", time: "38 min", percent: 51, type: "distracting" },
      { name: "Instagram", host: "instagram.com", time: "22 min", percent: 27, type: "distracting" },
    ],
  },
};

export const recommendations = [
  { icon: "sun", eyebrow: "YOUR SWEET SPOT", title: "Try a 50-minute focus block", detail: "You tend to stay focused for longer when you start with a clear, uninterrupted block.", tag: "Based on limited data" },
  { icon: "clock", eyebrow: "BEST TIME TO STUDY", title: "Late morning looks promising", detail: "Your sample activity suggests you get through more productive browsing before lunch.", tag: "A starting point" },
  { icon: "chart", eyebrow: "A GENTLE NUDGE", title: "Build a steady weekday rhythm", detail: "A short, consistent session each weekday can make your weekly study time easier to maintain.", tag: "Personalized for you" },
];

export const dayPatterns = [
  { day: "Mon", minutes: 110 },
  { day: "Tue", minutes: 145 },
  { day: "Wed", minutes: 90 },
  { day: "Thu", minutes: 160 },
  { day: "Fri", minutes: 125 },
  { day: "Sat", minutes: 55 },
  { day: "Sun", minutes: 80 },
];
