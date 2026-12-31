"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { addPrizeAction, removePrizeAction } from "@/app/actions/games";
import { TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { useGameToast } from "./shared";

/** The prize list (kept separately; the wheel can use it). */
export function PrizeManager({ prizes }: { prizes: { id: string; name: string }[] }) {
  const t = useTranslations("games");
  const router = useRouter();
  const check = useGameToast();
  const [name, setName] = useState("");
  return (
    <div className="space-y-4" data-testid="game-prizes">
      <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await addPrizeAction(name); if (check(r)) { setName(""); router.refresh(); } }}>
        <TextInput value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t("prizes.name")} data-testid="game-prize-name" />
        <Button type="submit" data-testid="game-prize-add"><Plus className="h-4 w-4" aria-hidden />{t("prizes.add")}</Button>
      </form>
      <ul className="flex flex-wrap gap-2">
        {prizes.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-full bg-surface px-4 py-2 font-semibold shadow-soft">
            {p.name}
            <button aria-label={t("delete")} className="text-pink" onClick={async () => { const r = await removePrizeAction(p.id); if (check(r)) router.refresh(); }}><X className="h-4 w-4" /></button>
          </li>
        ))}
        {prizes.length === 0 && <li className="text-sm text-muted">{t("prizes.empty")}</li>}
      </ul>
    </div>
  );
}
