import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import type { Readable } from "node:stream";
import path from "node:path";

/**
 * Storage abstraction. Local disk today; implement the same interface with an
 * S3-compatible client later and export it from `storage` below.
 */
export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** Streaming write: chunks go to disk as they arrive (no whole-file buffering). `abort()` removes the partial file. */
  openWriter(key: string): Promise<StorageWriter>;
  /** Size in bytes, or null when the object does not exist. */
  size(key: string): Promise<number | null>;
  /** Streaming read of an inclusive byte range (HTTP Range) or the whole object. */
  openReader(key: string, range?: { start: number; end: number }): Readable;
}
export interface StorageWriter {
  write(chunk: Uint8Array): Promise<void>;
  finish(): Promise<void>;
  abort(): Promise<void>;
}

const ROOT = path.resolve(process.env.STORAGE_DIR ?? "./storage");

function resolveKey(key: string): string {
  const full = path.resolve(ROOT, key);
  if (!full.startsWith(ROOT + path.sep)) throw new Error("Invalid storage key");
  return full;
}

class LocalStorage implements Storage {
  async put(key: string, data: Buffer) {
    const f = resolveKey(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, data);
  }
  async get(key: string) {
    try {
      return await fs.readFile(resolveKey(key));
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    try {
      await fs.unlink(resolveKey(key));
    } catch {
      /* already gone */
    }
  }
  async openWriter(key: string): Promise<StorageWriter> {
    const f = resolveKey(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    const ws = createWriteStream(f, { flags: "wx" }); // never overwrite an existing object
    const failed = new Promise<never>((_, rej) => ws.once("error", rej));
    failed.catch(() => undefined);
    return {
      write: (chunk) => Promise.race([new Promise<void>((res, rej) => ws.write(chunk, (e) => (e ? rej(e) : res()))), failed]),
      finish: () => Promise.race([new Promise<void>((res, rej) => { ws.once("error", rej); ws.end(() => res()); }), failed]),
      abort: async () => { ws.destroy(); await fs.unlink(f).catch(() => undefined); },
    };
  }
  async size(key: string) {
    try { return (await fs.stat(resolveKey(key))).size; } catch { return null; }
  }
  openReader(key: string, range?: { start: number; end: number }) {
    return createReadStream(resolveKey(key), range);
  }
}

export const storage: Storage = new LocalStorage();

export const FILE_URL_PREFIX = "/api/files/";
export const urlForKey = (key: string) => FILE_URL_PREFIX + key;
export const keyFromUrl = (url: string | null | undefined) =>
  url && url.startsWith(FILE_URL_PREFIX) ? url.slice(FILE_URL_PREFIX.length) : null;
