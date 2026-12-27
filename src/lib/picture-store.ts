import "server-only";
import { storage } from "./storage";

/**
 * Where the generated pictures live. One place, three small functions: moving to R2 / S3 later means changing only these
 * (or the `storage` object they call). Keys look like `ps/<exerciseId>/<optionId>-<version>.webp`.
 */
export const pictureKey = (exerciseId: string, optionId: string, version: number) => `ps/${exerciseId}/${optionId}-${version}.webp`;

export async function savePictureImage(key: string, data: Buffer): Promise<void> { await storage.put(key, data); }
export async function readPictureImage(key: string): Promise<Buffer | null> { return storage.get(key); }
export async function deletePictureImage(key: string): Promise<void> { await storage.delete(key); }
