import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { MaterialForm, EMPTY_MATERIAL } from "@/components/learning/MaterialForm";
import { assignableGroups } from "@/lib/content-access";
import { requireUser } from "@/lib/session";

export default async function NewMaterial({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "content:create", locale);
  return <MaterialForm initial={EMPTY_MATERIAL} groups={await assignableGroups(user)} isAdmin={user.role === "ADMIN"} />;
}
