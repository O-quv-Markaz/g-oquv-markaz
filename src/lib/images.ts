import sharp from "sharp";

export { MAX_UPLOAD_BYTES } from "./images-shared";

/** Detect the real image type from magic bytes (never trust extension or client MIME). */
export function sniffImage(buf: Buffer): "jpeg" | "png" | "webp" | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

export const SIZES = { avatar: { w: 512, h: 512 }, cover: { w: 1600, h: 600 } } as const;

export async function processImage(buf: Buffer, kind: keyof typeof SIZES): Promise<Buffer> {
  const { w, h } = SIZES[kind];
  return sharp(buf, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize(w, h, { fit: "cover" })
    .webp({ quality: 82 })
    .toBuffer();
}
