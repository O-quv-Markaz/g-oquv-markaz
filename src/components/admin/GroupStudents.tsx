"use client";

import { Loader2, Plus, Search, Trash2, ArrowRightLeft } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { addStudentsToGroupAction, removeStudentFromGroupAction, searchPickerStudentsAction, transferStudentAction, type PickerStudent } from "@/app/actions/admin/groups";
import { Field, SelectInput, useErrorText } from "@/components/forms/fields";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ProgressBar } from "@/components/ui/motion";
import { Link, useRouter } from "@/i18n/navigation";
import { capacityState } from "@/lib/capacity";
import { formatUzPhone } from "@/lib/phone";
import { formatDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { ConfirmDialog, EmptyState } from "./common";

export interface Member { enrollmentId: string; id: string; fullName: string; phone: string; avatarUrl: string | null; joinedAt: string; note: string | null }
export interface TargetGroup { id: string; name: string; level: string | null; full: boolean }

export function GroupStudents({ groupId, members, capacity, targets, archived }: { groupId: string; members: Member[]; capacity: number; targets: TargetGroup[]; archived: boolean }) {
  const t = useTranslations("admin.groupDetail");
  const tg = useTranslations("auth.errors");
  const locale = useLocale();
  const router = useRouter();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [q, setQ] = useState("");
  const [removing, setRemoving] = useState<Member | null>(null);
  const [moving, setMoving] = useState<Member | null>(null);
  const cap = capacityState(members.length, capacity);
  const shown = useMemo(() => members.filter((m) => !q || m.fullName.toLowerCase().includes(q.toLowerCase()) || m.phone.includes(q.replace(/\D/g, "") || "~")), [members, q]);

  const addBtn = !archived && <Button type="button" onClick={() => setPickerOpen(true)} data-testid="add-students"><Plus className="h-5 w-5" />{t("addStudents")}</Button>;

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-display font-semibold">
          <span>{members.length} / {capacity}</span>{addBtn}
        </div>
        <ProgressBar value={cap.pct} color={cap.over ? "rgb(var(--pink))" : cap.full ? "rgb(var(--coral))" : "rgb(var(--primary))"} />
      </div>

      {members.length === 0 ? (
        <EmptyState title={t("studentsEmpty")} text={t("studentsEmptyText")} action={addBtn || undefined} mood="happy" />
      ) : (
        <>
          {members.length > 8 && (
            <label className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 shadow-soft focus-within:ring-4 focus-within:ring-primary/30">
              <Search className="h-5 w-5 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchStudents")} className="w-full bg-transparent outline-none placeholder:text-muted" />
            </label>
          )}
          <ul className="grid gap-3 md:grid-cols-2" data-testid="members">
            {shown.map((m) => (
              <li key={m.id} className="card flex items-center gap-3 p-4">
                <UserAvatar name={m.fullName} url={m.avatarUrl} size={44} />
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/students/${m.id}`} className="block truncate font-display font-semibold hover:text-primary">{m.fullName}</Link>
                  <p className="text-sm text-muted">{formatUzPhone(m.phone)} · {t("joined", { date: formatDay(locale, m.joinedAt) })}</p>
                </div>
                {!archived && (
                  <div className="flex shrink-0 gap-1">
                    <button type="button" onClick={() => setMoving(m)} aria-label={`${t("transfer")}: ${m.fullName}`} title={t("transfer")} className="grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-primary/10 hover:text-primary"><ArrowRightLeft className="h-4 w-4" /></button>
                    <button type="button" onClick={() => setRemoving(m)} aria-label={`${t("remove")}: ${m.fullName}`} title={t("remove")} className="grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-pink/10 hover:text-pink" data-testid="remove-student"><Trash2 className="h-4 w-4" /></button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <StudentPicker groupId={groupId} open={pickerOpen} onClose={() => setPickerOpen(false)} activeCount={members.length} capacity={capacity} />
      <ConfirmDialog
        open={!!removing} onClose={() => setRemoving(null)} danger title={t("removeConfirm.title")} text={t("removeConfirm.text", { name: removing?.fullName ?? "" })} confirmLabel={t("remove")}
        onConfirm={async () => { const r = await removeStudentFromGroupAction(groupId, removing!.id); setRemoving(null); if (r.ok) { toast.success(t("removed")); router.refresh(); } else toast.error(tg("generic")); }}
      />
      <TransferDialog from={groupId} member={moving} targets={targets} onClose={() => setMoving(null)} />
    </div>
  );
}

function StudentPicker({ groupId, open, onClose, activeCount, capacity }: { groupId: string; open: boolean; onClose: () => void; activeCount: number; capacity: number }) {
  const t = useTranslations("admin.groupDetail");
  const tp = useTranslations("admin.groupDetail.picker");
  const router = useRouter();
  const [q, setQ] = useState("");
  const [list, setList] = useState<PickerStudent[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState<number | null>(null);

  useEffect(() => {
    if (!open) { setQ(""); setSel(new Set()); setList(null); return; }
    let live = true;
    const id = setTimeout(async () => { const r = await searchPickerStudentsAction(groupId, q).catch(() => []); if (live) setList(r); }, q ? 250 : 0);
    return () => { live = false; clearTimeout(id); };
  }, [open, q, groupId]);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const submit = async (allow: boolean) => {
    setBusy(true);
    const res = await addStudentsToGroupAction(groupId, [...sel], allow);
    setBusy(false);
    if ("ok" in res && res.ok) { toast.success(tp("added", { n: res.added })); onClose(); router.refresh(); return; }
    if ("needsConfirm" in res && res.needsConfirm) return setOver(Number((res as unknown as { overBy?: number }).overBy ?? 1));
    toast.error(t("picker.noResults"));
  };
  const projected = activeCount + sel.size;

  return (
    <>
      <Modal open={open} onClose={onClose} title={tp("title")}>
        <label className="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line focus-within:ring-4 focus-within:ring-primary/30">
          <Search className="h-5 w-5 text-muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tp("search")} aria-label={tp("search")} className="w-full bg-transparent outline-none placeholder:text-muted" data-testid="picker-search" />
        </label>
        <p className="mt-2 text-sm text-muted">{tp("noGroupFirst")}</p>
        <ul className="mt-3 max-h-[46vh] space-y-2 overflow-y-auto pr-1" data-testid="picker-list">
          {list === null && <li className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted" /></li>}
          {list?.length === 0 && <li className="py-8 text-center text-muted">{tp("noResults")}</li>}
          {list?.map((s) => (
            <li key={s.id}>
              <label className={cn("flex cursor-pointer items-center gap-3 rounded-2xl p-3 ring-1 transition-colors", sel.has(s.id) ? "bg-primary/10 ring-primary" : "bg-surface-2 ring-line hover:bg-surface")}>
                <input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid={`pick-${s.id}`} />
                <UserAvatar name={s.fullName} url={s.avatarUrl} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display font-semibold">{s.fullName}</p>
                  <p className="truncate text-sm text-muted">{s.phone.startsWith("+998") && !s.phone.includes("*") ? formatUzPhone(s.phone) : s.phone}</p>
                </div>
                {s.hasGroup ? <span className="max-w-32 truncate rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted ring-1 ring-line">{tp("inGroup", { groups: s.groups.join(", ") })}</span> : <span className="rounded-full bg-coral/20 px-2 py-0.5 text-xs font-bold text-[#b24a22] dark:text-coral">★</span>}
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className={cn("text-sm font-semibold", projected > capacity ? "text-pink" : "text-muted")}>{tp("selected", { n: sel.size })} · {projected} / {capacity}</p>
          <Button type="button" disabled={!sel.size || busy} onClick={() => submit(false)} data-testid="picker-add">{busy && <Loader2 className="h-5 w-5 animate-spin" />}{tp("add")}</Button>
        </div>
      </Modal>
      <ConfirmDialog open={over !== null} onClose={() => setOver(null)} title={tp("overTitle")} text={tp("overText", { over: over ?? 0 })} confirmLabel={tp("addAnyway")} onConfirm={async () => { setOver(null); await submit(true); }} />
    </>
  );
}

function TransferDialog({ from, member, targets, onClose }: { from: string; member: Member | null; targets: TargetGroup[]; onClose: () => void }) {
  const t = useTranslations("admin.groupDetail.transferDialog");
  const tc = useTranslations("common");
  const err = useErrorText();
  const router = useRouter();
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => { setTo(""); setNote(""); }, [member]);

  const run = async (allow: boolean) => {
    if (!member || !to) return;
    setBusy(true);
    const res = await transferStudentAction(from, { studentId: member.id, toGroupId: to, note }, allow);
    setBusy(false);
    if (res.ok) { toast.success(t("done")); onClose(); router.refresh(); return; }
    if ("needsConfirm" in res && res.needsConfirm) return setOver(true);
    toast.error(err(Object.values(res.errors)[0]));
  };

  return (
    <>
      <Modal open={!!member} onClose={onClose} title={t("title", { name: member?.fullName ?? "" })}>
        {targets.length === 0 ? <p className="text-muted">{t("noTargets")}</p> : (
          <div className="space-y-4">
            <Field label={t("to")} htmlFor="tr-to">
              <SelectInput id="tr-to" value={to} onChange={(e) => setTo(e.target.value)} data-testid="transfer-to">
                <option value="">{t("choose")}</option>
                {targets.map((g) => <option key={g.id} value={g.id}>{g.name}{g.level ? ` · ${g.level}` : ""}{g.full ? " ●" : ""}</option>)}
              </SelectInput>
            </Field>
            <Field label={t("note")} optional htmlFor="tr-note">
              <textarea id="tr-note" rows={2} maxLength={200} value={note} placeholder={t("notePlaceholder")} onChange={(e) => setNote(e.target.value)} className="w-full resize-none rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={onClose}>{tc("cancel")}</Button>
              <Button type="button" disabled={!to || busy} onClick={() => run(false)} data-testid="transfer-submit">{busy && <Loader2 className="h-5 w-5 animate-spin" />}{t("submit")}</Button>
            </div>
          </div>
        )}
      </Modal>
      <ConfirmDialog open={over} onClose={() => setOver(false)} title={err("overCapacity")!} text={err("overCapacity")!} confirmLabel={t("submit")} onConfirm={async () => { setOver(false); await run(true); }} />
    </>
  );
}
