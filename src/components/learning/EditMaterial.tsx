"use client";

import { toast } from "sonner";
import { deleteMaterialAction } from "@/app/actions/content";
import { useRouter } from "@/i18n/navigation";
import { MaterialForm, type MaterialFormValue } from "./MaterialForm";

export function EditMaterial({ initial, groups, isAdmin }: { initial: MaterialFormValue; groups: { id: string; name: string; level: string | null }[]; isAdmin: boolean }) {
  const router = useRouter();
  return <MaterialForm initial={initial} groups={groups} isAdmin={isAdmin} onDelete={async () => { const r = await deleteMaterialAction(initial.id!); if (r.ok) { toast.success("✓"); router.push("/admin/materials"); router.refresh(); } }} />;
}
