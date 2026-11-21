import { setRequestLocale } from "next-intl/server";
import { ShellFrame } from "@/components/layout/ShellFrame";
import { requireUser } from "@/lib/session";

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  return <ShellFrame user={user}>{children}</ShellFrame>;
}
