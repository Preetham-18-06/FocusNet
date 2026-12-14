import { initialState } from "./data.js";

const storageKey = "focusnet-state-v1";

function loadState() {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved ? { ...initialState, ...JSON.parse(saved) } : structuredClone(initialState);
  } catch (error) {
    console.warn("FocusNet could not restore saved mock state.", error);
    return structuredClone(initialState);
  }
}

let state = loadState();
const listeners = new Set();

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch (error) {
    console.warn("FocusNet could not save mock state.", error);
  }
}

export const store = {
  get() {
    return state;
  },
  update(updater) {
    state = updater(state);
    save();
    listeners.forEach((listener) => listener(state));
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  navigate(page) {
    this.update((current) => ({ ...current, page }));
  },
  startSession({ name, duration, mode, blockedSites = [], allowedSites = [] }) {
    this.update((current) => ({
      ...current,
      page: "sessions",
      session: { status: "active", name: name.trim(), duration, mode, remaining: duration * 60, startedAt: Date.now(), blockedSites, allowedSites },
    }));
  },
  toggleSession() {
    this.update((current) => {
      const session = current.session;
      if (session.status === "active") return { ...current, session: { ...session, status: "paused" } };
      if (session.status === "paused") return { ...current, session: { ...session, status: "active" } };
      return current;
    });
  },
  endSession() {
    this.update((current) => ({ ...current, session: { ...current.session, status: "completed", remaining: 0 } }));
  },
  tick() {
    if (state.session.status !== "active") return;
    const remaining = Math.max(0, state.session.remaining - 1);
    state = { ...state, session: { ...state.session, remaining, status: remaining === 0 ? "completed" : "active" } };
    save();
    if (remaining === 0) listeners.forEach((listener) => listener(state));
  },
};
