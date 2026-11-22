"use client";

import { Bold, Eye, Heading2, Image as ImageIcon, Italic, Link2, List, ListOrdered, Loader2, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { uploadFile } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { MarkdownView } from "./MarkdownView";

/** A plain textarea with a toolbar (bold, italic, heading, lists, link, image upload) and a live preview; the output is Markdown. */
export function MarkdownEditor({ value, onChange, rows = 8, label }: { value: string; onChange: (v: string) => void; rows?: number; label: string }) {
  const t = useTranslations("lrn.crs.ed");
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);

  /** Wraps the selection (or inserts `before + placeholder + after`) and puts the cursor sensibly. */
  function wrap(before: string, after = before, placeholder = "") {
    const el = ta.current; if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd, sel = value.slice(s, e) || placeholder;
    onChange(value.slice(0, s) + before + sel + after + value.slice(e));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, s + before.length + sel.length); });
  }
  function linePrefix(prefix: (i: number) => string) {
    const el = ta.current; if (!el) return;
    const s = value.lastIndexOf("\n", el.selectionStart - 1) + 1; const e = el.selectionEnd;
    const block = value.slice(s, e) || "";
    const out = (block || "text").split("\n").map((l, i) => prefix(i) + l).join("\n");
    onChange(value.slice(0, s) + out + value.slice(e)); requestAnimationFrame(() => el.focus());
  }
  async function image(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    const r = await uploadFile(f, "image", () => undefined).promise;
    setBusy(false);
    if (!r.ok || !r.url) return void toast.error(t("imageFail"));
    wrap(`![`, `](${r.url})`, f.name.replace(/\.[^.]+$/, ""));
  }
  const tb = (Icon: typeof Bold, name: string, run: () => void, id: string) => (
    <button type="button" onClick={run} aria-label={name} title={name} data-testid={`md-${id}`} className="grid h-9 w-9 place-items-center rounded-xl text-muted transition-colors hover:bg-primary/10 hover:text-primary"><Icon className="h-4 w-4" /></button>
  );
  return (
    <div className="rounded-2xl bg-surface ring-1 ring-line focus-within:ring-4 focus-within:ring-primary/30">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-line/70 px-2 py-1.5">
        {tb(Bold, t("toolbar.bold"), () => wrap("**", "**", "bold"), "bold")}
        {tb(Italic, t("toolbar.italic"), () => wrap("*", "*", "italic"), "italic")}
        {tb(Heading2, t("toolbar.heading"), () => linePrefix(() => "## "), "heading")}
        {tb(List, t("toolbar.list"), () => linePrefix(() => "- "), "list")}
        {tb(ListOrdered, t("toolbar.numbered"), () => linePrefix((i) => `${i + 1}. `), "numbered")}
        {tb(Link2, t("toolbar.link"), () => { const url = window.prompt(t("linkPrompt"), "https://"); if (url) wrap("[", `](${url})`, "link"); }, "link")}
        <button type="button" onClick={() => file.current?.click()} aria-label={t("toolbar.image")} title={t("toolbar.image")} data-testid="md-image" className="grid h-9 w-9 place-items-center rounded-xl text-muted transition-colors hover:bg-primary/10 hover:text-primary">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}</button>
        <input ref={file} type="file" hidden accept=".jpg,.jpeg,.png,.webp" onChange={(e) => { void image(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" onClick={() => setPreview((p) => !p)} aria-pressed={preview} data-testid="md-toggle" className={cn("ml-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-display text-sm font-semibold", preview ? "bg-primary text-white" : "text-primary hover:bg-primary/10")}>{preview ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{preview ? t("toolbar.write") : t("toolbar.preview")}</button>
      </div>
      {preview ? (
        <div className="min-h-32 px-4 py-3" data-testid="md-preview"><MarkdownView>{value || " "}</MarkdownView></div>
      ) : (
        <textarea ref={ta} value={value} rows={rows} aria-label={label} placeholder={t("markdown")} onChange={(e) => onChange(e.target.value)} data-testid="md-input" className="block w-full resize-y bg-transparent px-4 py-3 outline-none placeholder:text-muted/70" />
      )}
    </div>
  );
}
