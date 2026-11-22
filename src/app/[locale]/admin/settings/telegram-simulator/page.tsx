import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { Simulator } from "@/components/telegram/Simulator";
import { requireUser } from "@/lib/session";
import { isSimulated } from "@/lib/telegram";

/** Development only (and only without a bot token): 404 in production. */
export default async function SimulatorPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "telegram:simulate", locale);
  if (!isSimulated() || process.env.NODE_ENV === "production") notFound();
  return <Simulator />;
}
