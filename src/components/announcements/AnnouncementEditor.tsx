"use client";

import { Loader2, Pin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveAnnouncementAction } from "@/app/actions/announcements";
import { Field, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { MarkdownView } from "@/components/learning/MarkdownView";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { BODY_MAX } from "@/lib/announcement-core";
import { cn } from "@/lib/utils";

export interface EditorValue { title: string; body: string; audience: string; groupIds: string[]; pinned: boolean; sendTelegram: boolean; publishAt: string; expiresAt: string; status: string }

export function AnnouncementEditor({ id, initial, groups, isAdmin }: { id: string | null; initial: EditorValue; groups: { id: string; name: string }[]; isAdmin: boolean }) {
  const t = useTranslations("ann.ed");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [schedule, setSchedule] = useState(false);
  const [pending, start] = useTransition();
  const set = <K extends keyof EditorValue>(k: K, val: EditorValue[K]) => setV((s) => ({ ...s, [k]: val }));
  const audiences = isAdmin ? ["ALL_STUDENTS", "GROUPS", "TEACHERS", "EVERYONE"] : ["GROUPS"];

  function save(mode: "draft" | "now" | "schedule") {
    start(async () => {
      const r = await saveAnnouncementAction({ title: v.title, body: v.body, audience: v.audience, groupIds: v.audience === "GROUPS" ? v.groupIds : [], pinned: v.pinned, sendTelegram: v.sendTelegram, mode, publishAt: v.publishAt || null, expiresAt: v.expiresAt || null }, id);
      if (!r.ok) { setErrors("errors" in r && r.errors ? r.errors : { form: "invalid" }); toast.error(t("fixErrors")); return; }
      toast.success(mode === "draft" ? t("savedDraft") : mode === "now" ? t("published") : t("scheduled"));
      router.push("/admin/announcements" as never); router.refresh();
    });
  }
  return (
    <div className="space-y-5" data-testid="announcement-editor">
      <section className="card space-y-4 p-5 sm:p-6">
        <Field label={t("title")} error={err(errors.title)} htmlFor="a-title"><TextInput id="a-title" value={v.title} maxLength={120} onChange={(e) => set("title", e.target.value)} invalid={!!errors.title} data-testid="a-title" /></Field>
        <div>
          <div className="mb-1.5 flex items-center justify-between"><p className="font-display text-sm font-semibold">{t("body")}</p>
            <div className="flex gap-1" role="tablist">{(["write", "preview"] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`a-tab-${k}`} className={cn("rounded-xl px-3 py-1 text-sm font-semibold", tab === k ? "bg-primary text-white" : "bg-surface-2 text-muted")}>{t(k)}</button>)}</div></div>
          {tab === "write" ? <textarea value={v.body} onChange={(e) => set("body", e.target.value)} rows={8} maxLength={BODY_MAX} aria-label={t("body")} placeholder={t("bodyHint")} data-testid="a-body" className="w-full rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line focus:outline-none focus:ring-4 focus:ring-primary/30" />
            : <div className="min-h-40 rounded-2xl bg-surface-2 p-4 ring-1 ring-line" data-testid="a-preview">{v.body.trim() ? <MarkdownView>{v.body}</MarkdownView> : <p className="text-muted">{t("previewEmpty")}</p>}</div>}
          {errors.body && <p className="mt-1 text-sm text-pink" role="alert">{err(errors.body)}</p>}
        </div>
      </section>
      <section className="card space-y-4 p-5 sm:p-6">
        <Field label={t("audience")} error={err(errors.audience)} htmlFor="a-aud"><SelectInput id="a-aud" value={v.audience} onChange={(e) => set("audience", e.target.value)} data-testid="a-audience">{audiences.map((a) => <option key={a} value={a}>{t(`aud_${a}` as never)}</option>)}</SelectInput></Field>
        {!isAdmin && <p className="text-sm text-muted">{t("teacherNote")}</p>}
        {v.audience === "GROUPS" && (
          <div><p className="mb-1.5 font-display text-sm font-semibold">{t("groups")}</p>
            {groups.length === 0 ? <p className="text-muted">{t("noGroups")}</p> : <div className="flex flex-wrap gap-2" data-testid="a-groups">{groups.map((g) => (
              <label key={g.id} className={cn("flex cursor-pointer items-center gap-2 rounded-2xl px-4 py-2 font-semibold ring-1", v.groupIds.includes(g.id) ? "bg-primary/10 ring-primary" : "bg-surface-2 ring-line")}><input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={v.groupIds.includes(g.id)} onChange={() => set("groupIds", v.groupIds.includes(g.id) ? v.groupIds.filter((x) => x !== g.id) : [...v.groupIds, g.id])} />{g.name}</label>))}</div>}
            {errors.groupIds && <p className="mt-1 text-sm text-pink" role="alert">{err(errors.groupIds) === undefined ? t("groupsRequired") : t("groupsRequired")}</p>}
          </div>
        )}
        <label className="flex cursor-pointer items-center gap-2 font-semibold"><input type="checkbox" checked={v.pinned} onChange={(e) => set("pinned", e.target.checked)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid="a-pinned" /><Pin className="h-4 w-4 text-primary" aria-hidden />{t("pin")}</label>
        <label className="flex cursor-pointer items-center gap-2 font-semibold"><input type="checkbox" checked={v.sendTelegram} onChange={(e) => set("sendTelegram", e.target.checked)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid="a-telegram" />{t("telegram")}</label>
        <div className="grid gap-4 sm:grid-cols-2">
          {schedule && <Field label={t("publishAt")} error={err(errors.publishAt)} htmlFor="a-pub" hint={t("tz")}><TextInput id="a-pub" type="datetime-local" value={v.publishAt} onChange={(e) => set("publishAt", e.target.value)} data-testid="a-publish-at" invalid={!!errors.publishAt} /></Field>}
          <Field label={t("expiresAt")} error={err(errors.expiresAt)} htmlFor="a-exp" hint={t("tz")}><TextInput id="a-exp" type="datetime-local" value={v.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} data-testid="a-expires-at" invalid={!!errors.expiresAt} /></Field>
        </div>
        <label className="flex cursor-pointer items-center gap-2 font-semibold"><input type="checkbox" checked={schedule} onChange={(e) => setSchedule(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid="a-schedule" />{t("scheduleLater")}</label>
      </section>
      {errors.form && <p className="text-sm text-pink" role="alert">{err(errors.form)}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="ghost" disabled={pending} onClick={() => save("draft")} data-testid="a-save-draft">{t("saveDraft")}</Button>
        <Button type="button" disabled={pending} onClick={() => save(schedule ? "schedule" : "now")} data-testid="a-publish">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{schedule ? t("schedule") : t("publishNow")}</Button>
      </div>
    </div>
  );
}
