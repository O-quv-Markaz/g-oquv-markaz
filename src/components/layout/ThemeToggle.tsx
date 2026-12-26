"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { setPreferenceAction } from "@/app/actions/profile";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const t = useTranslations("common");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";
  return (
    <motion.button
      whileTap={{ scale: 0.88, rotate: 20 }}
      onClick={() => {
        const next = dark ? "light" : "dark";
        setTheme(next);
        void setPreferenceAction({ theme: next });
      }}
      aria-label={t("toggleTheme")}
      className="grid h-11 w-11 place-items-center rounded-2xl bg-surface shadow-soft hover:shadow-lift"
    >
      {dark ? <Sun className="h-5 w-5 text-sun" /> : <Moon className="h-5 w-5 text-primary" />}
    </motion.button>
  );
}
