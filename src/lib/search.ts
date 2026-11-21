/** Portable (SQLite + PostgreSQL) case-insensitive search key: lowercase, unified apostrophes, single spaces. */
export function normalizeSearch(s: string): string {
  return s
    .toLocaleLowerCase("en")
    .replace(/[ʻʼ‘’`´ʹ]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
