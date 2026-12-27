export interface UploadResult { ok: true; key: string; kind: "PDF" | "DOCUMENT" | "AUDIO" | "IMAGE"; mime: string; ext: string; size: number; name: string; url?: string }
export type UploadError = { ok: false; code: string; maxMb?: number };

/** Uploads one file as the raw request body (so the server can stream it to disk) with real progress; cancellable. */
export function uploadFile(file: File, purpose: "file" | "cover" | "image", onProgress: (pct: number) => void, endpoint = `/api/materials/upload?purpose=${purpose}`) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<UploadResult | UploadError>((resolve) => {
    xhr.open("POST", endpoint);
    xhr.setRequestHeader("x-file-name", encodeURIComponent(file.name));
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => { try { resolve(JSON.parse(xhr.responseText)); } catch { resolve({ ok: false, code: "uploadFailed" }); } };
    xhr.onerror = () => resolve({ ok: false, code: "uploadFailed" });
    xhr.onabort = () => resolve({ ok: false, code: "cancelled" });
    xhr.send(file);
  });
  return { promise, cancel: () => xhr.abort() };
}

/** Browser-side hint only (the server decides by the real bytes): 'accept' attribute per purpose. */
export const ACCEPT = {
  file: ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav,.ogg,.jpg,.jpeg,.png,.webp",
  audio: ".mp3,.m4a,.wav,.ogg", image: ".jpg,.jpeg,.png,.webp",
} as const;
export const mediaUrl = (key: string | null | undefined) => (key ? `/api/media/${key.slice(2)}` : null); // m/<uid>/<name>.webp -> /api/media/<uid>/<name>.webp
