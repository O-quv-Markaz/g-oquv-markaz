"use client";

import { AlertTriangle, ArrowDown, ArrowUp, Check, Copy, Eye, GripVertical, Loader2, Plus, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { assignQuizAction, duplicateQuizAction, saveQuizAction, setQuizStatusAction } from "@/app/actions/quiz";
import { ConfirmDialog, Section } from "@/components/admin/common";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { MarkdownView } from "@/components/learning/MarkdownView";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";
import { CONTENT_LEVELS, MATERIAL_SKILLS } from "@/lib/learn-core";
import { LIMITS, QUESTION_TYPES, validateQuestion, type QuestionIssue } from "@/lib/quiz-core";
import { cn } from "@/lib/utils";

export interface BuilderQuestion { id: string; type: string; prompt: string; options: string[]; correct: number | number[] | null; acceptedAnswers: string[]; explanation: string; points: number; audioMaterialId: string | null; shareInChallenges: boolean }
export interface BuilderQuiz {
  id: string; title: string; description: string; level: string | null; skill: string; language: string; status: string; timeLimitMinutes: number | null; passMarkPercent: number; attemptsAllowed: number | null;
  shuffleQuestions: boolean; shuffleOptions: boolean; showAnswers: string; opensAt: string; closesAt: string; lessonId: string | null; groupIds: string[]; questions: BuilderQuestion[];
}
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "").slice(0, 16) : Math.random().toString(36).slice(2, 18));
const blank = (type: string, tf: [string, string]): BuilderQuestion => ({ id: uid(), type, prompt: "", options: type === "TRUE_FALSE" ? [...tf] : type === "FILL_BLANK" ? [] : ["", "", "", ""], correct: type === "MULTIPLE" ? [] : type === "FILL_BLANK" ? null : type === "TRUE_FALSE" ? 0 : null, acceptedAnswers: type === "FILL_BLANK" ? [""] : [], explanation: "", points: 1, audioMaterialId: null, shareInChallenges: false });

