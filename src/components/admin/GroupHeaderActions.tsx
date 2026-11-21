"use client";

import { Archive, Copy, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { archiveGroupAction, duplicateGroupAction } from "@/app/actions/admin/groups";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { ConfirmDialog } from "./common";

export function GroupHeaderActions({ groupId, activeCount }: { groupId: string; activeCount: number }) {
  const t = useTranslations("admin.groupDetail");
  const tg = useTranslations("auth.errors");
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Link href={`/admin/groups/${groupId}/edit`} data-testid="edit-group"><Button variant="ghost" type="button"><Pencil className="h-4 w-4" />{t("actions.edit")}</Button></Link>
      <Button variant="ghost" type="button" disabled={busy} data-testid="duplicate-group" onClick={async () => {
        setBusy(true);
        const r = await duplicateGroupAction(groupId);
        setBusy(false);
        if (r.ok) { toast.success(t("duplicated")); router.push(`/admin/groups/${r.id}/edit`); } else toast.error(tg("generic"));
      }}><Copy className="h-4 w-4" />{t("actions.duplicate")}</Button>
      <Button variant="ghost" type="button" onClick={() => setConfirm(true)} data-testid="archive-group"><Archive className="h-4 w-4" />{t("actions.archive")}</Button>
      <ConfirmDialog
        open={confirm} onClose={() => setConfirm(false)} danger title={t("archiveConfirm.title")} text={t("archiveConfirm.text", { count: activeCount })} confirmLabel={t("actions.archive")}
        onConfirm={async () => { const r = await archiveGroupAction(groupId); setConfirm(false); if (r.ok) { toast.success(t("archived")); router.refresh(); } else toast.error(tg("generic")); }}
      />
    </div>
  );
}
