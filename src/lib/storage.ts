import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Storage abstraction. Local disk today; implement the same interface with an
 * S3-compatible client later and export it from `storage` below.
 */
export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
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
}

export const storage: Storage = new LocalStorage();

export const FILE_URL_PREFIX = "/api/files/";
export const urlForKey = (key: string) => FILE_URL_PREFIX + key;
export const keyFromUrl = (url: string | null | undefined) =>
  url && url.startsWith(FILE_URL_PREFIX) ? url.slice(FILE_URL_PREFIX.length) : null;