export function QuizBuilder({ initial, groups, lessons, audios, isAdmin }: { initial: BuilderQuiz; groups: { id: string; name: string }[]; lessons: { id: string; title: string; course: string }[]; audios: { id: string; title: string }[]; isAdmin: boolean }) {
  const t = useTranslations("quiz.b");
  const tl = useTranslations("lrn");
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [serverIssues, setServerIssues] = useState<Record<string, QuestionIssue>>({});
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState<null | "archive" | "unpublish">(null);
  const [pending, start] = useTransition();
  const [drag, setDrag] = useState<number | null>(null);
  const tf: [string, string] = [t("true"), t("false")];
  const latest = useRef(v); latest.current = v;
  const inFlight = useRef(false);

  const touch = () => setDirty(true);
  const set = <K extends keyof BuilderQuiz>(k: K, val: BuilderQuiz[K]) => { setV((s) => ({ ...s, [k]: val })); touch(); };
  const setQ = (id: string, patch: Partial<BuilderQuestion>) => { setV((s) => ({ ...s, questions: s.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) })); touch(); };
  const move = (i: number, j: number) => { if (j < 0 || j >= v.questions.length) return; setV((s) => { const a = [...s.questions]; [a[i], a[j]] = [a[j]!, a[i]!]; return { ...s, questions: a }; }); touch(); };

  const payload = (s: BuilderQuiz) => ({ id: s.id, title: s.title, description: s.description, level: s.level, skill: s.skill, language: s.language, timeLimitMinutes: s.timeLimitMinutes, passMarkPercent: s.passMarkPercent, attemptsAllowed: s.attemptsAllowed, shuffleQuestions: s.shuffleQuestions, shuffleOptions: s.shuffleOptions, showAnswers: s.showAnswers, opensAt: s.opensAt || null, closesAt: s.closesAt || null, lessonId: s.lessonId, questions: s.questions });
  const save = useCallback(async () => {
    if (inFlight.current) return false;
    inFlight.current = true; setSaving(true);
    const snapshot = latest.current;
    const r = await saveQuizAction(payload(snapshot));
    inFlight.current = false; setSaving(false);
    if (!r.ok) { toast.error(t("saveError")); return false; }
    setServerIssues(r.issues); setSavedAt(Date.now());
    if (latest.current === snapshot) setDirty(false);
    return true;
  }, [t]);

  // autosave drafts 1.5 s after the last change; warn before leaving with unsaved changes
  useEffect(() => { if (!dirty) return; const id = window.setTimeout(() => void save(), 1500); return () => window.clearTimeout(id); }, [dirty, v, save]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const issues = useMemo(() => Object.fromEntries(v.questions.flatMap((q) => { const i = validateQuestion({ ...q, type: q.type as never }); return i ? [[q.id, i]] : []; })) as Record<string, QuestionIssue>, [v.questions]);
  const issueCount = Object.keys(issues).length;
  const published = v.status === "PUBLISHED";

  function publish() {
    start(async () => {
      if (!(await save())) return;
      const r = await setQuizStatusAction(v.id, "PUBLISHED");
      if (!r.ok) { toast.error(r.code === "incomplete" ? t("publishIncomplete") : t("saveError")); if ("issues" in r && r.issues) setServerIssues(r.issues as never); return; }
      set("status", "PUBLISHED"); setDirty(false); toast.success(t("published")); router.refresh();
    });
  }
  function setStatus(s: "DRAFT" | "ARCHIVED") {
    start(async () => { await save(); const r = await setQuizStatusAction(v.id, s); if (r.ok) { setV((x) => ({ ...x, status: s })); toast.success(s === "ARCHIVED" ? t("archived") : t("unpublished")); router.refresh(); } else toast.error(t("saveError")); setConfirm(null); });
  }
  function assign() {
    start(async () => {
      if (!(await save())) return;
      const r = await assignQuizAction({ id: v.id, groupIds: v.groupIds, opensAt: v.opensAt || null, closesAt: v.closesAt || null });
      if (!r.ok) return void toast.error(r.code === "invalid" ? t("assignInvalid") : t("saveError"));
      toast.success(t("assigned")); router.refresh();
    });
  }
  function duplicate() { start(async () => { const r = await duplicateQuizAction(v.id); if (r.ok) { toast.success(t("duplicated")); router.push(`/admin/quizzes/${r.id}` as never); } }); }

  const lbl = "font-display text-sm font-semibold";
  return (
    <div className="space-y-5" data-testid="quiz-builder">
      <div className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-2 rounded-3xl bg-surface/95 p-3 shadow-soft backdrop-blur">
        <span className={cn("rounded-full px-3 py-1 text-xs font-bold", published ? "bg-mint/20 text-[#058a68] dark:text-mint" : v.status === "ARCHIVED" ? "bg-line text-muted" : "bg-sun/30 text-[#8a6100] dark:text-sun")} data-testid="quiz-status">{t(`status_${v.status}` as never)}</span>
        <span className="text-sm text-muted" data-testid="save-state" role="status">{saving ? t("saving") : dirty ? t("unsaved") : savedAt ? t("saved") : ""}</span>
        {issueCount > 0 && <span className="flex items-center gap-1 text-sm font-semibold text-pink" data-testid="issue-count"><AlertTriangle className="h-4 w-4" />{t("issues", { n: issueCount })}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button type="button" variant="ghost" onClick={() => setPreview(true)} data-testid="preview-btn"><Eye className="h-4 w-4" />{t("preview")}</Button>
          <Button type="button" variant="ghost" onClick={duplicate} disabled={pending} data-testid="duplicate-quiz"><Copy className="h-4 w-4" />{t("duplicate")}</Button>
          {published ? <Button type="button" variant="ghost" onClick={() => setConfirm("unpublish")} data-testid="unpublish">{t("unpublish")}</Button> : <Button type="button" onClick={publish} disabled={pending || saving} data-testid="publish">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("publish")}</Button>}
          {v.status !== "ARCHIVED" && <Button type="button" variant="ghost" onClick={() => setConfirm("archive")} data-testid="archive">{t("archive")}</Button>}
        </div>
      </div>

      <Section title={t("settings")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("title")} htmlFor="qz-title"><TextInput id="qz-title" value={v.title} maxLength={LIMITS.maxTitle} onChange={(e) => set("title", e.target.value)} data-testid="qz-title" /></Field>
          <Field label={t("description")} htmlFor="qz-desc"><TextInput id="qz-desc" value={v.description} maxLength={500} onChange={(e) => set("description", e.target.value)} /></Field>
          <Field label={t("level")} htmlFor="qz-level"><SelectInput id="qz-level" value={v.level ?? ""} onChange={(e) => set("level", e.target.value || null)}><option value="">{tl("any")}</option>{CONTENT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</SelectInput></Field>
          <Field label={t("skill")} htmlFor="qz-skill"><SelectInput id="qz-skill" value={v.skill} onChange={(e) => set("skill", e.target.value)}>{MATERIAL_SKILLS.map((s) => <option key={s} value={s}>{tl(`skill.${s}` as never)}</option>)}</SelectInput></Field>
          <Field label={t("language")} htmlFor="qz-lang"><SelectInput id="qz-lang" value={v.language} onChange={(e) => set("language", e.target.value)}>{["EN", "UZ", "RU"].map((l) => <option key={l} value={l}>{tl(`lang.${l}` as never)}</option>)}</SelectInput></Field>
          <Field label={t("timeLimit")} htmlFor="qz-time" hint={t("timeLimitHint")}><TextInput id="qz-time" type="number" min={0} max={600} value={v.timeLimitMinutes ?? ""} onChange={(e) => set("timeLimitMinutes", e.target.value ? Number(e.target.value) : null)} data-testid="qz-time" /></Field>
          <Field label={t("passMark")} htmlFor="qz-pass"><TextInput id="qz-pass" type="number" min={1} max={100} value={v.passMarkPercent} onChange={(e) => set("passMarkPercent", Number(e.target.value) || 60)} /></Field>
          <Field label={t("attempts")} htmlFor="qz-att"><SelectInput id="qz-att" value={v.attemptsAllowed ?? "unlimited"} onChange={(e) => set("attemptsAllowed", e.target.value === "unlimited" ? null : Number(e.target.value))} data-testid="qz-attempts">{Array.from({ length: LIMITS.maxAttempts }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}<option value="unlimited">{t("unlimited")}</option></SelectInput></Field>
          <Field label={t("showAnswers")} htmlFor="qz-show"><SelectInput id="qz-show" value={v.showAnswers} onChange={(e) => set("showAnswers", e.target.value)} data-testid="qz-show">{["NEVER", "AFTER_SUBMIT", "AFTER_CLOSE"].map((s) => <option key={s} value={s}>{t(`show_${s}` as never)}</option>)}</SelectInput></Field>
          <Field label={t("lesson")} htmlFor="qz-lesson" hint={t("lessonHint")}><SelectInput id="qz-lesson" value={v.lessonId ?? ""} onChange={(e) => set("lessonId", e.target.value || null)}><option value="">{t("noLesson")}</option>{lessons.map((l) => <option key={l.id} value={l.id}>{l.course} · {l.title}</option>)}</SelectInput></Field>
          <div className="flex flex-wrap items-center gap-4 self-end">
            {([["shuffleQuestions", t("shuffleQuestions")], ["shuffleOptions", t("shuffleOptions")]] as const).map(([k, label]) => <label key={k} className="flex cursor-pointer items-center gap-2 font-semibold"><input type="checkbox" checked={v[k]} onChange={(e) => set(k, e.target.checked)} data-testid={`qz-${k}`} className="h-5 w-5 accent-[rgb(var(--primary))]" />{label}</label>)}
          </div>
        </div>
      </Section>

      <Section title={t("assignTitle")}>
        <p className="mb-3 text-sm text-muted">{isAdmin ? t("assignHintAdmin") : t("assignHint")}</p>
        {groups.length === 0 ? <p className="text-muted">{t("noGroups")}</p> : (
          <div className="flex flex-wrap gap-2" data-testid="qz-groups">{groups.map((g) => (
            <label key={g.id} className={cn("flex cursor-pointer items-center gap-2 rounded-2xl px-4 py-2 font-semibold ring-1", v.groupIds.includes(g.id) ? "bg-primary/10 ring-primary" : "bg-surface-2 ring-line")}>
              <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={v.groupIds.includes(g.id)} onChange={() => set("groupIds", v.groupIds.includes(g.id) ? v.groupIds.filter((x) => x !== g.id) : [...v.groupIds, g.id])} />{g.name}</label>
          ))}</div>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t("opensAt")} htmlFor="qz-open" hint={t("tzHint")}><TextInput id="qz-open" type="datetime-local" value={v.opensAt} onChange={(e) => set("opensAt", e.target.value)} data-testid="qz-opens" /></Field>
          <Field label={t("closesAt")} htmlFor="qz-close" hint={t("tzHint")}><TextInput id="qz-close" type="datetime-local" value={v.closesAt} onChange={(e) => set("closesAt", e.target.value)} data-testid="qz-closes" /></Field>
        </div>
        <Button type="button" className="mt-4" onClick={assign} disabled={pending || saving} data-testid="qz-assign">{t("assign")}</Button>
        {!published && <p className="mt-2 text-sm text-muted">{t("assignDraftNote")}</p>}
      </Section>

      <Section title={t("questions", { n: v.questions.length })}>
        {v.questions.length === 0 && <p className="rounded-2xl bg-surface-2 px-4 py-6 text-center text-muted ring-1 ring-line">{t("noQuestions")}</p>}
        <ol className="space-y-4" data-testid="qz-questions">
          {v.questions.map((q, i) => {
            const issue = issues[q.id] ?? serverIssues[q.id];
            return (
              <li key={q.id} data-testid="qz-question" data-type={q.type} draggable={drag === i} onDragOver={(e) => { if (drag !== null) e.preventDefault(); }}
                onDrop={() => { if (drag !== null && drag !== i) { setV((s) => { const a = [...s.questions]; const [m] = a.splice(drag, 1); a.splice(i, 0, m!); return { ...s, questions: a }; }); touch(); } setDrag(null); }}
                className={cn("card space-y-3 p-4 sm:p-5", issue && "ring-2 ring-pink/40")}>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" aria-label={t("drag")} title={t("drag")} onMouseDown={() => setDrag(i)} onMouseUp={() => setDrag(null)} data-testid="q-drag" className="grid h-9 w-9 cursor-grab place-items-center rounded-xl text-muted hover:bg-surface-2"><GripVertical className="h-5 w-5" /></button>
                  <span className="font-display text-lg font-bold">{i + 1}.</span>
                  <SelectInput aria-label={t("type")} value={q.type} data-testid="q-type" className="!w-auto" onChange={(e) => { const nt = e.target.value; const b = blank(nt, tf); setQ(q.id, { type: nt, options: b.options, correct: b.correct, acceptedAnswers: b.acceptedAnswers, audioMaterialId: null, shareInChallenges: nt === "SINGLE" || nt === "TRUE_FALSE" ? q.shareInChallenges : false }); }}>
                    {QUESTION_TYPES.map((x) => <option key={x} value={x}>{t(`type_${x}` as never)}</option>)}
                  </SelectInput>
                  <label className="flex items-center gap-1 text-sm font-semibold">{t("points")}<input type="number" min={1} max={LIMITS.maxPoints} value={q.points} onChange={(e) => setQ(q.id, { points: Math.max(1, Number(e.target.value) || 1) })} className="ml-1 w-16 rounded-xl bg-surface-2 px-2 py-1 ring-1 ring-line" data-testid="q-points" /></label>
                  <div className="ml-auto flex items-center gap-1">
                    <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={t("moveUp")} data-testid="q-up" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" onClick={() => move(i, i + 1)} disabled={i === v.questions.length - 1} aria-label={t("moveDown")} data-testid="q-down" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" onClick={() => { const c = { ...q, id: uid(), options: [...q.options], acceptedAnswers: [...q.acceptedAnswers], correct: Array.isArray(q.correct) ? [...q.correct] : q.correct }; setV((s) => { const a = [...s.questions]; a.splice(i + 1, 0, c); return { ...s, questions: a }; }); touch(); }} aria-label={t("duplicateQuestion")} title={t("duplicateQuestion")} data-testid="q-dup" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2"><Copy className="h-4 w-4" /></button>
                    <button type="button" onClick={() => { setV((s) => ({ ...s, questions: s.questions.filter((x) => x.id !== q.id) })); touch(); }} aria-label={t("deleteQuestion")} data-testid="q-del" className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
                <textarea value={q.prompt} onChange={(e) => setQ(q.id, { prompt: e.target.value })} rows={2} maxLength={LIMITS.maxPrompt} placeholder={t("prompt")} aria-label={t("prompt")} data-testid="q-prompt" className="w-full rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line focus:outline-none focus:ring-4 focus:ring-primary/30" />
                {q.type === "AUDIO_SINGLE" && (
                  <Field label={t("audio")} htmlFor={`aud-${q.id}`}><SelectInput id={`aud-${q.id}`} value={q.audioMaterialId ?? ""} onChange={(e) => setQ(q.id, { audioMaterialId: e.target.value || null })} data-testid="q-audio"><option value="">{t("pickAudio")}</option>{audios.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</SelectInput>{audios.length === 0 && <p className="mt-1 text-sm text-muted">{t("noAudio")}</p>}</Field>
                )}
                {q.type === "FILL_BLANK" ? (
                  <div className="space-y-2"><p className={lbl}>{t("accepted")}</p><p className="text-sm text-muted">{t("acceptedHint")}</p>
                    {q.acceptedAnswers.map((a, k) => (
                      <div key={k} className="flex gap-2"><TextInput value={a} aria-label={t("acceptedN", { n: k + 1 })} data-testid="q-accepted" onChange={(e) => setQ(q.id, { acceptedAnswers: q.acceptedAnswers.map((x, j) => (j === k ? e.target.value : x)) })} />
                        <button type="button" aria-label={t("removeOption")} disabled={q.acceptedAnswers.length <= 1} onClick={() => setQ(q.id, { acceptedAnswers: q.acceptedAnswers.filter((_, j) => j !== k) })} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-surface-2 disabled:opacity-30"><X className="h-4 w-4" /></button></div>
                    ))}
                    {q.acceptedAnswers.length < LIMITS.maxAccepted && <button type="button" onClick={() => setQ(q.id, { acceptedAnswers: [...q.acceptedAnswers, ""] })} data-testid="q-add-accepted" className="flex items-center gap-1 text-sm font-semibold text-primary"><Plus className="h-4 w-4" />{t("addAccepted")}</button>}
                  </div>
                ) : (
                  <div className="space-y-2"><p className={lbl}>{q.type === "MULTIPLE" ? t("optionsMulti") : t("optionsSingle")}</p>
                    {q.options.map((o, k) => {
                      const multi = q.type === "MULTIPLE";
                      const checked = multi ? Array.isArray(q.correct) && q.correct.includes(k) : q.correct === k;
                      return (
                        <div key={k} className="flex items-center gap-2">
                          <input type={multi ? "checkbox" : "radio"} name={`c-${q.id}`} checked={checked} aria-label={t("markCorrect", { n: k + 1 })} data-testid="q-correct" className="h-5 w-5 shrink-0 accent-[rgb(var(--mint))]"
                            onChange={() => setQ(q.id, { correct: multi ? (checked ? (q.correct as number[]).filter((x) => x !== k) : [...(Array.isArray(q.correct) ? q.correct : []), k]) : k })} />
                          <TextInput value={o} readOnly={q.type === "TRUE_FALSE"} aria-label={t("optionN", { n: k + 1 })} data-testid="q-option" onChange={(e) => setQ(q.id, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} />
                          {q.type !== "TRUE_FALSE" && <button type="button" aria-label={t("removeOption")} disabled={q.options.length <= LIMITS.minOptions} onClick={() => setQ(q.id, { options: q.options.filter((_, j) => j !== k), correct: multi ? (Array.isArray(q.correct) ? q.correct.filter((x) => x !== k).map((x) => (x > k ? x - 1 : x)) : []) : q.correct === k ? null : typeof q.correct === "number" && q.correct > k ? q.correct - 1 : q.correct })} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-surface-2 disabled:opacity-30"><X className="h-4 w-4" /></button>}
                        </div>
                      );
                    })}
                    {q.type !== "TRUE_FALSE" && q.options.length < LIMITS.maxOptions && <button type="button" onClick={() => setQ(q.id, { options: [...q.options, ""] })} data-testid="q-add-option" className="flex items-center gap-1 text-sm font-semibold text-primary"><Plus className="h-4 w-4" />{t("addOption")}</button>}
                  </div>
                )}
                <TextInput value={q.explanation} onChange={(e) => setQ(q.id, { explanation: e.target.value })} placeholder={t("explanation")} aria-label={t("explanation")} maxLength={1000} data-testid="q-explanation" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {(q.type === "SINGLE" || q.type === "TRUE_FALSE") ? <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={q.shareInChallenges} onChange={(e) => setQ(q.id, { shareInChallenges: e.target.checked })} data-testid="q-duels" className="h-5 w-5 accent-[rgb(var(--primary))]" />{t("useInDuels")}</label> : <span className="text-xs text-muted">{t("duelsOnlySingle")}</span>}
                  {issue && <span className="flex items-center gap-1 text-sm font-semibold text-pink" role="alert" data-testid="q-issue"><AlertTriangle className="h-4 w-4" />{t(`issue_${issue}` as never)}</span>}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex flex-wrap gap-2" data-testid="add-question">
          {QUESTION_TYPES.map((x) => <Button key={x} type="button" variant="ghost" onClick={() => { setV((s) => ({ ...s, questions: [...s.questions, blank(x, tf)] })); touch(); }} data-testid={`add-${x}`} disabled={v.questions.length >= LIMITS.maxQuestions}><Plus className="h-4 w-4" />{t(`type_${x}` as never)}</Button>)}
        </div>
      </Section>

      <Modal open={preview} onClose={() => setPreview(false)} title={t("previewTitle")} wide>
        <div className="space-y-4" data-testid="quiz-preview"><p className="text-sm text-muted">{t("previewNote")}</p>
          {v.questions.map((q, i) => (
            <div key={q.id} className="rounded-2xl bg-surface-2 p-4"><p className="mb-2 font-display font-semibold">{i + 1}. <span className="font-normal"><MarkdownView>{q.prompt || "…"}</MarkdownView></span></p>
              {q.type === "FILL_BLANK" ? <input disabled placeholder={t("studentTypeHere")} className="w-full rounded-xl bg-surface px-3 py-2 ring-1 ring-line" /> : <ul className="space-y-1">{q.options.map((o, k) => <li key={k} className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 ring-1 ring-line"><input disabled type={q.type === "MULTIPLE" ? "checkbox" : "radio"} />{o || "…"}</li>)}</ul>}
            </div>
          ))}
        </div>
      </Modal>
      <ConfirmDialog open={confirm !== null} title={confirm === "archive" ? t("archiveTitle") : t("unpublishTitle")} text={confirm === "archive" ? t("archiveText") : t("unpublishText")} confirmLabel={confirm === "archive" ? t("archive") : t("unpublish")}
        onClose={() => setConfirm(null)} onConfirm={() => setStatus(confirm === "archive" ? "ARCHIVED" : "DRAFT")} />
    </div>
  );
}
