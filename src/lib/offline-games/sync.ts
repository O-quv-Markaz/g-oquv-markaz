import { markSynced } from "./data";
import { pendingCount, rejectedEntries, runSync, dueEntries, list, type SyncOutcome } from "./queue";
import { getStore, type Store } from "./store";
import { saveSnapshot, type Snapshot } from "./data";

/** Browser side of the sync: the real network calls, the snapshot download and a tiny event bus the screens listen to. */
export interface OfflineStatus { online: boolean; pending: number; rejected: { key: string; code?: string }[]; syncing: boolean; needLogin: boolean; ready: string | null; error: string | null }
const listeners = new Set<() => void>();
let status: OfflineStatus = { online: true, pending: 0, rejected: [], syncing: false, needLogin: false, ready: null, error: null };
export const getStatus = () => status;
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const set = (p: Partial<OfflineStatus>) => { status = { ...status, ...p }; listeners.forEach((l) => l()); };

export async function refreshCounts(store: Store = getStore()) {
  const snap = await store.get<Snapshot>("kv", "snapshot");
  set({ pending: await pendingCount(store), rejected: (await rejectedEntries(store)).map((e) => ({ key: e.key, code: e.code })), ready: snap?.at ?? null, online: typeof navigator === "undefined" ? true : navigator.onLine });
}

const post = async (ops: unknown[]) => {
  const r = await fetch("/api/games/sync", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ ops }) });
  const j = (await r.json().catch(() => ({}))) as { results?: never[] };
  return { status: r.status, results: j.results };
};

let running = false;
/** Sends what is waiting. Safe to call any time (online/offline, twice at once): one run at a time, and the server ignores a record it already has. */
export async function syncNow(force = false, store: Store = getStore()): Promise<SyncOutcome | null> {
  if (running || (typeof navigator !== "undefined" && !navigator.onLine)) { await refreshCounts(store); return null; }
  running = true; set({ syncing: true });
  try {
    const out = await runSync(store, { post: post as never }, force);
    await markSynced(store, out.doneKeys);
    set({ needLogin: out.needLogin, error: out.failed ? "network" : null });
    return out;
  } finally { running = false; set({ syncing: false }); await refreshCounts(store); }
}

/** Downloads the questions, groups, students and prizes for offline use. */
export async function downloadSnapshot(store: Store = getStore()): Promise<boolean> {
  try {
    const r = await fetch("/api/games/snapshot", { credentials: "same-origin", cache: "no-store" });
    if (r.status === 401) { set({ needLogin: true }); return false; }
    if (!r.ok) return false;
    const j = (await r.json()) as Snapshot & { ok: boolean };
    await saveSnapshot(store, { at: j.at, user: j.user, categories: j.categories, questions: j.questions, groups: j.groups, students: j.students, prizes: j.prizes });
    await refreshCounts(store);
    return true;
  } catch { return false; }
}

/** The retry timer: every 20 s look for entries whose pause is over; the `online` event sends at once. */
export function startAutoSync(store: Store = getStore()): () => void {
  const tick = async () => { if ((await dueEntries(store)).length) void syncNow(false, store); else void refreshCounts(store); };
  const onOnline = () => { void syncNow(true, store); };
  const onOffline = () => { void refreshCounts(store); };
  window.addEventListener("online", onOnline); window.addEventListener("offline", onOffline);
  const id = setInterval(tick, 20_000);
  void refreshCounts(store).then(() => { if (navigator.onLine) void syncNow(true, store); });
  return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); clearInterval(id); };
}
export { list };
