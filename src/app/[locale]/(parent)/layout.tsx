import { setRequestLocale } from "next-intl/server";
import { ShellFrame } from "@/components/layout/ShellFrame";
import { kickJobs } from "@/lib/jobs";
import { requireUser } from "@/lib/session";

/** The parent cabinet: PARENT accounts only (a temporary password is changed first: requireUser sends them to /set-password). */
export default async function ParentLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["PARENT"]);
  kickJobs();
  return <ShellFrame user={user}>{children}</ShellFrame>;
}
