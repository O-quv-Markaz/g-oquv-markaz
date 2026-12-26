"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { LearningSummary } from "@/components/onboarding/LearningSummary";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";
import type { Answers } from "@/lib/onboarding";

/** "My learning goals": shows the survey answers and edits them in place with the same wizard. */
export function GoalsSection({ answers: initial, userName }: { answers: Answers; userName: string }) {
  const t = useTranslations("profile.goals");
  const router = useRouter();
  const [answers, setAnswers] = useState(initial);
  const [open, setOpen] = useState(false);
  const [wizardKey, setWizardKey] = useState(0);
  const has = Object.keys(answers).length > 0;

  return (
    <section className="card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{t("title")}</h2>
        <Button variant="ghost" type="button" onClick={() => { setWizardKey((k) => k + 1); setOpen(true); }}>
          <Pencil className="h-4 w-4" /> {has ? t("edit") : t("retake")}
        </Button>
      </div>
      <div className="mt-4">{has ? <LearningSummary answers={answers} /> : <p className="text-muted">{t("empty")}</p>}</div>
      <Modal open={open} onClose={() => setOpen(false)} title={t("title")} wide>
        <OnboardingWizard
          key={wizardKey}
          variant="dialog"
          initialAnswers={answers}
          userName={userName}
          onDone={(a) => { setAnswers(a); toast.success(t("done")); setOpen(false); router.refresh(); }}
        />
      </Modal>
    </section>
  );
}
