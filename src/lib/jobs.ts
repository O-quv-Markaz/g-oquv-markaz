import "server-only";
import { getNow } from "./now";
import { processOutbox } from "./outbox";
import { runParentJobs } from "./parent-jobs";
import { runWarnings } from "./warnings";

let last = 0, running = false;
/** Lazy scheduler: pages call this; at most once a minute per server process it raises the warnings and sends what is due. The cron route calls the same code. */
export async function runJobs(now: Date = getNow()) {
  const warnings = await runWarnings(now);
  const parents = await runParentJobs(now); // lesson reminders and the weekly report for parents
  const sent = await processOutbox(now);
  return { warnings, parents, sent };
}
export function kickJobs() {
  const t = Date.now();
  if (running || t - last < 60_000) return;
  last = t; running = true;
  void runJobs().catch(() => undefined).finally(() => { running = false; });
}
