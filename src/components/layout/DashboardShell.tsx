"use client";

import { motion } from "framer-motion";
import { BookOpen, HelpCircle, Home, Search, Settings, Swords, Trophy, UserRound, GraduationCap } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/Logo";
import { ClayIcon } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber } from "@/components/ui/motion";
import { cn } from "@/lib/utils";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { ThemeToggle } from "./ThemeToggle";

const nav = [
  { key: "home", Icon: Home, active: true },
  { key: "courses", Icon: GraduationCap },
  { key: "library", Icon: BookOpen },
  { key: "leaderboard", Icon: Trophy },
  { key: "quizzes", Icon: Swords },
  { key: "profile", Icon: UserRound },
] as const;

const extra = [
  { key: "settings", Icon: Settings },
  { key: "help", Icon: HelpCircle },
] as const;

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("dashboard");
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1500px] gap-5 p-3 sm:p-5">
      <aside className="sticky top-5 hidden h-[calc(100dvh-2.5rem)] w-64 shrink-0 flex-col rounded-tile bg-surface p-5 shadow-soft md:flex">
        <Link href="/"><Logo /></Link>
        <nav className="mt-8 flex flex-1 flex-col gap-1.5">
          {nav.map(({ key, Icon, ...rest }) => {
            const active = "active" in rest;
            return (
              <button
                key={key}
                className={cn(
                  "relative flex items-center gap-3 rounded-2xl px-4 py-3 text-left font-display font-semibold transition-colors",
                  active ? "text-white" : "text-muted hover:bg-surface-2 hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="pill"
                    className="absolute inset-0 -z-0 rounded-2xl bg-gradient-to-b from-[#2fb0d6] to-primary shadow-clay"
                  />
                )}
                <Icon className="relative h-5 w-5" />
                <span className="relative">{t(`nav.${key}`)}</span>
              </button>
            );
          })}
          <div className="mt-auto flex flex-col gap-1.5 border-t border-line pt-4">
            {extra.map(({ key, Icon }) => (
              <div key={key} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-2xl px-4 py-2.5 text-muted">
                <span className="flex items-center gap-3 font-display font-semibold"><Icon className="h-5 w-5 shrink-0" />{t(`nav.${key}`)}</span>
                <ComingSoon className="ml-8" />
              </div>
            ))}
          </div>
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-surface px-4 py-3 shadow-soft focus-within:ring-4 focus-within:ring-primary/30 sm:max-w-md">
            <Search className="h-5 w-5 shrink-0 text-muted" aria-hidden />
            <input placeholder={t("search")} className="w-full bg-transparent outline-none placeholder:text-muted" />
          </label>
          <div className="ml-auto flex items-center gap-2">
            <Pill kind="flame" value={12} label={t("streak")} />
            <Pill kind="gem" value={340} label={t("gems")} />
            <LocaleSwitcher />
            <ThemeToggle />
          </div>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

function Pill({ kind, value, label }: { kind: "flame" | "gem"; value: number; label: string }) {
  return (
    <span className="flex items-center gap-2 rounded-2xl bg-surface py-1.5 pl-1.5 pr-4 shadow-soft" title={label}>
      <span className={kind === "flame" ? "animate-flame" : ""}><ClayIcon kind={kind} size={34} /></span>
      <AnimatedNumber value={value} className="font-display text-lg font-bold" />
    </span>
  );
}
