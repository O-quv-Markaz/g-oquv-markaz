/** A tiny key-value store with buckets. IndexedDB in the browser, a Map in the tests. Nothing here ever holds a password or a token. */
export type Bucket = "kv" | "competitions" | "matches" | "questions" | "outbox";
export interface Store {
  get<T>(bucket: Bucket, key: string): Promise<T | undefined>;
  put(bucket: Bucket, key: string, value: unknown): Promise<void>;
  del(bucket: Bucket, key: string): Promise<void>;
  all<T>(bucket: Bucket): Promise<T[]>;
}
const BUCKETS: Bucket[] = ["kv", "competitions", "matches", "questions", "outbox"];

export function memoryStore(): Store {
  const m = new Map<string, Map<string, unknown>>(BUCKETS.map((b) => [b, new Map()]));
  return {
    async get<T>(b: Bucket, k: string) { return structuredClone(m.get(b)!.get(k)) as T | undefined; },
    async put(b, k, v) { m.get(b)!.set(k, structuredClone(v)); },
    async del(b, k) { m.get(b)!.delete(k); },
    async all<T>(b: Bucket) { return structuredClone([...m.get(b)!.values()]) as T[]; },
  };
}

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export function idbStore(name = "ziyora-games"): Store {
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => (opened ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { for (const b of BUCKETS) if (!r.result.objectStoreNames.contains(b)) r.result.createObjectStore(b); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
  const tx = async (b: Bucket, mode: IDBTransactionMode) => (await open()).transaction(b, mode).objectStore(b);
  return {
    async get<T>(b: Bucket, k: string) { return (await req((await tx(b, "readonly")).get(k))) as T | undefined; },
    async put(b, k, v) { await req((await tx(b, "readwrite")).put(v, k)); },
    async del(b, k) { await req((await tx(b, "readwrite")).delete(k)); },
    async all<T>(b: Bucket) { return (await req((await tx(b, "readonly")).getAll())) as T[]; },
  };
}

let shared: Store | null = null;
/** The browser's one store (created on first use, client only). */
export const getStore = (): Store => (shared ??= idbStore());

export const uuid = (): string => {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16)); b[6] = (b[6]! & 0x0f) | 0x40; b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
