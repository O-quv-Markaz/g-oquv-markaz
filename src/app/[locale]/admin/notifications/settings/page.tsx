import { setRequestLocale } from "next-intl/server";
import { PrefsView } from "@/components/telegram/PrefsView";
import { loadPrefs } from "@/lib/prefs";
import { requireUser } from "@/lib/session";
import { ownStatus } from "@/lib/telegram-link";

export default async function PrefsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN","TEACHER"]);
  const [rows, st] = await Promise.all([loadPrefs(user.id, user.role), ownStatus(user.id)]);
  return <PrefsView rows={rows} linked={st.linked} verified={st.verified} back="/admin/notifications" />;
}
