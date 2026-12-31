import type { SyncOp, SyncResult } from "../game-sync-schema";
import type { Store } from "./store";

/**
 * The outbox: what still has to reach the server. An entry leaves the queue only when the server has answered "ok" or "duplicate"; an error keeps it
 * (with a growing pause before the next try); a "rejected" entry stays too, marked, so nothing the teacher made is ever lost.
 * Entries with the same `key` replace each other (the newest version of a competition is the one to send).
 */
export interface OutboxEntry { rev: string; key: string; op: SyncOp; createdAt: number; attempts: number; nextTry: number; status: "pending" | "rejected"; code?: string; lastError?: string }

export const backoffMs = (attempts: number): number => Math.min(10 * 60_000, 5000 * 3 ** Math.max(0, attempts - 1)); // 5 s, 15 s, 45 s, ... 10 min

export async function enqueue(store: Store, key: string, op: SyncOp, now = Date.now()): Promise<void> {
  const old = await store.get<OutboxEntry>("outbox", key);
  await store.put("outbox", key, { rev: `${now}-${Math.random().toString(36).slice(2)}`, key, op, createdAt: old?.createdAt ?? now, attempts: 0, nextTry: 0, status: "pending" } satisfies OutboxEntry);
}
export const list = (store: Store) => store.all<OutboxEntry>("outbox").then((l) => l.sort((a, b) => a.createdAt - b.createdAt));
export const pendingCount = async (store: Store) => (await list(store)).filter((e) => e.status === "pending").length;
export const rejectedEntries = async (store: Store) => (await list(store)).filter((e) => e.status === "rejected");
export const dueEntries = async (store: Store, now = Date.now(), force = false) => (await list(store)).filter((e) => e.status === "pending" && (force || e.nextTry <= now));

export interface SyncDeps { post: (ops: SyncOp[]) => Promise<{ status: number; results?: SyncResult[] }>; now?: () => number }
export interface SyncOutcome { sent: number; done: number; rejected: number; failed: boolean; needLogin: boolean; doneKeys: string[] }

/** Sends the due entries in one request and applies the answer to the queue. Never throws: a broken network is just "failed". */
export async function runSync(store: Store, deps: SyncDeps, force = false): Promise<SyncOutcome> {
  const now = (deps.now ?? Date.now)();
  const due = await dueEntries(store, now, force);
  const out: SyncOutcome = { sent: due.length, done: 0, rejected: 0, failed: false, needLogin: false, doneKeys: [] };
  if (due.length === 0) return out;
  const fail = async (msg: string) => {
    out.failed = true;
    for (const e of due) { const cur = await store.get<OutboxEntry>("outbox", e.key); if (cur && cur.rev === e.rev) await store.put("outbox", e.key, { ...cur, attempts: cur.attempts + 1, nextTry: now + backoffMs(cur.attempts + 1), lastError: msg } satisfies OutboxEntry); }
  };
  let res: Awaited<ReturnType<SyncDeps["post"]>>;
  try { res = await deps.post(due.map((e) => e.op)); } catch { await fail("network"); return out; }
  if (res.status === 401) { out.needLogin = true; return out; } // keep everything; sync after the next login
  if (res.status >= 500 || res.status === 429 || res.status === 0 || !res.results) { await fail(`http ${res.status}`); return out; }
  for (const r of res.results) {
    const e = due.find((x) => x.op.clientId === r.clientId);
    if (!e) continue;
    const now0 = await store.get<OutboxEntry>("outbox", e.key);
    if (!now0 || now0.rev !== e.rev) { out.done += 0; continue; } // changed while it was being sent: the newer version stays queued
    if (r.status === "ok" || r.status === "duplicate") { await store.del("outbox", e.key); out.done++; out.doneKeys.push(e.key); }
    else { await store.put("outbox", e.key, { ...now0, status: "rejected", code: r.code } satisfies OutboxEntry); out.rejected++; }
  }
  return out;
}

/** The teacher fixed the reason (or just wants another try): a rejected entry becomes pending again. */
export async function retryRejected(store: Store): Promise<number> {
  const rej = await rejectedEntries(store);
  for (const e of rej) await store.put("outbox", e.key, { ...e, rev: `${Date.now()}-r`, status: "pending", attempts: 0, nextTry: 0, code: undefined } satisfies OutboxEntry);
  return rej.length;
}
