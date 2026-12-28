"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { reparseScanAction, scanTextAction } from "@/app/actions/picture-story";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";

interface Loaded { id: string; unit: number; book: string; rawWords: string; rawStory: string; words: { word: string; phonetic: string; pos: string }[]; sentences: number; storyTitle: string }

/** Admin only: the raw text Tesseract read from the scanned pages. A mistake can be corrected here and the text cut into words / sentences again. */
export function ScanTextEditor({ sectionId, onClose }: { sectionId: string | null; onClose: () => void }) {
  const t = useTranslations("ps.scan");
  const te = useTranslations("ps");
  const router = useRouter();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [words, setWords] = useState(""), [story, setStory] = useState("");
  const [busy, setBusy] = useState<"words" | "story" | null>(null);

  useEffect(() => {
    if (!sectionId) return;
    let alive = true;
    setData(null); setFailed(false);
    void scanTextAction(sectionId).then((r) => {
      if (!alive) return;
      if (!r) { setFailed(true); return; }
      setData(r); setWords(r.rawWords); setStory(r.rawStory);
    });
    return () => { alive = false; };
  }, [sectionId]);

  async function resplit(part: "words" | "story") {
    if (!sectionId) return;
    setBusy(part);
    const r = await reparseScanAction(sectionId, part, part === "words" ? words : story);
    setBusy(null);
    if (r.ok && "words" in r) {
      setData((d) => d && { ...d, words: r.words, sentences: r.sentences, storyTitle: r.storyTitle, rawWords: part === "words" ? words : d.rawWords, rawStory: part === "story" ? story : d.rawStory });
      toast.success(t("saved"));
      router.refresh();
    } else toast.error(te(`err.${"code" in r ? r.code : "failed"}` as never));
  }

  const area = "min-h-48 w-full rounded-2xl bg-surface-2 p-3 font-mono text-sm leading-relaxed ring-1 ring-line focus:outline-none focus:ring-2 focus:ring-primary";
  return (
    <Modal open={!!sectionId} onClose={onClose} title={data ? t("title", { unit: data.unit }) : t("titleShort")} wide>
      <div className="space-y-5" data-testid="ps-scan-editor">
        {failed && <p role="alert" className="text-sm font-semibold text-pink">{t("none")}</p>}
        {!failed && !data && <p className="text-sm text-muted">{t("loading")}</p>}
        {data && (
          <>
            <p className="text-sm text-muted">{t("hint")}</p>
            <section className="space-y-2">
              <label htmlFor="ps-scan-words" className="block font-display font-semibold">{t("wordsText")}</label>
              <textarea id="ps-scan-words" value={words} onChange={(e) => setWords(e.target.value)} className={area} spellCheck={false} data-testid="ps-scan-words" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm" data-testid="ps-scan-words-result">{t("foundWords", { n: data.words.length })}{data.words.length > 0 && <span className="text-muted"> — {data.words.map((w) => w.word).join(", ")}</span>}</p>
                <Button type="button" variant="ghost" loading={busy === "words"} disabled={busy !== null} onClick={() => void resplit("words")} data-testid="ps-scan-words-go">{busy !== "words" && <RefreshCw className="h-4 w-4" />}{t("resplit")}</Button>
              </div>
            </section>
            <section className="space-y-2">
              <label htmlFor="ps-scan-story" className="block font-display font-semibold">{t("storyText")}</label>
              <textarea id="ps-scan-story" value={story} onChange={(e) => setStory(e.target.value)} className={area} spellCheck={false} data-testid="ps-scan-story" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm" data-testid="ps-scan-story-result">{t("foundStory", { n: data.sentences })}{data.storyTitle && <span className="text-muted"> — {t("storyTitle", { title: data.storyTitle })}</span>}</p>
                <Button type="button" variant="ghost" loading={busy === "story"} disabled={busy !== null} onClick={() => void resplit("story")} data-testid="ps-scan-story-go">{busy !== "story" && <RefreshCw className="h-4 w-4" />}{t("resplit")}</Button>
              </div>
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
