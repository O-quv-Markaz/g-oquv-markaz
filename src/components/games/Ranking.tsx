import { Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/admin/common";

/** The overall ranking: competitions played, won and prizes per student. */
export async function Ranking({ rows, meId }: { rows: { id: string; name: string; played: number; won: number; prizes: number }[]; meId?: string }) {
  const t = await getTranslations("games");
  if (rows.length === 0) return <EmptyState title={t("ranking.emptyTitle")} text={t("ranking.emptyText")} />;
  return (
    <div className="card overflow-x-auto p-2" data-testid="game-ranking">
      <table className="w-full text-left">
        <thead><tr className="text-sm text-muted"><th className="p-3">#</th><th className="p-3">{t("ranking.student")}</th><th className="p-3">{t("ranking.played")}</th><th className="p-3">{t("ranking.won")}</th><th className="p-3">{t("ranking.prizes")}</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} className={r.id === meId ? "bg-primary/10 font-bold" : ""} data-testid="game-rank-row">
              <td className="p-3">{i === 0 && r.won > 0 ? <Trophy className="h-5 w-5 text-sun" aria-label="1" /> : i + 1}</td>
              <td className="p-3">{r.name}</td><td className="p-3">{r.played}</td><td className="p-3">{r.won}</td><td className="p-3">{r.prizes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
